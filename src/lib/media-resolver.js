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
    if (rawExt === 'gifv' && host === 'i.imgur.com') return true;
    return IMAGE_EXTENSIONS.has(rawExt);
  }

  function isDirectVideoUrl(rawUrl) {
    const parsed = safeParseUrl(rawUrl);
    if (!parsed) return false;
    const extMatch = parsed.pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (!extMatch) return false;
    return VIDEO_EXTENSIONS.has(extMatch[1].toLowerCase());
  }

  function extractRedditVideoId(rawUrl) {
    const parsed = safeParseUrl(rawUrl);
    if (!parsed) return '';
    if (parsed.hostname.toLowerCase() !== 'v.redd.it') return '';
    const match = parsed.pathname.match(/^\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : '';
  }

  function isRedditMediaHost(host) {
    return host === 'i.redd.it' || host === 'preview.redd.it' || host === 'external-preview.redd.it';
  }

  function isAvatarOrStaticAsset(rawUrl) {
    const parsed = safeParseUrl(rawUrl);
    if (!parsed) return true;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (
      host.includes('redditstatic.com') ||
      host.includes('styles.redditmedia.com') ||
      host.includes('emoji.redditmedia.com') ||
      host === 'b.thumbs.redditmedia.com' ||
      host === 'a.thumbs.redditmedia.com'
    ) {
      return true;
    }
    if (
      path.includes('avatar') ||
      path.includes('snoovatar') ||
      path.includes('award_images') ||
      path.includes('communityicon') ||
      path.includes('bannerbackground')
    ) {
      return true;
    }
    return false;
  }

  function addUnique(list, url) {
    if (typeof url === 'string' && url.length > 0 && !list.includes(url)) {
      list.push(url);
    }
  }

  function upgradeImgurUrl(parsed) {
    const host = parsed.hostname.toLowerCase();
    if (host !== 'i.imgur.com') return null;
    if (/\.gifv$/i.test(parsed.pathname)) {
      return `https://i.imgur.com${parsed.pathname.replace(/\.gifv$/i, '.gif')}`;
    }
    return `https://i.imgur.com${parsed.pathname}`;
  }

  function parseXmlAttributes(attrString) {
    const attrs = {};
    const regex = /([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = regex.exec(attrString)) !== null) {
      attrs[match[1]] = decodeHtmlEntities(match[2]);
    }
    return attrs;
  }

  function resolveDashBaseUrl(basePath, manifestUrl) {
    if (!basePath) return '';
    const trimmed = decodeHtmlEntities(basePath.trim());
    try {
      return new URL(trimmed, manifestUrl).toString();
    } catch {
      return trimmed;
    }
  }

  function parseDashManifest(xmlText, manifestUrl) {
    if (typeof xmlText !== 'string' || !xmlText.includes('<Representation')) {
      return { videoUrls: [], audioUrls: [] };
    }

    const videos = [];
    const audios = [];
    const adaptationRegex = /<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/gi;
    let adaptMatch;

    while ((adaptMatch = adaptationRegex.exec(xmlText)) !== null) {
      const adaptAttrs = parseXmlAttributes(adaptMatch[1]);
      const adaptBody = adaptMatch[2];
      const adaptContentType = (adaptAttrs.contentType || '').toLowerCase();
      const adaptMime = (adaptAttrs.mimeType || '').toLowerCase();

      const repRegex = /<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/gi;
      let repMatch;
      while ((repMatch = repRegex.exec(adaptBody)) !== null) {
        const repAttrs = parseXmlAttributes(repMatch[1]);
        const repBody = repMatch[2];
        const baseMatch = repBody.match(/<BaseURL[^>]*>([^<]+)<\/BaseURL>/i);
        if (!baseMatch) continue;

        const url = resolveDashBaseUrl(baseMatch[1], manifestUrl);
        if (!url) continue;

        const mime = (repAttrs.mimeType || adaptMime).toLowerCase();
        const codecs = (repAttrs.codecs || adaptAttrs.codecs || '').toLowerCase();
        const bandwidth = Number.parseInt(repAttrs.bandwidth || '0', 10) || 0;
        const height = Number.parseInt(repAttrs.height || '0', 10) || 0;
        const width = Number.parseInt(repAttrs.width || '0', 10) || 0;

        const isVideo = adaptContentType === 'video' || mime.startsWith('video/') || /^(avc|hev|hvc|vp0|av0)/.test(codecs);
        const isAudio = adaptContentType === 'audio' || mime.startsWith('audio/') || /^mp4a|opus/.test(codecs);

