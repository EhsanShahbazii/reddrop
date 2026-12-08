(function initReddropMp4(globalScope) {
  'use strict';

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder('ascii');

  function readFourCC(bytes, offset) {
    return textDecoder.decode(bytes.subarray(offset, offset + 4));
  }

  function readU32(view, offset) {
    return view.getUint32(offset, false);
  }

  function readI32(view, offset) {
    return view.getInt32(offset, false);
  }

  function readU64(view, offset) {
    const hi = view.getUint32(offset, false);
    const lo = view.getUint32(offset + 4, false);
    return hi * 0x100000000 + lo;
  }

  function parseBoxes(bytes, view, start, end) {
    const boxes = [];
    let offset = start;
    while (offset + 8 <= end) {
      let size = readU32(view, offset);
      const type = readFourCC(bytes, offset + 4);
      let headerSize = 8;

      if (size === 1) {
        if (offset + 16 > end) break;
        size = readU64(view, offset + 8);
        headerSize = 16;
      } else if (size === 0) {
        size = end - offset;
      }

      if (size < headerSize || offset + size > end) break;

      boxes.push({
        type,
        start: offset,
        dataStart: offset + headerSize,
        end: offset + size,
        size
      });
      offset += size;
    }
    return boxes;
  }

  function findChild(bytes, view, parent, type) {
    const children = parseBoxes(bytes, view, parent.dataStart, parent.end);
    return children.find((b) => b.type === type) || null;
  }

  function findChildren(bytes, view, parent, type) {
    const children = parseBoxes(bytes, view, parent.dataStart, parent.end);
    return children.filter((b) => b.type === type);
  }

  function parseTkhd(view, box) {
    const version = view.getUint8(box.dataStart);
    let pos = box.dataStart + 4;
    pos += version === 1 ? 16 : 8;
    const trackId = readU32(view, pos);
    pos += 4;
    pos += 4;
    pos += version === 1 ? 8 : 4;
    pos += 8;
    const layer = view.getInt16(pos, false);
    const alternateGroup = view.getInt16(pos + 2, false);
    const volume = view.getInt16(pos + 4, false);
    pos += 8;
    const matrix = new Uint8Array(view.buffer, view.byteOffset + pos, 36).slice();
    pos += 36;
    const width = readU32(view, pos);
    const height = readU32(view, pos + 4);
    return { trackId, layer, alternateGroup, volume, matrix, width, height };
  }

  function parseMdhd(view, box) {
    const version = view.getUint8(box.dataStart);
    let pos = box.dataStart + 4;
    pos += version === 1 ? 16 : 8;
    const timescale = readU32(view, pos);
    pos += 4;
    const duration = version === 1 ? readU64(view, pos) : readU32(view, pos);
    pos += version === 1 ? 8 : 4;
    const language = view.getUint16(pos, false);
    return { timescale: timescale || 1, duration, language };
  }

  function parseHdlr(bytes, box) {
    return readFourCC(bytes, box.dataStart + 8);
  }

  function parseTrexDefaults(view, moovBox, bytes) {
    const defaults = new Map();
    const mvex = findChild(bytes, view, moovBox, 'mvex');
    if (!mvex) return defaults;
    for (const trex of findChildren(bytes, view, mvex, 'trex')) {
      const pos = trex.dataStart + 4;
      const trackId = readU32(view, pos);
      defaults.set(trackId, {
        sampleDescIndex: readU32(view, pos + 4),
        duration: readU32(view, pos + 8),
        size: readU32(view, pos + 12),
        flags: readU32(view, pos + 16)
      });
    }
    return defaults;
  }

  function isSyncFlags(flags) {
    return ((flags >>> 16) & 0x1) === 0;
  }

  function extractFragmentedSamples(bytes, view, topBoxes, trackId, trex) {
    const samples = [];
    let firstDecodeTime = null;

    for (const box of topBoxes) {
      if (box.type !== 'moof') continue;
      const trafs = findChildren(bytes, view, box, 'traf');

      for (const traf of trafs) {
        const tfhd = findChild(bytes, view, traf, 'tfhd');
        if (!tfhd) continue;

        const tfhdFlags =
          (view.getUint8(tfhd.dataStart + 1) << 16) |
          (view.getUint8(tfhd.dataStart + 2) << 8) |
          view.getUint8(tfhd.dataStart + 3);
        let pos = tfhd.dataStart + 4;
        const tfhdTrackId = readU32(view, pos);
        pos += 4;

        if (tfhdTrackId !== trackId) continue;

        let baseDataOffset = box.start;
        if (tfhdFlags & 0x000001) {
          baseDataOffset = readU64(view, pos);
          pos += 8;
        }
        if (tfhdFlags & 0x000002) pos += 4;
        const defaultDuration = (tfhdFlags & 0x000008) ? readU32(view, (pos += 4) - 4) : (trex?.duration || 0);
        const defaultSize = (tfhdFlags & 0x000010) ? readU32(view, (pos += 4) - 4) : (trex?.size || 0);
        const defaultFlags = (tfhdFlags & 0x000020) ? readU32(view, (pos += 4) - 4) : (trex?.flags || 0);

        const tfdt = findChild(bytes, view, traf, 'tfdt');
        if (tfdt && firstDecodeTime === null) {
          const tfdtVer = view.getUint8(tfdt.dataStart);
          firstDecodeTime = tfdtVer === 1
            ? readU64(view, tfdt.dataStart + 4)
            : readU32(view, tfdt.dataStart + 4);
        }

        const truns = findChildren(bytes, view, traf, 'trun');
        let cursorOffset = baseDataOffset;

        for (const trun of truns) {
          const trunVersion = view.getUint8(trun.dataStart);
          const trunFlags =
            (view.getUint8(trun.dataStart + 1) << 16) |
            (view.getUint8(trun.dataStart + 2) << 8) |
            view.getUint8(trun.dataStart + 3);
          let tpos = trun.dataStart + 4;
          const sampleCount = readU32(view, tpos);
          tpos += 4;

          let dataOffset = cursorOffset;
          if (trunFlags & 0x000001) {
            dataOffset = baseDataOffset + readI32(view, tpos);
            tpos += 4;
          }

          let firstSampleFlags = null;
          if (trunFlags & 0x000004) {
            firstSampleFlags = readU32(view, tpos);
            tpos += 4;
          }

          let sampleCursor = dataOffset;
          for (let i = 0; i < sampleCount; i += 1) {
            const duration = (trunFlags & 0x000100) ? readU32(view, (tpos += 4) - 4) : defaultDuration;
            const size = (trunFlags & 0x000200) ? readU32(view, (tpos += 4) - 4) : defaultSize;

            let flags = defaultFlags;
            if (trunFlags & 0x000400) {
              flags = readU32(view, tpos);
              tpos += 4;
            } else if (i === 0 && firstSampleFlags !== null) {
              flags = firstSampleFlags;
            }

            let ctsOffset = 0;
            if (trunFlags & 0x000800) {
              ctsOffset = trunVersion === 0 ? readU32(view, tpos) : readI32(view, tpos);
              tpos += 4;
            }

            if (sampleCursor < 0 || sampleCursor + size > bytes.byteLength) {
              throw new Error('MP4 sample offset out of bounds');
            }

            samples.push({
              data: bytes.subarray(sampleCursor, sampleCursor + size),
              duration,
              ctsOffset,
              isSync: isSyncFlags(flags)
            });
            sampleCursor += size;
          }
          cursorOffset = sampleCursor;
        }
      }
    }

    return { samples, firstDecodeTime: firstDecodeTime || 0 };
  }

  function extractProgressiveSamples(bytes, view, stbl) {
    const stts = findChild(bytes, view, stbl, 'stts');
    const stsz = findChild(bytes, view, stbl, 'stsz');
    const stsc = findChild(bytes, view, stbl, 'stsc');
    const stco = findChild(bytes, view, stbl, 'stco');
    const co64 = findChild(bytes, view, stbl, 'co64');
    const stss = findChild(bytes, view, stbl, 'stss');
    const ctts = findChild(bytes, view, stbl, 'ctts');

    if (!stts || !stsz || !stsc || (!stco && !co64)) {
      return { samples: [], firstDecodeTime: 0 };
    }

    const fixedSampleSize = readU32(view, stsz.dataStart + 4);
    const sampleCount = readU32(view, stsz.dataStart + 8);
    if (sampleCount === 0) return { samples: [], firstDecodeTime: 0 };

    const sizes = new Uint32Array(sampleCount);
    if (fixedSampleSize > 0) {
      sizes.fill(fixedSampleSize);
    } else {
      let pos = stsz.dataStart + 12;
      for (let i = 0; i < sampleCount; i += 1) {
        sizes[i] = readU32(view, pos);
        pos += 4;
      }
    }

    const durations = new Uint32Array(sampleCount);
    const sttsEntries = readU32(view, stts.dataStart + 4);
    let dIdx = 0;
    let sttsPos = stts.dataStart + 8;
    for (let i = 0; i < sttsEntries; i += 1) {
      const count = readU32(view, sttsPos);
      const delta = readU32(view, sttsPos + 4);
      sttsPos += 8;
      for (let j = 0; j < count && dIdx < sampleCount; j += 1) {
        durations[dIdx] = delta;
        dIdx += 1;
      }
    }

    const ctsOffsets = new Int32Array(sampleCount);
    if (ctts) {
      const cttsVer = view.getUint8(ctts.dataStart);
      const cttsEntries = readU32(view, ctts.dataStart + 4);
      let cIdx = 0;
      let cttsPos = ctts.dataStart + 8;
      for (let i = 0; i < cttsEntries; i += 1) {
        const count = readU32(view, cttsPos);
        const offset = cttsVer === 0 ? readU32(view, cttsPos + 4) : readI32(view, cttsPos + 4);
        cttsPos += 8;
        for (let j = 0; j < count && cIdx < sampleCount; j += 1) {
          ctsOffsets[cIdx] = offset;
          cIdx += 1;
