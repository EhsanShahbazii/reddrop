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

        if (isVideo) {
          videos.push({ url, height, width, bandwidth, codecs });
        } else if (isAudio) {
          audios.push({ url, bandwidth, codecs });
        }
      }
    }

    videos.sort((a, b) => {
      const aH264 = a.codecs.startsWith('avc') || (!a.codecs && /DASH_|CMAF_/i.test(a.url)) ? 1 : 0;
      const bH264 = b.codecs.startsWith('avc') || (!b.codecs && /DASH_|CMAF_/i.test(b.url)) ? 1 : 0;
      if (aH264 !== bH264) return bH264 - aH264;
      if (a.height !== b.height) return b.height - a.height;
      return b.bandwidth - a.bandwidth;
    });

    audios.sort((a, b) => {
      const aAac = a.codecs.startsWith('mp4a') || (!a.codecs && /AUDIO/i.test(a.url)) ? 1 : 0;
      const bAac = b.codecs.startsWith('mp4a') || (!b.codecs && /AUDIO/i.test(b.url)) ? 1 : 0;
      if (aAac !== bAac) return bAac - aAac;
      return b.bandwidth - a.bandwidth;
    });

    const videoUrls = [];
    for (const v of videos) addUnique(videoUrls, v.url);
    const audioUrls = [];
    for (const a of audios) addUnique(audioUrls, a.url);
    return { videoUrls, audioUrls };
  }

  function buildAudioFallbackUrls(baseUrl) {
    const parsed = safeParseUrl(baseUrl);
    if (!parsed || parsed.hostname.toLowerCase() !== 'v.redd.it') return [];
    const dir = parsed.pathname.replace(/\/[^/]*$/, '');
    const names = [
      'DASH_AUDIO_128.mp4',
      'CMAF_AUDIO_128.mp4',
      'DASH_AUDIO_64.mp4',
      'CMAF_AUDIO_64.mp4',
      'DASH_audio.mp4'
    ];
    return names.map((name) => `https://v.redd.it${dir}/${name}`);
  }

  function buildVideoItem(redditVideo, caption = '') {
    if (!redditVideo || typeof redditVideo !== 'object') return null;

    const fallbackUrl = decodeHtmlEntities(redditVideo.fallback_url || '');
    const dashUrl = decodeHtmlEntities(redditVideo.dash_url || '');
    const hlsUrl = decodeHtmlEntities(redditVideo.hls_url || '');
    const isGif = Boolean(redditVideo.is_gif);
    const videoId = extractRedditVideoId(fallbackUrl || dashUrl || hlsUrl);

    const videoCandidates = [];
    if (fallbackUrl) addUnique(videoCandidates, fallbackUrl);
    if (videoId) {
      for (const name of ['DASH_1080.mp4', 'DASH_720.mp4', 'DASH_480.mp4', 'CMAF_1080.mp4', 'CMAF_720.mp4']) {
        addUnique(videoCandidates, `https://v.redd.it/${videoId}/${name}`);
      }
    }

    const finalDashUrl = dashUrl || (videoId ? `https://v.redd.it/${videoId}/DASHPlaylist.mpd` : '');
    const audioCandidates = !isGif && (fallbackUrl || videoId)
      ? buildAudioFallbackUrls(fallbackUrl || `https://v.redd.it/${videoId}/DASH_720.mp4`)
      : [];

    if (!finalDashUrl && videoCandidates.length === 0) return null;

    return {
      kind: 'video',
      dashUrl: finalDashUrl,
      hlsUrl,
      candidates: videoCandidates,
      audioCandidates,
      expectAudio: !isGif,
      extHint: 'mp4',
      isAnimated: isGif,
      caption: typeof caption === 'string' ? caption : ''
    };
  }

  function buildVideoItemFromId(videoId) {
    if (!videoId || !/^[a-zA-Z0-9_-]+$/.test(videoId)) return null;
    return buildVideoItem({
      fallback_url: `https://v.redd.it/${videoId}/DASH_720.mp4?source=fallback`,
      dash_url: `https://v.redd.it/${videoId}/DASHPlaylist.mpd`,
      is_gif: false
    });
  }

  function buildImageCandidates(rawUrl, options = {}) {
    const { mediaId = '', mime = '', gifUrl = '', originalUrl = '' } = options;
    const candidates = [];
    const mimeExt = extensionFromMime(mime);
    const decodedRaw = decodeHtmlEntities(rawUrl || '');
    const decodedGif = decodeHtmlEntities(gifUrl || '');
    const decodedOriginal = decodeHtmlEntities(originalUrl || '');
    const isAnimated = Boolean(decodedGif) || mimeExt === 'gif' || extensionFromUrl(decodedRaw) === 'gif';

    let extHint = mimeExt || extensionFromUrl(decodedGif) || extensionFromUrl(decodedRaw) || extensionFromUrl(decodedOriginal);

    if (decodedGif) {
      const parsedGif = safeParseUrl(decodedGif);
      if (parsedGif && parsedGif.hostname.toLowerCase() === 'i.redd.it') {
        addUnique(candidates, `https://i.redd.it${parsedGif.pathname}`);
      } else {
        if (mediaId && /^[a-zA-Z0-9_-]+$/.test(mediaId)) {
          addUnique(candidates, `https://i.redd.it/${mediaId}.gif`);
        }
        addUnique(candidates, decodedGif);
      }
      extHint = 'gif';
    }

    if (decodedOriginal && isDirectImageUrl(decodedOriginal)) {
      const parsedOrig = safeParseUrl(decodedOriginal);
      if (parsedOrig) {
        const origHost = parsedOrig.hostname.toLowerCase();
        if (origHost === 'i.redd.it') {
          addUnique(candidates, `https://i.redd.it${parsedOrig.pathname}`);
        } else if (origHost === 'i.imgur.com') {
          addUnique(candidates, upgradeImgurUrl(parsedOrig));
        } else if (origHost !== 'preview.redd.it' && origHost !== 'external-preview.redd.it') {
          addUnique(candidates, parsedOrig.toString());
        }
      }
    }

    if (!decodedGif && mediaId && /^[a-zA-Z0-9_-]+$/.test(mediaId) && extHint) {
      addUnique(candidates, `https://i.redd.it/${mediaId}.${extHint}`);
    }

    const parsed = safeParseUrl(decodedRaw);
    if (parsed) {
      const host = parsed.hostname.toLowerCase();
      const baseName = parsed.pathname.replace(/^\/+/, '');

      if (host === 'i.redd.it' && baseName) {
        addUnique(candidates, `https://i.redd.it/${baseName}`);
      } else if (host === 'preview.redd.it' && baseName) {
        addUnique(candidates, `https://i.redd.it/${baseName}`);
        const v0Match = baseName.match(/-v0-([a-zA-Z0-9]+\.[a-zA-Z0-9]{2,5})$/);
        if (v0Match) {
          addUnique(candidates, `https://i.redd.it/${v0Match[1]}`);
        }
        addUnique(candidates, parsed.toString());
      } else if (host === 'external-preview.redd.it') {
        addUnique(candidates, parsed.toString());
      } else if (host === 'i.imgur.com') {
        addUnique(candidates, upgradeImgurUrl(parsed));
        addUnique(candidates, parsed.toString());
      } else if (isDirectImageUrl(parsed.toString())) {
        addUnique(candidates, parsed.toString());
      }
    }

    if (decodedOriginal && isDirectImageUrl(decodedOriginal)) {
      const parsedOrig = safeParseUrl(decodedOriginal);
      if (parsedOrig && parsedOrig.hostname.toLowerCase() === 'preview.redd.it') {
        addUnique(candidates, parsedOrig.toString());
      }
    }

    return {
      candidates,
      extHint: extHint || 'jpg',
      isAnimated
    };
  }

  function pickBestSrcsetUrl(srcset) {
    if (typeof srcset !== 'string' || !srcset.trim()) return '';
    const parts = srcset.split(/,\s+(?=https?:\/\/|\/)/);
    let bestUrl = '';
    let bestScore = -1;

    for (const part of parts) {
      const tokens = part.trim().split(/\s+/);
      if (!tokens[0]) continue;
      const url = decodeHtmlEntities(tokens[0]);
      const descriptor = tokens[1] || '1x';
      let score = 0;
      if (/^\d+w$/i.test(descriptor)) {
        score = Number.parseInt(descriptor, 10);
      } else if (/^[\d.]+x$/i.test(descriptor)) {
        score = Number.parseFloat(descriptor) * 1000;
      } else {
        score = 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestUrl = url;
      }
    }
    return bestUrl;
  }

  function unwrapPostObject(jsonPayload) {
    if (!jsonPayload) return null;
    let post = null;
    if (Array.isArray(jsonPayload)) {
      post = jsonPayload[0]?.data?.children?.[0]?.data || null;
    } else if (jsonPayload.data?.children?.[0]?.data) {
      post = jsonPayload.data.children[0].data;
    } else if (jsonPayload.data && typeof jsonPayload.data === 'object' && jsonPayload.data.id) {
      post = jsonPayload.data;
    } else if (typeof jsonPayload === 'object' && (jsonPayload.id || jsonPayload.media_metadata || jsonPayload.url)) {
      post = jsonPayload;
    }
    return post;
  }

  function extractMediaMetadataItem(mediaId, meta, caption = '') {
    if (!meta || meta.status !== 'valid') return null;
    if (meta.e === 'RedditVideo') {
      if (meta.dashUrl || meta.hlsUrl) {
        return buildVideoItem({
          dash_url: meta.dashUrl || '',
          hls_url: meta.hlsUrl || '',
          fallback_url: meta.s?.mp4 || '',
          is_gif: false
        }, caption);
      }
      if (meta.s?.mp4) {
        return {
          kind: 'video',
          dashUrl: '',
          hlsUrl: '',
          candidates: [decodeHtmlEntities(meta.s.mp4)],
          audioCandidates: [],
          expectAudio: false,
          extHint: 'mp4',
          isAnimated: false,
          caption: typeof caption === 'string' ? caption : ''
        };
      }
      return null;
    }

    const source = meta.s || {};
    const isAnimated = meta.e === 'AnimatedImage' || Boolean(source.gif);
    const rawUrl = source.u || source.gif || '';
    if (!rawUrl && !source.gif) return null;

    const built = buildImageCandidates(rawUrl, {
      mediaId,
      mime: meta.m || '',
      gifUrl: isAnimated ? (source.gif || '') : ''
    });

    if (built.candidates.length === 0) return null;
    return {
      kind: 'image',
      candidates: built.candidates,
      extHint: built.extHint,
      isAnimated: built.isAnimated,
      caption: typeof caption === 'string' ? caption : ''
    };
  }

  function extractMediaFromPostData(post, depth = 0) {
    if (!post || depth > 3) return [];

    if (Array.isArray(post.crosspost_parent_list) && post.crosspost_parent_list.length > 0) {
      const parentItems = extractMediaFromPostData(post.crosspost_parent_list[0], depth + 1);
      if (parentItems.length > 0) return parentItems;
    }

    const galleryItems = post.gallery_data?.items;
    const metadata = post.media_metadata;
    if (Array.isArray(galleryItems) && galleryItems.length > 0 && metadata && typeof metadata === 'object') {
      const items = [];
      for (const item of galleryItems) {
        const mediaId = item?.media_id;
        if (!mediaId) continue;
        const resolved = extractMediaMetadataItem(mediaId, metadata[mediaId], item.caption || '');
        if (resolved) {
          items.push({ ...resolved, index: items.length });
        }
      }
      if (items.length > 0) return items;
    }

    const redditVideo =
      post.secure_media?.reddit_video ||
      post.media?.reddit_video ||
      post.preview?.reddit_video_preview ||
      null;
    if (redditVideo) {
      const videoItem = buildVideoItem(redditVideo);
      if (videoItem) {
        return [{ ...videoItem, index: 0 }];
      }
    }

    const rawDestUrl = decodeHtmlEntities(post.url_overridden_by_dest || post.url || '');
    const vRedditId = extractRedditVideoId(rawDestUrl);
    if (vRedditId) {
      const videoItem = buildVideoItemFromId(vRedditId);
      if (videoItem) return [{ ...videoItem, index: 0 }];
    }
    if (isDirectVideoUrl(rawDestUrl)) {
      return [{
        index: 0,
        kind: 'video',
        dashUrl: '',
        hlsUrl: '',
        candidates: [rawDestUrl],
        audioCandidates: [],
        expectAudio: false,
        extHint: extensionFromUrl(rawDestUrl) || 'mp4',
        isAnimated: false,
        caption: ''
      }];
    }

    const isHostedVideo = Boolean(post.is_video) || post.post_hint === 'hosted:video';
    if (!isHostedVideo) {
      const previewImg = post.preview?.images?.[0] || null;
      const previewSourceUrl = decodeHtmlEntities(previewImg?.source?.url || '');
      const previewGifUrl = decodeHtmlEntities(previewImg?.variants?.gif?.source?.url || '');

      const primaryIsImage = isDirectImageUrl(rawDestUrl);
      const isImageHint = post.post_hint === 'image';

      if (primaryIsImage || isImageHint) {
        const built = buildImageCandidates(previewSourceUrl || rawDestUrl, {
          gifUrl: previewGifUrl,
          originalUrl: rawDestUrl
        });
        if (built.candidates.length > 0) {
          return [{
            index: 0,
            kind: 'image',
            candidates: built.candidates,
            extHint: built.extHint,
            isAnimated: built.isAnimated,
            caption: ''
          }];
        }
      }
    }

    if (metadata && typeof metadata === 'object') {
      const keys = Object.keys(metadata);
      const selftext = typeof post.selftext === 'string' ? post.selftext : '';
      if (selftext) {
        keys.sort((a, b) => {
          const ia = selftext.indexOf(a);
          const ib = selftext.indexOf(b);
          if (ia === -1 && ib === -1) return 0;
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        });
      }
      const items = [];
      for (const mediaId of keys) {
        const resolved = extractMediaMetadataItem(mediaId, metadata[mediaId]);
        if (resolved) {
          items.push({ ...resolved, index: items.length });
        }
      }
      if (items.length > 0) return items;
    }

    return [];
  }

  function cleanSubredditName(raw) {
    if (typeof raw !== 'string') return 'reddit';
    const cleaned = raw.trim().replace(/^\/?r\//i, '').replace(/\/+$/, '');
    return cleaned || 'reddit';
  }

  function cleanPostId(raw) {
    if (typeof raw !== 'string') return '';
    return raw.trim().replace(/^t3_/i, '');
  }

  function cleanAuthorName(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/^\/?(?:u|user)\//i, '').replace(/\/+$/, '');
    if (!cleaned) return '';
    const lower = cleaned.toLowerCase();
    if (lower === '[deleted]' || lower === 'automoderator' || lower === 'deleted') return '';
    if (!/^[a-zA-Z0-9_-]{3,20}$/.test(cleaned)) return '';
    return cleaned;
  }

  function resolvePostFromJson(jsonPayload) {
    const post = unwrapPostObject(jsonPayload);
    if (!post) return null;

    const images = extractMediaFromPostData(post);
    return {
      post: {
        id: cleanPostId(post.id || post.name || ''),
        title: decodeHtmlEntities(post.title || ''),
        subreddit: cleanSubredditName(post.subreddit_name_prefixed || post.subreddit || ''),
        author: cleanAuthorName(post.author || ''),
        flair: decodeHtmlEntities(post.link_flair_text || ''),
        score: Number.isFinite(Number(post.score)) ? Math.max(0, Math.trunc(Number(post.score))) : 0,
        numComments: Number.isFinite(Number(post.num_comments)) ? Math.max(0, Math.trunc(Number(post.num_comments))) : 0,
        createdUtc: Number.isFinite(Number(post.created_utc)) ? Math.max(0, Math.trunc(Number(post.created_utc))) : 0,
        permalink: typeof post.permalink === 'string' ? post.permalink : ''
      },
      images
    };
  }

  function canonicalRedditMediaId(parsed) {
    const host = parsed.hostname.toLowerCase();
    if (host !== 'i.redd.it' && host !== 'preview.redd.it' && host !== 'external-preview.redd.it') {
      return '';
    }
    const baseName = parsed.pathname.replace(/^\/+/, '').toLowerCase();
    if (!baseName) return '';
    // Normalize slug-v0-<id>.ext -> <id> and strip extension so preview/raw/jpeg variants collide cleanly.
    const v0Match = baseName.match(/-v0-([a-z0-9]+)(?:\.[a-z0-9]{2,5})?$/);
    if (v0Match) return v0Match[1];
    return baseName.replace(/\.(?:jpe?g|pjpg|png|webp|gif|avif|bmp)$/, '');
  }

  function resolveFromDomFallback(domInfo) {
    if (!domInfo || typeof domInfo !== 'object') return { post: {}, images: [] };

    const postMeta = {
      id: cleanPostId(domInfo.postId || ''),
      title: decodeHtmlEntities(domInfo.title || ''),
      subreddit: cleanSubredditName(domInfo.subreddit || ''),
      author: cleanAuthorName(domInfo.author || ''),
      permalink: typeof domInfo.permalink === 'string' ? domInfo.permalink : ''
    };

    const videoUrlList = Array.isArray(domInfo.videoUrls) ? domInfo.videoUrls : [];
    const videoItems = [];
    for (const vUrl of videoUrlList) {
      if (typeof vUrl !== 'string' || !vUrl) continue;
      const vid = extractRedditVideoId(vUrl);
      if (vid) {
        const item = buildVideoItemFromId(vid);
        if (item) videoItems.push({ ...item, index: videoItems.length });
      } else if (isDirectVideoUrl(vUrl)) {
        videoItems.push({
          index: videoItems.length,
          kind: 'video',
          dashUrl: '',
          hlsUrl: '',
          candidates: [decodeHtmlEntities(vUrl)],
          audioCandidates: [],
          expectAudio: false,
          extHint: extensionFromUrl(vUrl) || 'mp4',
          isAnimated: false,
          caption: ''
        });
      }
    }
    if (domInfo.contentHref) {
      const vid = extractRedditVideoId(domInfo.contentHref);
      if (vid && videoItems.length === 0) {
        const item = buildVideoItemFromId(vid);
        if (item) videoItems.push({ ...item, index: 0 });
      } else if (isDirectVideoUrl(domInfo.contentHref) && videoItems.length === 0) {
        videoItems.push({
          index: 0,
          kind: 'video',
          dashUrl: '',
          hlsUrl: '',
          candidates: [decodeHtmlEntities(domInfo.contentHref)],
          audioCandidates: [],
          expectAudio: false,
          extHint: extensionFromUrl(domInfo.contentHref) || 'mp4',
          isAnimated: false,
          caption: ''
        });
      }
    }
    if (domInfo.postType === 'video' && videoItems.length > 0) {
      return { post: postMeta, images: [videoItems[0]] };
    }

    const rawUrls = [];
    const mediaList = Array.isArray(domInfo.mediaUrls) ? domInfo.mediaUrls : [];
    for (const url of mediaList) {
      if (typeof url === 'string' && !isAvatarOrStaticAsset(url)) {
        addUnique(rawUrls, decodeHtmlEntities(url));
      }
    }
    if (rawUrls.length === 0 && domInfo.contentHref && isDirectImageUrl(domInfo.contentHref)) {
      addUnique(rawUrls, decodeHtmlEntities(domInfo.contentHref));
    }

    // Prefer non-blurred direct i.redd.it and non-slug preview URLs ahead of slug-v0 or blurred copies.
    const urlPriority = (u) => {
      const blurPenalty = /[?&]blur=/i.test(u) ? 10 : 0;
      const parsedUrl = safeParseUrl(u);
      if (!parsedUrl) return blurPenalty + 9;
      const host = parsedUrl.hostname.toLowerCase();
      if (host === 'i.redd.it') return blurPenalty;
      if (host === 'preview.redd.it') {
        return blurPenalty + (/-v0-/i.test(parsedUrl.pathname) ? 2 : 1);
      }
      if (host === 'external-preview.redd.it') return blurPenalty + 3;
      return blurPenalty + 1;
    };
    rawUrls.sort((a, b) => urlPriority(a) - urlPriority(b));

    const seenKeys = new Set();
    const seenPrimaryCandidates = new Set();
    const images = [];

    for (const url of rawUrls) {
      const parsed = safeParseUrl(url);
      if (!parsed) continue;
      const redditId = canonicalRedditMediaId(parsed);
      const dedupeKey = redditId
        ? `redd:${redditId}`
        : `${parsed.hostname.toLowerCase()}${parsed.pathname.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;

      const isExternalPreview = parsed.hostname.toLowerCase() === 'external-preview.redd.it';
      const canUseContentHref =
        domInfo.contentHref &&
        isDirectImageUrl(domInfo.contentHref) &&
        (rawUrls.length === 1 || isExternalPreview);

      const built = buildImageCandidates(url, {
        originalUrl: canUseContentHref ? domInfo.contentHref : ''
      });
      if (built.candidates.length === 0) continue;

      // Second safety net: never allow two items whose primary resolved candidate URLs collide.
      const primaryNorm = built.candidates[0].toLowerCase();
      if (seenPrimaryCandidates.has(primaryNorm)) continue;

      seenKeys.add(dedupeKey);
      seenPrimaryCandidates.add(primaryNorm);
      images.push({
        index: images.length,
        kind: 'image',
        candidates: built.candidates,
        extHint: built.extHint,
        isAnimated: built.isAnimated,
        caption: ''
      });
    }

    if (images.length === 0 && videoItems.length > 0) {
      return { post: postMeta, images: [videoItems[0]] };
    }

    return {
      post: postMeta,
      images
    };
  }

  function needsJsonLookup(domInfo) {
    if (!domInfo || typeof domInfo !== 'object') return true;
    if (domInfo.isCrosspost) return true;
    if (
      domInfo.postType === 'gallery' ||
      domInfo.postType === 'video' ||
      domInfo.postType === 'multi_media' ||
      domInfo.postType === 'self' ||
      domInfo.postType === 'text'
    ) {
      return true;
    }
    if ((domInfo.imageCount || 0) > 1) return true;
    if (!domInfo.contentHref) return true;

    const parsed = safeParseUrl(domInfo.contentHref);
    if (!parsed) return true;

    const host = parsed.hostname.toLowerCase();
    if (domInfo.postType === 'image' && (host === 'i.redd.it' || (host === 'i.imgur.com' && isDirectImageUrl(parsed.toString())))) {
      return false;
    }

    return true;
  }

  function sanitizeFilenamePart(raw, maxLen = 64) {
    if (typeof raw !== 'string') return '';
    let clean = raw
      .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, '');

    if (clean.length > maxLen) {
      clean = clean.slice(0, maxLen).trim().replace(/[.\s]+$/g, '');
    }

    if (RESERVED_WINDOWS_NAMES.test(clean)) {
      clean = `_${clean}`;
    }

    return clean;
  }

  function buildDownloadPath({
    subreddit = 'reddit',
    title = '',
    postId = '',
    index = 0,
    total = 1,
    ext = 'jpg',
    organizeBySubreddit = false
  }) {
    const safeSub = sanitizeFilenamePart(cleanSubredditName(subreddit), 32) || 'reddit';
    const safeTitle = sanitizeFilenamePart(title, 60);
    const safeId = sanitizeFilenamePart(cleanPostId(postId), 20);
    const safeExt = normalizeExt(ext) || 'jpg';

    let base = safeTitle ? `${safeSub} - ${safeTitle}` : `${safeSub} - media`;
    if (safeId) {
      base += ` (${safeId})`;
    }

    if (total > 1) {
      const padWidth = Math.max(2, String(total).length);
      base += `_${String(index + 1).padStart(padWidth, '0')}`;
    }

    const folder = organizeBySubreddit ? `${DEFAULT_ROOT_FOLDER}/${safeSub}` : DEFAULT_ROOT_FOLDER;
    return `${folder}/${base}.${safeExt}`;
  }

  function buildJsonUrl(permalink) {
    if (typeof permalink !== 'string' || !permalink.trim()) return '';
    const parsed = safeParseUrl(permalink.trim());
    if (!parsed) return '';
    let path = parsed.pathname.replace(/\/+$/, '');
    if (!path.endsWith('.json')) {
      path += '/.json';
    }
    return `https://www.reddit.com${path}?raw_json=1`;
  }

  const api = {
    DEFAULT_ROOT_FOLDER,
    decodeHtmlEntities,
    normalizeExt,
    extensionFromMime,
    extensionFromUrl,
    isDirectImageUrl,
    isDirectVideoUrl,
    extractRedditVideoId,
    parseDashManifest,
    buildVideoItem,
    buildVideoItemFromId,
    isAvatarOrStaticAsset,
    buildImageCandidates,
    pickBestSrcsetUrl,
    resolvePostFromJson,
    resolveFromDomFallback,
    needsJsonLookup,
    sanitizeFilenamePart,
    buildDownloadPath,
    buildJsonUrl,
    cleanSubredditName,
    cleanPostId
  };

  globalScope.ReddropMedia = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
