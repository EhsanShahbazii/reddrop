(function initReddropDedupe(globalScope) {
  'use strict';

  const VALID_SORTS = new Set(['hot', 'new', 'top', 'rising']);
  const VALID_TIMES = new Set(['hour', 'day', 'week', 'month', 'year', 'all']);
  const REDDIT_HOSTS = new Set([
    'www.reddit.com',
    'reddit.com',
    'old.reddit.com',
    'sh.reddit.com',
    'new.reddit.com',
    'm.reddit.com',
    'np.reddit.com'
  ]);

  function normalizeSubredditToken(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/^\/?r\//i, '').replace(/\/+$/, '');
    if (!/^[a-zA-Z0-9_]{2,24}$/.test(cleaned)) return '';
    return cleaned;
  }

  function parseSubredditInput(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const trimmed = raw.trim();

    // Direct URL input (e.g. https://www.reddit.com/r/photography/top/?t=month)
    if (/^https?:\/\//i.test(trimmed)) {
      let parsed;
      try {
        parsed = new URL(trimmed);
      } catch {
        return null;
      }
      if (!REDDIT_HOSTS.has(parsed.hostname.toLowerCase())) {
        return null;
      }
      const match = parsed.pathname.match(/^\/r\/([a-zA-Z0-9_]{2,24})(?:\/(hot|new|top|rising))?\/?$/i);
      if (!match) return null;
      const sortFromUrl = match[2] ? match[2].toLowerCase() : '';
      const timeParam = (parsed.searchParams.get('t') || '').toLowerCase();
      return {
        subreddit: match[1],
        sortFromUrl: VALID_SORTS.has(sortFromUrl) ? sortFromUrl : '',
        timeFromUrl: VALID_TIMES.has(timeParam) ? timeParam : ''
      };
    }

    // Path or plain name input (e.g. r/photography, /r/photography/new, photography)
    const pathMatch = trimmed.match(/^\/?r\/([a-zA-Z0-9_]{2,24})(?:\/(hot|new|top|rising))?\/?$/i);
    if (pathMatch) {
      return {
        subreddit: pathMatch[1],
        sortFromUrl: pathMatch[2] ? pathMatch[2].toLowerCase() : '',
        timeFromUrl: ''
      };
    }

    const plain = normalizeSubredditToken(trimmed);
    if (!plain) return null;
    return { subreddit: plain, sortFromUrl: '', timeFromUrl: '' };
  }

  function buildSubredditJsonUrl({ subreddit, sort = 'hot', time = 'month', after = '', limit = 100 }) {
    const cleanSub = normalizeSubredditToken(subreddit);
    if (!cleanSub) return '';
    const safeSort = VALID_SORTS.has(sort) ? sort : 'hot';
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 100));

    const url = new URL(`https://www.reddit.com/r/${cleanSub}/${safeSort}.json`);
    url.searchParams.set('raw_json', '1');
    url.searchParams.set('limit', String(safeLimit));
    if (safeSort === 'top') {
      url.searchParams.set('t', VALID_TIMES.has(time) ? time : 'month');
    }
    if (typeof after === 'string' && after.trim()) {
      url.searchParams.set('after', after.trim());
    }
    return url.toString();
  }

  function normalizeUsernameToken(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/^\/?(?:u|user)\//i, '').replace(/\/+$/, '');
    if (!/^[a-zA-Z0-9_-]{3,20}$/.test(cleaned)) return '';
    return cleaned;
  }

  /**
   * Parse either a subreddit (r/name, URL, or plain name) or a user profile (u/name or /user/name URL).
   *
   * @returns {{ kind: 'subreddit' | 'user', name: string, label: string, subreddit: string, sortFromUrl: string, timeFromUrl: string } | null}
   */
  function parseTargetInput(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const trimmed = raw.trim();

    if (/^https?:\/\//i.test(trimmed)) {
      let parsed;
      try {
        parsed = new URL(trimmed);
      } catch {
        return null;
      }
      if (!REDDIT_HOSTS.has(parsed.hostname.toLowerCase())) {
        return null;
      }

      const subMatch = parsed.pathname.match(/^\/r\/([a-zA-Z0-9_]{2,24})(?:\/(hot|new|top|rising))?\/?$/i);
      if (subMatch) {
        const sortFromUrl = subMatch[2] ? subMatch[2].toLowerCase() : '';
        const timeParam = (parsed.searchParams.get('t') || '').toLowerCase();
        return {
          kind: 'subreddit',
          name: subMatch[1],
          label: `r/${subMatch[1]}`,
          subreddit: subMatch[1],
          sortFromUrl: VALID_SORTS.has(sortFromUrl) ? sortFromUrl : '',
          timeFromUrl: VALID_TIMES.has(timeParam) ? timeParam : ''
        };
      }

      const userMatch = parsed.pathname.match(/^\/(?:u|user)\/([a-zA-Z0-9_-]{3,20})(?:\/(?:submitted|posts))?\/?$/i);
      if (userMatch) {
        const sortParam = (parsed.searchParams.get('sort') || '').toLowerCase();
        const timeParam = (parsed.searchParams.get('t') || '').toLowerCase();
        return {
          kind: 'user',
          name: userMatch[1],
          label: `u/${userMatch[1]}`,
          subreddit: '',
          sortFromUrl: VALID_SORTS.has(sortParam) ? sortParam : '',
          timeFromUrl: VALID_TIMES.has(timeParam) ? timeParam : ''
        };
      }

      return null;
    }

    const userPathMatch = trimmed.match(/^\/?(?:u|user)\/([a-zA-Z0-9_-]{3,20})(?:\/(?:submitted|posts))?\/?$/i);
    if (userPathMatch) {
      return {
        kind: 'user',
        name: userPathMatch[1],
        label: `u/${userPathMatch[1]}`,
        subreddit: '',
        sortFromUrl: '',
        timeFromUrl: ''
      };
    }

    const sub = parseSubredditInput(trimmed);
    if (!sub) return null;
    return {
      kind: 'subreddit',
      name: sub.subreddit,
      label: `r/${sub.subreddit}`,
      subreddit: sub.subreddit,
      sortFromUrl: sub.sortFromUrl,
      timeFromUrl: sub.timeFromUrl
    };
  }

  function buildTargetJsonUrl({ kind = 'subreddit', name = '', subreddit = '', sort = 'hot', time = 'month', after = '', limit = 100 }) {
    if (kind === 'user') {
      const cleanUser = normalizeUsernameToken(name);
      if (!cleanUser) return '';
      const userSort = (sort === 'new' || sort === 'top' || sort === 'hot') ? sort : 'hot';
      const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 100));
      const url = new URL(`https://www.reddit.com/user/${cleanUser}/submitted.json`);
      url.searchParams.set('raw_json', '1');
      url.searchParams.set('limit', String(safeLimit));
      url.searchParams.set('sort', userSort);
      if (userSort === 'top') {
        url.searchParams.set('t', VALID_TIMES.has(time) ? time : 'month');
      }
      if (typeof after === 'string' && after.trim()) {
        url.searchParams.set('after', after.trim());
      }
      return url.toString();
    }

    return buildSubredditJsonUrl({ subreddit: name || subreddit, sort, time, after, limit });
  }

  function getBasename(filePath) {
    if (typeof filePath !== 'string') return '';
    const normalized = filePath.replace(/\\/g, '/').normalize('NFC');
    const parts = normalized.split('/');
    return parts[parts.length - 1] || '';
  }

  function normalizeFilenameKey(filePath) {
    return getBasename(filePath).trim().toLowerCase();
  }

  function normalizeUrlKey(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      const host = parsed.hostname.toLowerCase();
      if (host === 'i.redd.it' || host === 'v.redd.it') {
        return `${host}${parsed.pathname.toLowerCase()}`;
      }
      return `${host}${parsed.pathname.toLowerCase()}${parsed.search}`;
    } catch {
      return '';
    }
  }

  /**
   * Extract Reddit post ID and optional 0-based gallery index from Reddrop-formatted filenames:
   *   "Subreddit - Title (abc123).jpg"      -> { postId: 'abc123', index: null }
   *   "Subreddit - Title (abc123)_03.png"   -> { postId: 'abc123', index: 2 }
   *   "Subreddit - Title (abc123) (1).jpg"  -> { postId: 'abc123', index: null }
   */
  function extractPostIdAndIndexFromFilename(filePath) {
    const base = getBasename(filePath);
    if (!base) return null;

    // Strip extension
    const stem = base.replace(/\.[a-zA-Z0-9]{2,5}$/, '');

    // Strip Chrome/Finder duplicate suffixes like " (1)" or " copy 2" after a post ID or gallery index
    const withoutDup = stem.replace(/(?:\s+\(\d+\)|\s+copy(?:\s+\d+)?)+$/i, '');

    // Match trailing " (<postId>)_<index>" or " (<postId>)"
    const match = withoutDup.match(/\(([a-z0-9]{4,12})\)(?:_(\d{1,4}))?$/i);
    if (!match) return null;

    const postId = match[1].toLowerCase();
    const index = match[2] !== undefined ? Math.max(0, Number.parseInt(match[2], 10) - 1) : null;
    return { postId, index };
  }

  function extractPostIdFromFilename(filePath) {
    const parsed = extractPostIdAndIndexFromFilename(filePath);
    return parsed ? parsed.postId : '';
  }

  function buildDedupeIndex({
    folderEntries = [],
    downloadItems = [],
    ledgerIds = [],
    includeLedger = false
  } = {}) {
    const postIds = new Set();
    const singlePostIds = new Set();
    const galleryItemKeys = new Set();
    const ledgerPostIds = new Set();
    const basenames = new Set();
    const urlKeys = new Set();

    let folderFiles = 0;
    let existingDownloads = 0;
    let ledgerCount = 0;

    const ingestPath = (filePath) => {
      const key = normalizeFilenameKey(filePath);
      if (!key) return;
      basenames.add(key);

      const parsed = extractPostIdAndIndexFromFilename(filePath);
      if (!parsed) return;
      postIds.add(parsed.postId);
      if (parsed.index === null) {
        singlePostIds.add(parsed.postId);
      } else {
        galleryItemKeys.add(`${parsed.postId}:${parsed.index}`);
      }
    };

    for (const entry of folderEntries) {
      const rel = typeof entry === 'string' ? entry : (entry?.path || entry?.name || '');
      if (!rel) continue;
      folderFiles += 1;
      ingestPath(rel);
    }

    for (const dl of downloadItems) {
      if (!dl || typeof dl !== 'object') continue;
      if (dl.exists === false) continue;
      if (dl.state && dl.state !== 'complete' && dl.state !== 'in_progress') continue;
      if (dl.state === 'complete' && dl.fileSize === 0) continue;
      existingDownloads += 1;
      if (dl.filename) ingestPath(dl.filename);
      for (const candidateUrl of [dl.url, dl.finalUrl]) {
        const uk = normalizeUrlKey(candidateUrl);
        if (uk) urlKeys.add(uk);
      }
    }

    if (includeLedger && Array.isArray(ledgerIds)) {
      for (const rawId of ledgerIds) {
        const clean = typeof rawId === 'string' ? rawId.trim().replace(/^t3_/i, '').toLowerCase() : '';
        if (!clean) continue;
        ledgerCount += 1;
        postIds.add(clean);
        singlePostIds.add(clean);
        ledgerPostIds.add(clean);
      }
    }

    return {
      postIds,
      singlePostIds,
      galleryItemKeys,
      ledgerPostIds,
      basenames,
      urlKeys,
      counts: {
        folderFiles,
        existingDownloads,
        ledgerIds: ledgerCount,
        uniquePostIds: postIds.size
      }
    };
  }

  function recordItemInIndex(index, postId, itemIndex, total, filename, urls = []) {
    if (!index) return;
    const cleanId = typeof postId === 'string' ? postId.trim().replace(/^t3_/i, '').toLowerCase() : '';
    if (cleanId) {
      index.postIds.add(cleanId);
      if (total <= 1) {
        index.singlePostIds.add(cleanId);
      } else {
        index.galleryItemKeys.add(`${cleanId}:${itemIndex}`);
      }
    }
    if (filename) {
      index.basenames.add(normalizeFilenameKey(filename));
    }
    for (const url of urls) {
      const uk = normalizeUrlKey(url);
      if (uk) index.urlKeys.add(uk);
    }
  }

  function isItemDuplicate(postId, itemIndex, total, item, index) {
    if (!index) return '';
    const cleanId = typeof postId === 'string' ? postId.trim().replace(/^t3_/i, '').toLowerCase() : '';

    if (cleanId) {
      if (total <= 1 && index.singlePostIds.has(cleanId)) {
        return 'Post already exists in folder or downloads';
      }
      if (total > 1 && index.galleryItemKeys.has(`${cleanId}:${itemIndex}`)) {
        return `Slide ${itemIndex + 1} already exists`;
      }
      if (total > 1 && index.ledgerPostIds && index.ledgerPostIds.has(cleanId)) {
        return 'Post already in saved history';
      }
    }

    const candidates = Array.isArray(item?.candidates) ? item.candidates : [];
    for (const url of candidates) {
      const uk = normalizeUrlKey(url);
      if (uk && index.urlKeys.has(uk)) {
        return 'Image/video URL already exists on disk';
      }
    }

    return '';
  }

  function filterDuplicateItems({ postId, items, index }) {
    if (!Array.isArray(items) || items.length === 0) {
      return { action: 'skip-all', itemsToDownload: [], skippedCount: 0, reason: 'No media items' };
    }
    if (!index) {
      return {
        action: 'download',
        itemsToDownload: items.map((item, idx) => ({
          ...item,
          originalIndex: idx,
          originalTotal: items.length
        })),
        skippedCount: 0,
        reason: ''
      };
    }

    const total = items.length;
    const itemsToDownload = [];
    let skippedCount = 0;
    let firstReason = '';

    for (let i = 0; i < total; i += 1) {
      const item = items[i];
      const dupReason = isItemDuplicate(postId, i, total, item, index);
      if (dupReason) {
        skippedCount += 1;
        if (!firstReason) firstReason = dupReason;
      } else {
        itemsToDownload.push({
          ...item,
          originalIndex: i,
          originalTotal: total
        });
      }
    }

    if (itemsToDownload.length === 0) {
      return {
        action: 'skip-all',
        itemsToDownload: [],
        skippedCount,
        reason: total > 1 ? `All ${total} items already saved (${firstReason})` : (firstReason || 'Already exists on disk')
      };
    }

    return {
      action: skippedCount > 0 ? 'skip-partial' : 'download',
      itemsToDownload,
      skippedCount,
      reason: skippedCount > 0 ? `${skippedCount} of ${total} already saved` : ''
    };
  }

  function classifyPostMedia(rawPost, items) {
    if (!Array.isArray(items) || items.length === 0) return 'none';
    if (rawPost?.is_gallery || items.length > 1) return 'gallery';
    const first = items[0];
    if (first.isAnimated) return 'gif';
    if (first.kind === 'video') return 'video';
    return 'image';
  }

  function matchesMediaFilters(rawPost, items, filters = {}) {
    const kind = classifyPostMedia(rawPost, items);
    if (kind === 'none') return false;
    if (kind === 'gallery') return filters.galleries !== false;
    if (kind === 'gif') return filters.gifs !== false;
    if (kind === 'video') return filters.videos !== false;
    return filters.images !== false;
  }

  function extractXmlAttr(tagStr, attrName) {
    // Require start-of-string or whitespace before attribute name so "id" never matches "author-id" or "subreddit-id".
    const regex = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const m = tagStr.match(regex);
    if (!m) return '';
    const raw = m[1] !== undefined ? m[1] : m[2];
    return raw
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }

  function extractMorePostsUrl(html) {
    if (typeof html !== 'string' || !html) return '';
    const partialMatch = html.match(/src\s*=\s*(?:"(\/svc\/shreddit\/community-more-posts\/[^"]+)"|'(\/svc\/shreddit\/community-more-posts\/[^']+)')/i);
    if (partialMatch) {
      return (partialMatch[1] || partialMatch[2]).replace(/&amp;/g, '&');
    }
    return '';
  }

  function extractMorePostsCursor(html) {
    const nextUrl = extractMorePostsUrl(html);
    if (nextUrl) {
      const qIdx = nextUrl.indexOf('?');
      if (qIdx !== -1) {
        const params = new URLSearchParams(nextUrl.slice(qIdx + 1));
        const after = params.get('after');
        if (after) return after;
      }
    }
    if (typeof html !== 'string' || !html) return '';
    const matches = html.matchAll(/community-more-posts[^"'>\s]*\?([^"'>\s]+)/gi);
    for (const m of matches) {
      const params = new URLSearchParams(m[1].replace(/&amp;/g, '&'));
      const after = params.get('after');
      if (after) return after;
    }
    return '';
  }

  function parseShredditHtmlPosts(html) {
    const nextUrl = extractMorePostsUrl(html);
    const after = extractMorePostsCursor(html);
    if (typeof html !== 'string' || !html.includes('<shreddit-post')) {
      return { posts: [], after, nextUrl };
    }

    const posts = [];
    const seen = new Set();
    const blockRegex = /<shreddit-post\b([^>]*)>([\s\S]*?)<\/shreddit-post>/gi;
    let match;

    while ((match = blockRegex.exec(html)) !== null) {
      const attrs = match[1];
      const inner = match[2];
      if (/\bpromoted\b|\bis-ad\b/i.test(attrs)) continue;

      const permalink = extractXmlAttr(attrs, 'permalink');
      const pMatch = permalink.match(/\/comments\/([a-z0-9]+)/i);
      const attrId = extractXmlAttr(attrs, 'id') || extractXmlAttr(attrs, 'thing-id');
      // Only trust post IDs (t3_... or bare permalink ID), never author/subreddit IDs (t2_..., t5_...).
      const validAttrId = attrId && !/^t[012456]_/i.test(attrId) ? attrId : '';
      const rawId = (pMatch ? pMatch[1] : '') || validAttrId;
      const postId = rawId.replace(/^t3_/i, '').trim();
      if (!postId || seen.has(postId)) continue;
      seen.add(postId);

      const postType = extractXmlAttr(attrs, 'post-type').toLowerCase();
      const contentHref = extractXmlAttr(attrs, 'content-href');
      const title = extractXmlAttr(attrs, 'post-title');
      const subreddit = (extractXmlAttr(attrs, 'subreddit-prefixed-name') || extractXmlAttr(attrs, 'subreddit-name') || '')
        .replace(/^\/?r\//i, '')
        .trim();
      const author = extractXmlAttr(attrs, 'author').replace(/^\/?(?:u|user)\//i, '').trim();

      const hasGallery = /<gallery-carousel\b/i.test(inner) || postType === 'gallery' || /\/gallery\/[a-z0-9]+/i.test(contentHref);
      const videoUrls = [];
      const vMatchAll = inner.matchAll(/https?:\/\/v\.redd\.it\/[a-zA-Z0-9_-]+/g);
      for (const vm of vMatchAll) {
        if (!videoUrls.includes(vm[0])) videoUrls.push(vm[0]);
      }
      if (/v\.redd\.it\//i.test(contentHref) && !videoUrls.includes(contentHref)) {
        videoUrls.push(contentHref);
      }

      const mediaUrls = [];
      const imgRegex = /<img\b([^>]*)>/gi;
      let im;
      while ((im = imgRegex.exec(inner)) !== null) {
        const iAttrs = im[1];
        const iClass = extractXmlAttr(iAttrs, 'class');
        const iRole = extractXmlAttr(iAttrs, 'role');
        const iAriaHidden = extractXmlAttr(iAttrs, 'aria-hidden');
        if (iRole === 'presentation' || iAriaHidden === 'true' || /\bblur|background\b/i.test(iClass)) {
          continue;
        }
        const srcset = extractXmlAttr(iAttrs, 'srcset') || extractXmlAttr(iAttrs, 'data-lazy-srcset');
        const src = extractXmlAttr(iAttrs, 'data-lazy-src') || extractXmlAttr(iAttrs, 'src');
        const picked = srcset
          ? (srcset.split(/,\s+(?=https?:\/\/|\/)/).pop()?.trim().split(/\s+/)[0] || src)
          : src;
        if (!picked) continue;
        if (/[?&]blur=/i.test(picked)) continue;
        if (/redditstatic\.com|styles\.redditmedia\.com|emoji\.redditmedia\.com|avatar|snoovatar|award_images|communityicon|pixel/i.test(picked)) continue;
        if (!mediaUrls.includes(picked)) mediaUrls.push(picked);
      }

      const hasVideo = postType === 'video' || postType === 'gif' || /<shreddit-player/i.test(inner) || videoUrls.length > 0;
      const resolvedPostType = hasGallery ? 'gallery' : (hasVideo ? 'video' : (postType || (mediaUrls.length > 0 ? 'image' : '')));

      posts.push({
        postId,
        postType: resolvedPostType,
        contentHref,
        permalink,
        title,
        subreddit,
        author,
        isCrosspost: /\bcrosspost-origin\b/i.test(attrs) || postType === 'crosspost',
        mediaUrls,
        videoUrls,
        imageCount: Math.max(mediaUrls.length, hasVideo ? 1 : 0)
      });
    }

    return { posts, after, nextUrl };
  }

  const api = {
    VALID_SORTS,
    VALID_TIMES,
    normalizeSubredditToken,
    normalizeUsernameToken,
    parseSubredditInput,
    parseTargetInput,
    buildSubredditJsonUrl,
    buildTargetJsonUrl,
    getBasename,
    normalizeFilenameKey,
    normalizeUrlKey,
    extractPostIdAndIndexFromFilename,
    extractPostIdFromFilename,
    buildDedupeIndex,
    recordItemInIndex,
    isItemDuplicate,
    filterDuplicateItems,
    classifyPostMedia,
    matchesMediaFilters,
    extractMorePostsUrl,
    extractMorePostsCursor,
    parseShredditHtmlPosts
  };

  globalScope.ReddropDedupe = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
