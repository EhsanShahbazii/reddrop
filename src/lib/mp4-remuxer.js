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
