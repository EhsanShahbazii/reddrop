(function initReddropMedia(globalScope) {
  'use strict';

  const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp']);
  const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v']);
  const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  const DEFAULT_ROOT_FOLDER = 'Reddrop';

  const MIME_TO_EXT = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/pjpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'image/x-ms-bmp': 'bmp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov'
  };

  const HTML_ENTITY_MAP = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    '#39': "'",
    '#x27': "'",
    '#x2f': '/',
    '#47': '/'
  };

  function decodeHtmlEntities(input) {
    if (typeof input !== 'string' || !input.includes('&')) {
      return typeof input === 'string' ? input : '';
    }
    return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity) => {
      const lower = entity.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(HTML_ENTITY_MAP, lower)) {
        return HTML_ENTITY_MAP[lower];
      }
      if (lower.startsWith('#x')) {
        const code = Number.parseInt(lower.slice(2), 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (lower.startsWith('#')) {
        const code = Number.parseInt(lower.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return match;
    });
  }

  function normalizeExt(ext) {
    if (typeof ext !== 'string') return '';
    const cleaned = ext.trim().toLowerCase().replace(/^\./, '');
    if (cleaned === 'jpeg' || cleaned === 'pjpg' || cleaned === 'pjpeg') return 'jpg';
    if (cleaned === 'gifv') return 'gif';
    if (IMAGE_EXTENSIONS.has(cleaned) || VIDEO_EXTENSIONS.has(cleaned)) return cleaned;
    return '';
  }

  function extensionFromMime(contentType) {
    if (typeof contentType !== 'string') return '';
    const mime = contentType.split(';')[0].trim().toLowerCase();
    return MIME_TO_EXT[mime] || '';
  }

  function safeParseUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
    try {
      const decoded = decodeHtmlEntities(rawUrl.trim());
      const parsed = new URL(decoded, 'https://www.reddit.com');
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function extensionFromUrl(rawUrl) {
    const parsed = safeParseUrl(rawUrl);
    if (!parsed) return '';

    const match = parsed.pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (match) {
      const normalized = normalizeExt(match[1]);
      if (normalized) return normalized;
    }

    const fmt = parsed.searchParams.get('format');
    if (fmt) {
      const normalized = normalizeExt(fmt);
      if (normalized) return normalized;
    }

    return '';
  }

  function isDirectImageUrl(rawUrl) {
    const parsed = safeParseUrl(rawUrl);
    if (!parsed) return false;

    const host = parsed.hostname.toLowerCase();
    if (host === 'v.redd.it') return false;

    if (host === 'i.redd.it' || host === 'preview.redd.it' || host === 'external-preview.redd.it') {
      return parsed.pathname.length > 1;
    }

    if (host === 'imgur.com' || host === 'www.imgur.com' || host === 'm.imgur.com') {
      return false;
    }

    const extMatch = parsed.pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (!extMatch) return false;
    const rawExt = extMatch[1].toLowerCase();
