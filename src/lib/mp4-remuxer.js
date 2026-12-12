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
        }
      }
    }

    let syncSet = null;
    if (stss) {
      syncSet = new Set();
      const stssCount = readU32(view, stss.dataStart + 4);
      let sPos = stss.dataStart + 8;
      for (let i = 0; i < stssCount; i += 1) {
        syncSet.add(readU32(view, sPos) - 1);
        sPos += 4;
      }
    }

    const chunkOffsets = [];
    if (stco) {
      const count = readU32(view, stco.dataStart + 4);
      let pos = stco.dataStart + 8;
      for (let i = 0; i < count; i += 1) {
        chunkOffsets.push(readU32(view, pos));
        pos += 4;
      }
    } else if (co64) {
      const count = readU32(view, co64.dataStart + 4);
      let pos = co64.dataStart + 8;
      for (let i = 0; i < count; i += 1) {
        chunkOffsets.push(readU64(view, pos));
        pos += 8;
      }
    }

    const stscEntries = [];
    const stscCount = readU32(view, stsc.dataStart + 4);
    let scPos = stsc.dataStart + 8;
    for (let i = 0; i < stscCount; i += 1) {
      stscEntries.push({
        firstChunk: readU32(view, scPos),
        samplesPerChunk: readU32(view, scPos + 4)
      });
      scPos += 12;
    }

    const samples = [];
    let sampleIdx = 0;
    let entryIdx = 0;

    for (let chunkIdx = 0; chunkIdx < chunkOffsets.length && sampleIdx < sampleCount; chunkIdx += 1) {
      const chunkNum = chunkIdx + 1;
      while (entryIdx + 1 < stscEntries.length && stscEntries[entryIdx + 1].firstChunk <= chunkNum) {
        entryIdx += 1;
      }
      const spc = stscEntries[entryIdx].samplesPerChunk;
      let cursor = chunkOffsets[chunkIdx];
      for (let j = 0; j < spc && sampleIdx < sampleCount; j += 1) {
        const size = sizes[sampleIdx];
        if (cursor + size > bytes.byteLength) {
          throw new Error('Progressive MP4 sample out of bounds');
        }
        samples.push({
          data: bytes.subarray(cursor, cursor + size),
          duration: durations[sampleIdx],
          ctsOffset: ctsOffsets[sampleIdx],
          isSync: syncSet ? syncSet.has(sampleIdx) : true
        });
        cursor += size;
        sampleIdx += 1;
      }
    }

    return { samples, firstDecodeTime: 0 };
  }

  function extractTrackFromMp4(buffer, expectedKind) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const topBoxes = parseBoxes(bytes, view, 0, bytes.byteLength);
    const moov = topBoxes.find((b) => b.type === 'moov');
    if (!moov) {
      throw new Error('Invalid MP4: missing moov box');
    }

    const trexDefaults = parseTrexDefaults(view, moov, bytes);
    const traks = findChildren(bytes, view, moov, 'trak');
    const hasMoof = topBoxes.some((b) => b.type === 'moof');

    for (const trak of traks) {
      const tkhdBox = findChild(bytes, view, trak, 'tkhd');
      const mdia = findChild(bytes, view, trak, 'mdia');
      if (!tkhdBox || !mdia) continue;

      const hdlrBox = findChild(bytes, view, mdia, 'hdlr');
      const mdhdBox = findChild(bytes, view, mdia, 'mdhd');
      const minf = findChild(bytes, view, mdia, 'minf');
      if (!hdlrBox || !mdhdBox || !minf) continue;

      const handler = parseHdlr(bytes, hdlrBox);
      if (expectedKind && handler !== expectedKind) continue;

      const stbl = findChild(bytes, view, minf, 'stbl');
      if (!stbl) continue;
      const stsdBox = findChild(bytes, view, stbl, 'stsd');
      if (!stsdBox) continue;

      const tkhd = parseTkhd(view, tkhdBox);
      const mdhd = parseMdhd(view, mdhdBox);
      const rawStsd = bytes.subarray(stsdBox.start, stsdBox.end).slice();

      const extracted = hasMoof
        ? extractFragmentedSamples(bytes, view, topBoxes, tkhd.trackId, trexDefaults.get(tkhd.trackId))
        : extractProgressiveSamples(bytes, view, stbl);

      if (!extracted.samples || extracted.samples.length === 0) continue;

      const totalDuration = extracted.samples.reduce((acc, s) => acc + s.duration, 0);
      return {
        handler,
        tkhd,
        mdhd,
        stsd: rawStsd,
        samples: extracted.samples,
        totalDuration,
        firstDecodeTime: extracted.firstDecodeTime
      };
    }

    throw new Error(`Track "${expectedKind || 'any'}" not found in MP4`);
  }

  function concatBytes(parts) {
    let total = 0;
    for (const p of parts) total += p.byteLength;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    return out;
  }

  function makeBox(type, ...payloads) {
    let payloadLen = 0;
    for (const p of payloads) payloadLen += p.byteLength;
    const out = new Uint8Array(8 + payloadLen);
    const view = new DataView(out.buffer);
    view.setUint32(0, out.byteLength, false);
    out.set(textEncoder.encode(type), 4);
    let offset = 8;
    for (const p of payloads) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    return out;
  }

  function makeFullBox(type, version, flags, ...payloads) {
    const header = new Uint8Array(4);
    header[0] = version & 0xff;
    header[1] = (flags >>> 16) & 0xff;
    header[2] = (flags >>> 8) & 0xff;
    header[3] = flags & 0xff;
    return makeBox(type, header, ...payloads);
  }

  function u32Bytes(...values) {
    const out = new Uint8Array(values.length * 4);
    const view = new DataView(out.buffer);
    for (let i = 0; i < values.length; i += 1) {
      view.setUint32(i * 4, values[i] >>> 0, false);
    }
    return out;
  }

  function makeFtyp() {
    return makeBox('ftyp', textEncoder.encode('isom'), u32Bytes(512), textEncoder.encode('isomiso2avc1mp41'));
  }

  function makeMvhd(movieTimescale, movieDurationMs, nextTrackId) {
    const body = new Uint8Array(96);
    const view = new DataView(body.buffer);
    view.setUint32(8, movieTimescale, false);
    view.setUint32(12, Math.round(movieDurationMs), false);
    view.setUint32(16, 0x00010000, false);
    view.setUint16(20, 0x0100, false);
    view.setUint32(32, 0x00010000, false);
    view.setUint32(48, 0x00010000, false);
    view.setUint32(64, 0x40000000, false);
    view.setUint32(92, nextTrackId, false);
    return makeFullBox('mvhd', 0, 0, body);
  }

  function makeTkhd(trackId, movieDurationMs, tkhdMeta, isVideo) {
    const body = new Uint8Array(80);
    const view = new DataView(body.buffer);
    view.setUint32(8, trackId, false);
    view.setUint32(16, Math.round(movieDurationMs), false);
    view.setInt16(28, tkhdMeta.layer || 0, false);
    view.setInt16(30, tkhdMeta.alternateGroup || 0, false);
    view.setInt16(32, isVideo ? 0 : (tkhdMeta.volume || 0x0100), false);
    body.set(tkhdMeta.matrix, 36);
    view.setUint32(72, isVideo ? tkhdMeta.width : 0, false);
    view.setUint32(76, isVideo ? tkhdMeta.height : 0, false);
    return makeFullBox('tkhd', 0, 3, body);
  }

  function makeMdhd(timescale, duration, language) {
    const body = new Uint8Array(20);
    const view = new DataView(body.buffer);
    view.setUint32(8, timescale, false);
    view.setUint32(12, Math.round(duration), false);
    view.setUint16(16, language || 0x55c4, false);
    return makeFullBox('mdhd', 0, 0, body);
  }

  function makeHdlr(handlerType, name) {
    const nameBytes = textEncoder.encode(`${name}\0`);
    const body = new Uint8Array(20 + nameBytes.byteLength);
    body.set(textEncoder.encode(handlerType), 4);
    body.set(nameBytes, 20);
    return makeFullBox('hdlr', 0, 0, body);
  }

  function makeVmhd() {
    return makeFullBox('vmhd', 0, 1, new Uint8Array(8));
  }

  function makeSmhd() {
    return makeFullBox('smhd', 0, 0, new Uint8Array(4));
  }

  function makeDinf() {
    const urlBox = makeFullBox('url ', 0, 1);
    const dref = makeFullBox('dref', 0, 0, u32Bytes(1), urlBox);
    return makeBox('dinf', dref);
  }

  function makeStts(samples) {
    const runs = [];
    for (const s of samples) {
      const dur = s.duration >>> 0;
      if (runs.length > 0 && runs[runs.length - 1].delta === dur) {
        runs[runs.length - 1].count += 1;
      } else {
        runs.push({ count: 1, delta: dur });
      }
    }
    const entries = new Uint8Array(runs.length * 8);
    const view = new DataView(entries.buffer);
    for (let i = 0; i < runs.length; i += 1) {
      view.setUint32(i * 8, runs[i].count, false);
      view.setUint32(i * 8 + 4, runs[i].delta, false);
    }
    return makeFullBox('stts', 0, 0, u32Bytes(runs.length), entries);
  }

  function makeCtts(samples) {
    let hasNonZero = false;
    let hasNegative = false;
    for (const s of samples) {
      if (s.ctsOffset !== 0) hasNonZero = true;
      if (s.ctsOffset < 0) hasNegative = true;
    }
    if (!hasNonZero) return null;

    const runs = [];
    for (const s of samples) {
      const val = s.ctsOffset | 0;
      if (runs.length > 0 && runs[runs.length - 1].offset === val) {
        runs[runs.length - 1].count += 1;
      } else {
        runs.push({ count: 1, offset: val });
      }
    }
    const version = hasNegative ? 1 : 0;
    const entries = new Uint8Array(runs.length * 8);
    const view = new DataView(entries.buffer);
    for (let i = 0; i < runs.length; i += 1) {
      view.setUint32(i * 8, runs[i].count, false);
      if (version === 1) {
        view.setInt32(i * 8 + 4, runs[i].offset, false);
      } else {
        view.setUint32(i * 8 + 4, runs[i].offset >>> 0, false);
      }
    }
    return makeFullBox('ctts', version, 0, u32Bytes(runs.length), entries);
  }

  function makeStss(samples) {
    const syncIndices = [];
    for (let i = 0; i < samples.length; i += 1) {
      if (samples[i].isSync) syncIndices.push(i + 1);
    }
    if (syncIndices.length === 0 || syncIndices.length === samples.length) {
      return null;
    }
    const body = new Uint8Array(4 + syncIndices.length * 4);
    const view = new DataView(body.buffer);
    view.setUint32(0, syncIndices.length, false);
    for (let i = 0; i < syncIndices.length; i += 1) {
      view.setUint32(4 + i * 4, syncIndices[i], false);
    }
    return makeFullBox('stss', 0, 0, body);
  }

  function makeStsc(chunks) {
    const runs = [];
    for (let i = 0; i < chunks.length; i += 1) {
      const spc = chunks[i].sampleCount;
      if (runs.length === 0 || runs[runs.length - 1].spc !== spc) {
        runs.push({ firstChunk: i + 1, spc, descIdx: 1 });
      }
    }
    const entries = new Uint8Array(runs.length * 12);
    const view = new DataView(entries.buffer);
    for (let i = 0; i < runs.length; i += 1) {
      view.setUint32(i * 12, runs[i].firstChunk, false);
      view.setUint32(i * 12 + 4, runs[i].spc, false);
      view.setUint32(i * 12 + 8, runs[i].descIdx, false);
    }
    return makeFullBox('stsc', 0, 0, u32Bytes(runs.length), entries);
  }

  function makeStsz(samples) {
    const body = new Uint8Array(8 + samples.length * 4);
    const view = new DataView(body.buffer);
    view.setUint32(0, 0, false);
    view.setUint32(4, samples.length, false);
    for (let i = 0; i < samples.length; i += 1) {
      view.setUint32(8 + i * 4, samples[i].data.byteLength >>> 0, false);
    }
    return makeFullBox('stsz', 0, 0, body);
  }

  function makeChunkOffsetsBox(offsets, useCo64) {
    if (useCo64) {
      const body = new Uint8Array(4 + offsets.length * 8);
      const view = new DataView(body.buffer);
      view.setUint32(0, offsets.length, false);
      for (let i = 0; i < offsets.length; i += 1) {
        const off = offsets[i];
        view.setUint32(4 + i * 8, Math.floor(off / 0x100000000), false);
        view.setUint32(8 + i * 8, off >>> 0, false);
      }
      return makeFullBox('co64', 0, 0, body);
    }
    const body = new Uint8Array(4 + offsets.length * 4);
    const view = new DataView(body.buffer);
    view.setUint32(0, offsets.length, false);
    for (let i = 0; i < offsets.length; i += 1) {
      view.setUint32(4 + i * 4, offsets[i] >>> 0, false);
    }
    return makeFullBox('stco', 0, 0, body);
  }

  function buildInterleavedChunks(videoTrack, audioTrack) {
    const vSamples = videoTrack.samples;
    const aSamples = audioTrack ? audioTrack.samples : [];
    const vChunks = [];
    const aChunks = [];
    const mdatParts = [];
    let mdatOffset = 0;

    let vi = 0;
    let ai = 0;
    const vScale = videoTrack.mdhd.timescale;
    const aScale = audioTrack ? audioTrack.mdhd.timescale : 1;
    let vDts = 0;
    let aDts = 0;
    const CHUNK_SEC = 0.5;

    while (vi < vSamples.length || ai < aSamples.length) {
      const vTime = vi < vSamples.length ? vDts / vScale : Infinity;
      const aTime = ai < aSamples.length ? aDts / aScale : Infinity;

      if (vTime <= aTime) {
        const startOff = mdatOffset;
        const targetTime = vTime + CHUNK_SEC;
        let count = 0;
        while (vi < vSamples.length && (count === 0 || (vDts / vScale) < targetTime)) {
          const s = vSamples[vi];
          mdatParts.push(s.data);
          mdatOffset += s.data.byteLength;
          vDts += s.duration;
          vi += 1;
          count += 1;
        }
        vChunks.push({ relativeOffset: startOff, sampleCount: count });
      } else {
        const startOff = mdatOffset;
        const targetTime = aTime + CHUNK_SEC;
        let count = 0;
        while (ai < aSamples.length && (count === 0 || (aDts / aScale) < targetTime)) {
          const s = aSamples[ai];
          mdatParts.push(s.data);
          mdatOffset += s.data.byteLength;
          aDts += s.duration;
          ai += 1;
          count += 1;
        }
        aChunks.push({ relativeOffset: startOff, sampleCount: count });
      }
    }

    return { vChunks, aChunks, mdatParts, mdatDataSize: mdatOffset };
  }

  function buildTrakBox(track, trackId, movieDurationMs, chunks, chunkOffsetBase, useCo64, isVideo) {
    const tkhd = makeTkhd(trackId, movieDurationMs, track.tkhd, isVideo);
    const mdhd = makeMdhd(track.mdhd.timescale, track.totalDuration, track.mdhd.language);
    const hdlr = makeHdlr(isVideo ? 'vide' : 'soun', isVideo ? 'VideoHandler' : 'SoundHandler');
    const mediaHeader = isVideo ? makeVmhd() : makeSmhd();
    const dinf = makeDinf();

    const stblParts = [track.stsd, makeStts(track.samples)];
    if (isVideo) {
      const stss = makeStss(track.samples);
      if (stss) stblParts.push(stss);
      const ctts = makeCtts(track.samples);
      if (ctts) stblParts.push(ctts);
    }
    stblParts.push(
      makeStsc(chunks),
      makeStsz(track.samples),
      makeChunkOffsetsBox(chunks.map((c) => c.relativeOffset + chunkOffsetBase), useCo64)
    );

    const stbl = makeBox('stbl', ...stblParts);
    const minf = makeBox('minf', mediaHeader, dinf, stbl);
    const mdia = makeBox('mdia', mdhd, hdlr, minf);
    return makeBox('trak', tkhd, mdia);
  }

  function remuxVideoAndAudio(videoBuffer, audioBuffer = null) {
    const videoTrack = extractTrackFromMp4(videoBuffer, 'vide');
    const audioTrack = audioBuffer ? extractTrackFromMp4(audioBuffer, 'soun') : null;

    const movieTimescale = 1000;
    const videoMovieMs = (videoTrack.totalDuration / videoTrack.mdhd.timescale) * movieTimescale;
    const audioMovieMs = audioTrack
      ? (audioTrack.totalDuration / audioTrack.mdhd.timescale) * movieTimescale
      : 0;
    const movieDurationMs = Math.max(videoMovieMs, audioMovieMs);

    const { vChunks, aChunks, mdatParts, mdatDataSize } = buildInterleavedChunks(videoTrack, audioTrack);
    const ftyp = makeFtyp();

    const buildMoov = (offsetBase, useCo64) => {
      const mvhd = makeMvhd(movieTimescale, movieDurationMs, audioTrack ? 3 : 2);
      const tracks = [buildTrakBox(videoTrack, 1, videoMovieMs, vChunks, offsetBase, useCo64, true)];
      if (audioTrack) {
        tracks.push(buildTrakBox(audioTrack, 2, audioMovieMs, aChunks, offsetBase, useCo64, false));
      }
      return makeBox('moov', mvhd, ...tracks);
    };

    let useCo64 = false;
    let moovMeasure = buildMoov(0, false);
    const mdatHeaderSize = mdatDataSize + 8 > 0xffffffff ? 16 : 8;
    let mdatDataOffset = ftyp.byteLength + moovMeasure.byteLength + mdatHeaderSize;

    if (mdatDataOffset + mdatDataSize > 0xffffffff) {
      useCo64 = true;
      moovMeasure = buildMoov(0, true);
      mdatDataOffset = ftyp.byteLength + moovMeasure.byteLength + mdatHeaderSize;
    }

    const moov = buildMoov(mdatDataOffset, useCo64);

    let mdatHeader;
    if (mdatHeaderSize === 16) {
      mdatHeader = new Uint8Array(16);
      const view = new DataView(mdatHeader.buffer);
      view.setUint32(0, 1, false);
      mdatHeader.set(textEncoder.encode('mdat'), 4);
      const largeSize = mdatDataSize + 16;
      view.setUint32(8, Math.floor(largeSize / 0x100000000), false);
      view.setUint32(12, largeSize >>> 0, false);
    } else {
      mdatHeader = new Uint8Array(8);
      const view = new DataView(mdatHeader.buffer);
      view.setUint32(0, mdatDataSize + 8, false);
      mdatHeader.set(textEncoder.encode('mdat'), 4);
    }

    return concatBytes([ftyp, moov, mdatHeader, ...mdatParts]);
  }

  const api = {
    extractTrackFromMp4,
    remuxVideoAndAudio
  };

  globalScope.ReddropMp4 = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
