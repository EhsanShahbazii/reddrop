'use strict';

const Media = globalThis.ReddropMedia;
const Dedupe = globalThis.ReddropDedupe;
const HandleStore = globalThis.ReddropHandleStore;

const DASHBOARD_PREFS_KEY = 'dashboardPrefs';
const TELEGRAM_PREFS_KEY = 'telegramBridge';
const DEFAULT_PREFS = {
  subredditInput: '',
  sort: 'hot',
  time: 'month',
  autoCycle: true,
  limit: 25,
  images: true,
  galleries: true,
  videos: true,
  gifs: true,
  skipDuplicates: true,
  includeLedger: false,
  crawlAuthors: false,
  sameSubOnly: false
};
const MAX_LIMIT = 100000;
const AUTO_FEED_PLAN = [
  { sort: 'hot', time: 'month', label: 'Hot' },
  { sort: 'new', time: 'month', label: 'New' },
  { sort: 'top', time: 'day', label: 'Top · Today' },
  { sort: 'top', time: 'week', label: 'Top · Week' },
  { sort: 'top', time: 'month', label: 'Top · Month' },
  { sort: 'top', time: 'year', label: 'Top · Year' },
  { sort: 'top', time: 'all', label: 'Top · All Time' },
  { sort: 'rising', time: 'month', label: 'Rising' }
];
const DEFAULT_TELEGRAM_PREFS = {
  ingestUrl: '',
  ingestToken: '',
  userId: ''
};
const USER_AUTO_FEED_PLAN = [
  { sort: 'new', time: 'month', label: 'New' },
  { sort: 'hot', time: 'month', label: 'Hot' },
  { sort: 'top', time: 'all', label: 'Top · All Time' },
  { sort: 'top', time: 'year', label: 'Top · Year' },
  { sort: 'top', time: 'month', label: 'Top · Month' },
  { sort: 'top', time: 'week', label: 'Top · Week' },
  { sort: 'top', time: 'day', label: 'Top · Today' }
];
const TELEGRAM_BATCH_SIZE = 25;
const TELEGRAM_COLLECT_BATCH_SIZE = 150;

const MAX_LOG_ITEMS = 250;
const REQUEST_GAP_MS = 650;
const POST_GAP_MS = 220;

const runtime = {
  running: false,
  paused: false,
  mode: 'folder',
  telegramQueue: [],
  enrichQueue: [],
  telegramConfig: null,
  remotePostedIds: new Set(),
  remoteAuthorIds: new Set(),
  rateLimitPenaltyMs: 0,
  cleanPagesSince429: 0,
  abortController: null,
  linkedHandle: null,
  folderEntries: [],
  folderScanOk: false,
  lastSubreddit: '',
  lastTarget: null,
  discoveredAuthors: [],
  seenAuthors: new Set(),
  harvestTabId: null,
  stats: { saved: 0, skipped: 0, filtered: 0, failed: 0 }
};

function $(id) {
  return document.getElementById(id);
}

function delay(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        resolve();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function waitWhilePaused(signal) {
  while (runtime.paused && !signal?.aborted) {
    await delay(150, signal);
  }
}

function updateStatsUI() {
  $('statSaved').textContent = String(runtime.stats.saved);
  $('statSkipped').textContent = String(runtime.stats.skipped);
  $('statFiltered').textContent = String(runtime.stats.filtered);
  $('statFailed').textContent = String(runtime.stats.failed);
}

function setProgress(current, target, statusMessage) {
  const safeTarget = Math.max(1, target);
  const pct = Math.min(100, Math.round((current / safeTarget) * 100));
  $('progressText').textContent = `${current} / ${target}`;
  $('progressFill').style.width = `${pct}%`;
  $('progressBar').setAttribute('aria-valuenow', String(pct));
  if (typeof statusMessage === 'string') {
    $('statusLine').textContent = statusMessage;
  }
}

function setRunBadge(state, label) {
  const badge = $('runBadge');
  badge.dataset.state = state;
  badge.textContent = label;
}

function appendLog({ kind, title, permalink, detail, mediaType }) {
  const list = $('logList');
  const empty = list.querySelector('.log-empty');
  if (empty) empty.remove();

  const row = document.createElement('div');
  row.className = 'log-item';

  const tag = document.createElement('span');
  tag.className = 'log-tag';
  tag.dataset.kind = kind;
  tag.textContent = kind;

  const copy = document.createElement('div');
  copy.className = 'log-copy';

  if (permalink) {
    const link = document.createElement('a');
    link.className = 'log-link';
    link.href = permalink.startsWith('http') ? permalink : `https://www.reddit.com${permalink}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = title || 'Untitled post';
    copy.appendChild(link);
  } else {
    const span = document.createElement('span');
    span.className = 'log-link';
    span.textContent = title || 'Untitled post';
    copy.appendChild(span);
  }

  const sub = document.createElement('span');
  sub.className = 'log-detail';
  sub.textContent = detail || '';
  copy.appendChild(sub);

  const typeEl = document.createElement('span');
  typeEl.className = 'log-type';
  typeEl.textContent = mediaType || '';

  row.appendChild(tag);
  row.appendChild(copy);
  row.appendChild(typeEl);

  list.prepend(row);
  while (list.children.length > MAX_LOG_ITEMS) {
    list.lastElementChild.remove();
  }
}

function updateFolderUI(note = '', needsAttention = false) {
  const card = $('dedupeCard');
  const statusLabel = $('folderStatusLabel');
  const statusDetail = $('folderStatusDetail');
  const rescanBtn = $('rescanFolderBtn');
  const unlinkBtn = $('unlinkFolderBtn');
  const linkBtn = $('linkFolderBtn');

  if (runtime.linkedHandle) {
    linkBtn.textContent = 'Change Folder';
    rescanBtn.hidden = false;
    unlinkBtn.hidden = false;
    if (runtime.folderScanOk) {
      if (card) card.classList.remove('needs-link');
      statusLabel.textContent = `Exact folder mode: ${runtime.linkedHandle.name}`;
      statusDetail.textContent = note || `${runtime.folderEntries.length} file${runtime.folderEntries.length === 1 ? '' : 's'} on disk — delete a file to re-download it.`;
    } else {
      if (card) card.classList.add('needs-link');
      statusLabel.textContent = `Folder access needed: ${runtime.linkedHandle.name}`;
      statusDetail.textContent = note || 'Click Rescan or Start to allow live disk scanning.';
    }
  } else {
    linkBtn.textContent = 'Link Folder';
    rescanBtn.hidden = true;
    unlinkBtn.hidden = true;
    if (card) card.classList.toggle('needs-link', needsAttention || true);
    statusLabel.textContent = 'Link folder for exact check';
    statusDetail.textContent = note || 'Select Downloads/Reddrop once so only files actually in the folder are skipped.';
  }
}

async function scanLinkedFolder(handle, requestPerm = false) {
  if (!handle) {
    runtime.folderEntries = [];
    runtime.folderScanOk = false;
    updateFolderUI();
    return { ok: false, perm: 'none', entries: [] };
  }

  try {
    let perm = 'granted';
    if (typeof handle.queryPermission === 'function') {
      perm = await handle.queryPermission({ mode: 'read' });
    }
    if (perm !== 'granted' && requestPerm && typeof handle.requestPermission === 'function') {
      perm = await handle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') {
      runtime.folderEntries = [];
      runtime.folderScanOk = false;
      updateFolderUI('Click Rescan to grant read access to this folder.', true);
      return { ok: false, perm, entries: [] };
    }

    updateFolderUI('Scanning folder contents…');
    const entries = await HandleStore.scanDirectoryRecursively(handle);
    runtime.folderEntries = entries;
    runtime.folderScanOk = true;
    updateFolderUI();
    return { ok: true, perm: 'granted', entries };
  } catch (err) {
    runtime.folderEntries = [];
    runtime.folderScanOk = false;
    updateFolderUI(`Could not scan folder: ${err?.message || 'permission denied'}`, true);
    return { ok: false, perm: 'error', entries: [] };
  }
}

async function loadExistingDownloads() {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return { items: [], ledgerIds: [] };
  }
  const [dlRes, stored] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'REDDROP_CHECK_DOWNLOADS' }).catch(() => ({ items: [] })),
    chrome.storage.local.get({ savedPostIds: [] })
  ]);
  return {
    items: Array.isArray(dlRes?.items) ? dlRes.items : [],
    ledgerIds: Array.isArray(stored?.savedPostIds) ? stored.savedPostIds : []
  };
}

async function savePrefs() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  const prefs = {
    subredditInput: $('subredditInput').value.trim(),
    sort: $('sortSelect').value,
    time: $('timeSelect').value,
    autoCycle: $('optAutoCycle').checked,
    limit: Math.min(MAX_LIMIT, Math.max(1, Number.parseInt($('limitInput').value, 10) || 25)),
    images: $('fltImages').checked,
    galleries: $('fltGalleries').checked,
    videos: $('fltVideos').checked,
    gifs: $('fltGifs').checked,
    skipDuplicates: $('optSkipDuplicates').checked,
    includeLedger: $('optIncludeLedger').checked,
    crawlAuthors: $('optCrawlAuthors').checked,
    sameSubOnly: $('optSameSubOnly').checked
  };
  await chrome.storage.local.set({
    [DASHBOARD_PREFS_KEY]: prefs,
    organizeBySubreddit: $('optOrganizeSub').checked
  });
}

function getTelegramBridgeConfig() {
  return {
    ingestUrl: $('tgIngestUrl').value.trim(),
    ingestToken: $('tgIngestToken').value.trim(),
    userId: Number.parseInt($('tgUserId').value.trim(), 10) || 0
  };
}

async function saveTelegramBridgePrefs() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  const cfg = getTelegramBridgeConfig();
  await chrome.storage.local.set({
    [TELEGRAM_PREFS_KEY]: {
      ingestUrl: cfg.ingestUrl,
      ingestToken: cfg.ingestToken,
      userId: cfg.userId > 0 ? String(cfg.userId) : ''
    }
  });
}

function setTelegramStatus(text, connected = false) {
  $('tgStatusText').textContent = text;
  const badge = $('tgBridgeBadge');
  badge.textContent = connected ? 'Connected' : 'Optional';
  badge.classList.toggle('connected', connected);
}

function buildOriginPattern(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.protocol === 'http:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    return null;
  }
  return `${parsed.protocol}//${parsed.hostname}/*`;
}

async function ensureOriginPermission(rawUrl) {
  const pattern = buildOriginPattern(rawUrl);
  if (!pattern) {
    throw new Error('Use an https:// URL (or http://127.0.0.1 / http://localhost for local testing).');
  }
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    return true;
  }
  const has = await chrome.permissions.contains({ origins: [pattern] });
  if (has) return true;
  return chrome.permissions.request({ origins: [pattern] });
}

async function postToIngest(cfg, body) {
  const res = await fetch(cfg.ingestUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Reddrop-Token': cfg.ingestToken
    },
    body: JSON.stringify(body)
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error || `Ingest endpoint returned HTTP ${res.status}`);
  }
  return json;
}

async function testTelegramConnection() {
  const cfg = getTelegramBridgeConfig();
  if (!cfg.ingestUrl || !cfg.ingestToken || cfg.userId <= 0) {
    setTelegramStatus('Enter Ingest URL, Token, and numeric Telegram User ID.', false);
    return;
  }
  try {
    const granted = await ensureOriginPermission(cfg.ingestUrl);
    if (!granted) {
      setTelegramStatus('Host permission denied by browser.', false);
      return;
    }
    await saveTelegramBridgePrefs();
    setTelegramStatus('Testing connection…', false);
    const res = await postToIngest(cfg, { action: 'ping', user_id: cfg.userId });
    const savedNote = typeof res.posted_count === 'number' ? ` (${res.posted_count} saved)` : '';
    setTelegramStatus(`Ready → ${res.channel_title || res.channel_id}${savedNote}`, true);
  } catch (err) {
    setTelegramStatus(err?.message || 'Connection failed', false);
  }
}

function serializePostForTelegram(resolved, mediaType) {
  const items = [];
  for (const item of resolved.images || []) {
    if (!item || item.kind === 'video') continue;
    const candidates = Array.isArray(item.candidates) ? item.candidates.filter((u) => typeof u === 'string' && u.length > 0) : [];
    if (candidates.length === 0) continue;
    items.push({
      candidates,
      isGif: Boolean(item.isAnimated) || item.extHint === 'gif',
      extHint: item.extHint || 'jpg'
    });
  }
  if (items.length === 0) return null;
  return {
    id: resolved.post.id,
    title: resolved.post.title || '',
    subreddit: resolved.post.subreddit || 'reddit',
    author: resolved.post.author || '',
    flair: resolved.post.flair || '',
    score: Number.isFinite(Number(resolved.post.score)) ? Math.max(0, Math.trunc(Number(resolved.post.score))) : 0,
    num_comments: Number.isFinite(Number(resolved.post.numComments)) ? Math.max(0, Math.trunc(Number(resolved.post.numComments))) : 0,
    created_utc: Number.isFinite(Number(resolved.post.createdUtc)) ? Math.max(0, Math.trunc(Number(resolved.post.createdUtc))) : 0,
    permalink: resolved.post.permalink || '',
    kind: mediaType === 'gallery' || items.length > 1 ? 'gallery' : (items[0].isGif ? 'gif' : 'image'),
    item_count: items.length,
    items
  };
}

function serializeMetaForEnrich(resolved, mediaType) {
  if (!resolved?.post?.id) return null;
  const itemCount = Array.isArray(resolved.images) ? Math.max(1, resolved.images.filter((i) => i && i.kind !== 'video').length) : 1;
  return {
    id: resolved.post.id,
    title: resolved.post.title || '',
    subreddit: resolved.post.subreddit || 'reddit',
    author: resolved.post.author || '',
    flair: resolved.post.flair || '',
    score: Number.isFinite(Number(resolved.post.score)) ? Math.max(0, Math.trunc(Number(resolved.post.score))) : 0,
    num_comments: Number.isFinite(Number(resolved.post.numComments)) ? Math.max(0, Math.trunc(Number(resolved.post.numComments))) : 0,
    created_utc: Number.isFinite(Number(resolved.post.createdUtc)) ? Math.max(0, Math.trunc(Number(resolved.post.createdUtc))) : 0,
    permalink: resolved.post.permalink || '',
    kind: mediaType || 'image',
    item_count: itemCount
  };
}

async function flushEnrichQueue(subreddit, force = false) {
  if (!runtime.telegramConfig || runtime.enrichQueue.length === 0) return;
  if (!force && runtime.enrichQueue.length < TELEGRAM_COLLECT_BATCH_SIZE) return;

  const batch = runtime.enrichQueue.splice(0, runtime.enrichQueue.length);
  try {
    await postToIngest(runtime.telegramConfig, {
      action: 'enrich_meta',
      user_id: runtime.telegramConfig.userId,
      subreddit,
      posts: batch
    });
  } catch {
    // Non-fatal: metadata enrichment retries on future crawls.
  }
}

async function flushTelegramQueue(subreddit, force = false) {
  if (!runtime.telegramConfig || runtime.telegramQueue.length === 0) return;
  const isCollectOnly = runtime.mode === 'collect';
  const batchLimit = isCollectOnly ? TELEGRAM_COLLECT_BATCH_SIZE : TELEGRAM_BATCH_SIZE;
  if (!force && runtime.telegramQueue.length < batchLimit) return;

  const batch = runtime.telegramQueue.splice(0, runtime.telegramQueue.length);
  const res = await postToIngest(runtime.telegramConfig, {
    action: isCollectOnly ? 'collect' : undefined,
    collect_only: isCollectOnly,
    user_id: runtime.telegramConfig.userId,
    subreddit,
    posts: batch
  });
  appendLog({
    kind: 'saved',
    title: isCollectOnly ? `Catalog batch #${res.job_id || 'ok'}` : `Telegram job #${res.job_id}`,
    permalink: `/r/${subreddit}/`,
    detail: isCollectOnly
      ? `Saved ${res.queued_posts} new URL${res.queued_posts === 1 ? '' : 's'} to DB (${res.skipped_dupes || 0} dup skipped, no upload)`
      : `Queued ${res.queued_posts} post${res.queued_posts === 1 ? '' : 's'} → ${res.channel_title || res.channel_id}`,
    mediaType: isCollectOnly ? 'DB' : 'TG'
  });
}

async function fetchListingPage(url, htmlPath, preferHtml, signal) {
  const maxAttempts = 4;
  let attempt = 0;
  while (attempt < maxAttempts) {
    attempt += 1;

    if (runtime.rateLimitPenaltyMs > 0) {
      await delay(runtime.rateLimitPenaltyMs, signal);
    }

    let resPayload = null;
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      resPayload = await chrome.runtime.sendMessage({
        type: 'REDDROP_FETCH_LISTING',
        url,
        htmlPath,
        preferHtml
      });
    } else {
      const res = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal
      });
      resPayload = {
        ok: res.ok,
        status: res.status,
        format: 'json',
        retryAfter: res.headers.get('retry-after') || '',
        ratelimitRemaining: res.headers.get('x-ratelimit-remaining') || '',
        ratelimitReset: res.headers.get('x-ratelimit-reset') || '',
        data: res.ok ? await res.json() : null
      };
    }

    if (resPayload?.status === 429 && attempt < maxAttempts) {
      runtime.cleanPagesSince429 = 0;
      runtime.rateLimitPenaltyMs = Math.min(4000, runtime.rateLimitPenaltyMs + 800);

      const headerWait = Number.parseFloat(resPayload.retryAfter || resPayload.ratelimitReset || '');
      const expWait = Math.min(45, 6 * (2 ** (attempt - 1)));
      const baseWait = Number.isFinite(headerWait) && headerWait > 0 ? Math.max(headerWait, expWait * 0.5) : expWait;
      const jitter = Math.round(Math.random() * 1500) / 1000;
      const waitSec = Math.min(60, Math.max(3, Math.ceil(baseWait + jitter)));

      for (let s = waitSec; s > 0 && !signal.aborted; s -= 1) {
        $('statusLine').textContent = `Rate limited by Reddit (attempt ${attempt}/${maxAttempts - 1}) — retrying in ${s}s…`;
        await delay(1000, signal);
      }
      continue;
    }

    if (!resPayload?.ok) {
      const err = new Error(`Reddit returned HTTP ${resPayload?.status || 'error'}`);
      err.status = resPayload?.status || 0;
      err.hasRedditTab = Boolean(resPayload?.hasRedditTab);
      throw err;
    }

    // Proactive pacing using Reddit's x-ratelimit-* headers when quota is nearly exhausted.
    const remaining = Number.parseFloat(resPayload.ratelimitRemaining || '');
    const resetSec = Number.parseFloat(resPayload.ratelimitReset || '');
    if (Number.isFinite(remaining) && remaining <= 2 && Number.isFinite(resetSec) && resetSec > 0) {
      const pauseSec = Math.min(15, Math.max(2, Math.ceil(resetSec)));
      for (let s = pauseSec; s > 0 && !signal.aborted; s -= 1) {
        $('statusLine').textContent = `Reddit quota low — cooling down ${s}s…`;
        await delay(1000, signal);
      }
    } else if (runtime.rateLimitPenaltyMs > 0) {
      runtime.cleanPagesSince429 += 1;
      if (runtime.cleanPagesSince429 >= 3) {
        runtime.cleanPagesSince429 = 0;
        runtime.rateLimitPenaltyMs = Math.max(0, runtime.rateLimitPenaltyMs - 400);
      }
    }

    return resPayload;
  }
  throw new Error('Reddit request failed after retry');
}

function buildHtmlListingPath({ kind = 'subreddit', name = '', subreddit = '', sort, time, after }) {
  const targetName = name || subreddit;
  if (kind === 'user') {
    const userSort = (sort === 'new' || sort === 'top' || sort === 'hot') ? sort : 'hot';
    const params = new URLSearchParams({ sort: userSort });
    if (userSort === 'top') params.set('t', time || 'month');
    if (after) params.set('after', after);
    return `/user/${targetName}/submitted/?${params.toString()}`;
  }
  if (after) {
    const params = new URLSearchParams({
      after,
      name: targetName,
      feedLength: '25'
    });
    if (sort === 'top') params.set('t', time || 'month');
    return `/svc/shreddit/community-more-posts/${sort}/?${params.toString()}`;
  }
  return sort === 'top'
    ? `/r/${targetName}/top/?t=${encodeURIComponent(time || 'month')}`
    : `/r/${targetName}/${sort}/`;
}

function recordDiscoveredAuthor(resolved, collectAuthors) {
  if (!collectAuthors) return;
  const author = resolved?.post?.author;
  if (typeof author !== 'string' || !author) return;
  const key = author.toLowerCase();
  if (runtime.seenAuthors.has(key)) return;
  runtime.seenAuthors.add(key);
  runtime.discoveredAuthors.push(author);
}

async function processCandidatePost({
  rawPost,
  resolved,
  targetCount,
  filters,
  skipDuplicates,
  dedupeIndex,
  seenRunPostIds,
  collectAuthors = false,
  sameSubFilter = '',
  signal
}) {
  if (!resolved || !resolved.post?.id) return false;
  recordDiscoveredAuthor(resolved, collectAuthors);
  if (resolved.images.length === 0) return false;
  const postId = resolved.post.id;
  if (seenRunPostIds.has(postId)) return false;
  seenRunPostIds.add(postId);

  if (sameSubFilter && (resolved.post.subreddit || '').toLowerCase() !== sameSubFilter) {
    runtime.stats.filtered += 1;
    updateStatsUI();
    return false;
  }

  const mediaType = Dedupe.classifyPostMedia(rawPost || { is_gallery: resolved.images.length > 1 }, resolved.images);
  if (!Dedupe.matchesMediaFilters(rawPost || { is_gallery: resolved.images.length > 1 }, resolved.images, filters)) {
    runtime.stats.filtered += 1;
    updateStatsUI();
    return false;
  }

  if (runtime.mode === 'telegram' || runtime.mode === 'collect') {
    const normId = postId.toLowerCase();
    if (runtime.remotePostedIds.has(normId)) {
      // Enrich older catalog posts missing author/metadata without re-queuing duplicates.
      if (runtime.mode === 'collect' && resolved.post.author && !runtime.remoteAuthorIds.has(normId)) {
        const meta = serializeMetaForEnrich(resolved, mediaType);
        if (meta) {
          runtime.remoteAuthorIds.add(normId);
          runtime.enrichQueue.push(meta);
          await flushEnrichQueue(runtime.lastTarget?.telegramLabel || resolved.post.subreddit || runtime.lastSubreddit || 'reddit', false);
        }
      }
      runtime.stats.skipped += 1;
      updateStatsUI();
      return false;
    }
    const serialized = serializePostForTelegram(resolved, mediaType);
    if (!serialized) {
      runtime.stats.filtered += 1;
      updateStatsUI();
      return false;
    }
    runtime.remotePostedIds.add(normId);
    if (serialized.author) runtime.remoteAuthorIds.add(normId);
    runtime.telegramQueue.push(serialized);
    runtime.stats.saved += 1;
    updateStatsUI();
    setProgress(
      runtime.stats.saved,
      targetCount,
      runtime.mode === 'collect'
        ? `Collecting URLs to DB (${mediaType}): ${(resolved.post.title || postId).slice(0, 46)}`
        : `Collecting new posts for Telegram (${mediaType}): ${(resolved.post.title || postId).slice(0, 48)}`
    );
    await flushTelegramQueue(runtime.lastTarget?.telegramLabel || resolved.post.subreddit || runtime.lastSubreddit || 'reddit', false);
    return true;
  }

  const dedupeDecision = skipDuplicates
    ? Dedupe.filterDuplicateItems({ postId, items: resolved.images, index: dedupeIndex })
    : Dedupe.filterDuplicateItems({ postId, items: resolved.images, index: null });

  if (dedupeDecision.action === 'skip-all') {
    runtime.stats.skipped += 1;
    updateStatsUI();
    appendLog({
      kind: 'duplicate',
      title: resolved.post.title,
      permalink: resolved.post.permalink,
      detail: dedupeDecision.reason,
      mediaType
    });
    return false;
  }

  setProgress(
    runtime.stats.saved,
    targetCount,
    `Downloading (${mediaType}): ${(resolved.post.title || postId).slice(0, 56)}`
  );

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'REDDROP_SAVE_POST',
      post: resolved.post,
      images: dedupeDecision.itemsToDownload
    });

    if (response && response.ok) {
      runtime.stats.saved += 1;
      updateStatsUI();

      if (dedupeIndex) {
        for (const downloadedItem of dedupeDecision.itemsToDownload) {
          Dedupe.recordItemInIndex(
            dedupeIndex,
            postId,
            downloadedItem.originalIndex,
            downloadedItem.originalTotal,
            '',
            downloadedItem.candidates || []
          );
        }
      }

      appendLog({
        kind: dedupeDecision.action === 'skip-partial' ? 'partial' : 'saved',
        title: resolved.post.title,
        permalink: resolved.post.permalink,
        detail: dedupeDecision.action === 'skip-partial'
          ? `Saved ${response.saved} new file${response.saved === 1 ? '' : 's'} (${dedupeDecision.skippedCount} duplicate${dedupeDecision.skippedCount === 1 ? '' : 's'} skipped)`
          : (response.videoMutedFallback
            ? 'Saved video (audio track could not be merged)'
            : `Saved ${response.saved} file${response.saved === 1 ? '' : 's'}`),
        mediaType
      });
    } else {
      runtime.stats.failed += 1;
      updateStatsUI();
      appendLog({
        kind: 'error',
        title: resolved.post.title,
        permalink: resolved.post.permalink,
        detail: response?.error || 'Download failed',
        mediaType
      });
    }
  } catch (err) {
    runtime.stats.failed += 1;
    updateStatsUI();
    appendLog({
      kind: 'error',
      title: resolved.post.title,
      permalink: resolved.post.permalink,
      detail: err?.message || 'Unexpected error',
      mediaType
    });
  }

  await delay(POST_GAP_MS, signal);
  return true;
}

async function runLiveTabHarvest({
  kind = 'subreddit',
  name = '',
  subreddit = '',
  sort,
  time,
  feedLabel = '',
  forceNavigate = false,
  targetCount,
  filters,
  skipDuplicates,
  dedupeIndex,
  seenRunPostIds,
  collectAuthors = false,
  sameSubFilter = '',
  reuseSingleTab = false,
  signal
}) {
  const targetName = name || subreddit;
  const targetLabel = kind === 'user' ? `u/${targetName}` : `r/${targetName}`;
  setRunBadge('running', 'Live Tab');
  setProgress(
    runtime.stats.saved,
    targetCount,
    `Switching to live tab scroll mode on ${targetLabel}${feedLabel ? ` (${feedLabel})` : ''}…`
  );

  const prep = await chrome.runtime.sendMessage({
    type: 'REDDROP_PREPARE_HARVEST_TAB',
    kind,
    name: targetName,
    subreddit: kind === 'subreddit' ? targetName : '',
    sort,
    time,
    forceNavigate,
    reuseTabId: reuseSingleTab && typeof runtime.harvestTabId === 'number' ? runtime.harvestTabId : null
  });

  if (!prep?.ok || typeof prep.tabId !== 'number') {
    throw new Error(prep?.error || 'Could not open Reddit tab for live harvesting.');
  }
  runtime.harvestTabId = prep.tabId;

  let stagnantScrolls = 0;
  let lastSeenCount = 0;
  let firstPass = true;

  while (runtime.stats.saved < targetCount && stagnantScrolls < 4 && !signal.aborted) {
    await waitWhilePaused(signal);
    if (signal.aborted) break;

    const harvestRes = await chrome.runtime.sendMessage({
      type: 'REDDROP_HARVEST_TAB',
      tabId: prep.tabId,
      scroll: !firstPass
    });
    firstPass = false;

    if (!harvestRes?.ok) {
      throw new Error(harvestRes?.error || 'Lost connection to the Reddit tab.');
    }

    if (harvestRes.isNsfwGate || (harvestRes.looksBlocked && harvestRes.totalNodes === 0)) {
      setRunBadge('paused', 'Waiting…');
      setProgress(
        runtime.stats.saved,
        targetCount,
        'Confirm 18+ or sign in on the open Reddit tab — downloading will resume automatically.'
      );
      await delay(2200, signal);
      continue;
    }

    setRunBadge('running', 'Live Tab');

    const posts = Array.isArray(harvestRes.posts) ? harvestRes.posts : [];
    for (const entry of posts) {
      if (runtime.stats.saved >= targetCount || signal.aborted) break;
      await waitWhilePaused(signal);
      if (signal.aborted) break;

      await processCandidatePost({
        rawPost: { is_gallery: entry.domInfo?.postType === 'gallery' },
        resolved: { post: entry.post, images: entry.images },
        targetCount,
        filters,
        skipDuplicates,
        dedupeIndex,
        seenRunPostIds,
        collectAuthors,
        sameSubFilter,
        signal
      });
    }

    if (seenRunPostIds.size > lastSeenCount) {
      lastSeenCount = seenRunPostIds.size;
      stagnantScrolls = 0;
    } else {
      stagnantScrolls += 1;
    }

    if (runtime.stats.saved < targetCount && stagnantScrolls < 4 && !signal.aborted) {
      setProgress(
        runtime.stats.saved,
        targetCount,
        `Scrolling ${targetLabel} for more posts (${seenRunPostIds.size} scanned)…`
      );
    }
  }
}

function syncAutoCycleUI() {
  const auto = $('optAutoCycle').checked;
  $('sortSegmented').classList.toggle('is-auto', auto);
  $('autoCycleHint').hidden = !auto;
  $('timeField').hidden = auto || $('sortSelect').value !== 'top';
  $('sameSubRow').hidden = !$('optCrawlAuthors').checked;
}

function syncSortSegmented(sortVal) {
  const safeSort = ['hot', 'new', 'top', 'rising'].includes(sortVal) ? sortVal : 'hot';
  $('sortSelect').value = safeSort;
  for (const btn of document.querySelectorAll('.seg-btn[data-sort]')) {
    btn.setAttribute('aria-pressed', btn.dataset.sort === safeSort ? 'true' : 'false');
  }
  syncAutoCycleUI();
}

function setRunningControls(isRunning) {
  runtime.running = isRunning;
  $('startBtn').disabled = isRunning;
  $('sendTelegramBtn').disabled = isRunning;
  $('collectOnlyBtn').disabled = isRunning;
  $('pauseBtn').hidden = !isRunning;
  $('stopBtn').hidden = !isRunning;
  $('subredditInput').disabled = isRunning;
  $('optAutoCycle').disabled = isRunning;
  $('optCrawlAuthors').disabled = isRunning;
  $('optSameSubOnly').disabled = isRunning;
  $('sortSelect').disabled = isRunning;
  $('timeSelect').disabled = isRunning;
  $('limitInput').disabled = isRunning;
  if (!isRunning) {
    runtime.paused = false;
    $('pauseBtn').textContent = 'Pause';
  }
}

async function startBulkDownload(mode = 'folder') {
  if (runtime.running) return;

  const rawInput = $('subredditInput').value.trim();
  const parsed = Dedupe.parseTargetInput(rawInput);
  const hint = $('subredditHint');

  if (!parsed) {
    hint.textContent = 'Enter a valid Reddit subreddit (r/photography) or user profile (u/username).';
    hint.classList.add('error');
    $('subredditInput').focus();
    return;
  }

  const isUserTarget = parsed.kind === 'user';
  const targetLabel = parsed.label;
  const targetBasePath = isUserTarget ? `/user/${parsed.name}/submitted/` : `/r/${parsed.name}/`;
  const tgBatchLabel = isUserTarget ? `u_${parsed.name.replace(/[^a-zA-Z0-9_]/g, '_')}` : parsed.name;

  hint.classList.remove('error');
  $('accessBanner').hidden = true;
  runtime.lastSubreddit = tgBatchLabel;
  runtime.lastTarget = { ...parsed, basePath: targetBasePath, telegramLabel: tgBatchLabel };
  runtime.mode = (mode === 'telegram' || mode === 'collect') ? mode : 'folder';
  const isRemoteMode = runtime.mode === 'telegram' || runtime.mode === 'collect';
  runtime.telegramQueue = [];
  runtime.telegramConfig = null;
  if (parsed.sortFromUrl) syncSortSegmented(parsed.sortFromUrl);
  if (parsed.timeFromUrl) {
    $('timeSelect').value = parsed.timeFromUrl;
  }
  hint.textContent = `Target: ${targetLabel}`;

  const filters = {
    images: $('fltImages').checked,
    galleries: $('fltGalleries').checked,
    videos: isRemoteMode ? false : $('fltVideos').checked,
    gifs: $('fltGifs').checked
  };
  if (!filters.images && !filters.galleries && !filters.videos && !filters.gifs) {
    hint.textContent = isRemoteMode
      ? 'Select Images, Galleries, or GIFs to send to the bot database.'
      : 'Select at least one media type to download.';
    hint.classList.add('error');
    return;
  }

  const targetCount = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt($('limitInput').value, 10) || 25));
  $('limitInput').value = String(targetCount);
  const autoCycle = $('optAutoCycle').checked;
  const sort = $('sortSelect').value;
  const time = $('timeSelect').value;
  const skipDuplicates = runtime.mode === 'folder' && $('optSkipDuplicates').checked;
  const includeLedger = $('optIncludeLedger').checked;
  const crawlAuthors = !isUserTarget && $('optCrawlAuthors').checked;
  const sameSubFilter = crawlAuthors && $('optSameSubOnly').checked ? parsed.name.toLowerCase() : '';

  runtime.remotePostedIds = new Set();
  runtime.remoteAuthorIds = new Set();
  runtime.enrichQueue = [];
  runtime.rateLimitPenaltyMs = 0;
  runtime.cleanPagesSince429 = 0;
  runtime.discoveredAuthors = [];
  runtime.seenAuthors = new Set();
  runtime.harvestTabId = null;

  // Request permission FIRST (before any other await) so Chrome keeps the click gesture.
  let folderScan = { ok: false, perm: 'none', entries: [] };
  if (isRemoteMode) {
    const tgCfg = getTelegramBridgeConfig();
    if (!tgCfg.ingestUrl || !tgCfg.ingestToken || tgCfg.userId <= 0) {
      $('telegramBridgeCard').open = true;
      setTelegramStatus('Fill Ingest URL, Token, and User ID first.', false);
      return;
    }
    try {
      const granted = await ensureOriginPermission(tgCfg.ingestUrl);
      if (!granted) {
        $('telegramBridgeCard').open = true;
        setTelegramStatus('Host permission denied by browser.', false);
        return;
      }
      await saveTelegramBridgePrefs();
      const ping = await postToIngest(tgCfg, { action: 'ping', user_id: tgCfg.userId });
      let syncedCount = 0;
      try {
        const posted = await postToIngest(tgCfg, {
          action: 'get_posted_ids',
          include_catalog: true,
          include_author_ids: true,
          user_id: tgCfg.userId
        });
        if (Array.isArray(posted.post_ids)) {
          for (const pid of posted.post_ids) {
            if (typeof pid === 'string' && pid) runtime.remotePostedIds.add(pid.toLowerCase());
          }
          syncedCount = runtime.remotePostedIds.size;
        }
        if (Array.isArray(posted.author_known_ids)) {
          for (const pid of posted.author_known_ids) {
            if (typeof pid === 'string' && pid) runtime.remoteAuthorIds.add(pid.toLowerCase());
          }
        }
      } catch {
        // Older bot server without get_posted_ids still works with server-side dedupe.
      }
      setTelegramStatus(
        `Ready → ${ping.channel_title || ping.channel_id} (${syncedCount} known in DB)`,
        true
      );
      runtime.telegramConfig = tgCfg;
    } catch (err) {
      $('telegramBridgeCard').open = true;
      setTelegramStatus(err?.message || 'Telegram bridge connection failed', false);
      return;
    }
  } else if (skipDuplicates && runtime.linkedHandle) {
    folderScan = await scanLinkedFolder(runtime.linkedHandle, true);
  }

  await savePrefs();

  runtime.stats = { saved: 0, skipped: 0, filtered: 0, failed: 0 };
  updateStatsUI();
  runtime.abortController = new AbortController();
  const { signal } = runtime.abortController;

  setRunningControls(true);
  setRunBadge('running', 'Scanning…');
  setProgress(0, targetCount, 'Indexing existing files to prevent duplicates…');

  let dedupeIndex = null;
  if (skipDuplicates) {
    const storedLedger = includeLedger && typeof chrome !== 'undefined' && chrome.storage?.local
      ? await chrome.storage.local.get({ savedPostIds: [] })
      : { savedPostIds: [] };
    const ledgerIds = Array.isArray(storedLedger?.savedPostIds) ? storedLedger.savedPostIds : [];

    if (folderScan.ok) {
      // Exact folder mode: ONLY files currently on disk in the linked folder count as duplicates.
      // Deleting a file from the folder immediately allows re-downloading it (no stale browser history).
      dedupeIndex = Dedupe.buildDedupeIndex({
        folderEntries: folderScan.entries,
        downloadItems: [],
        ledgerIds,
        includeLedger
      });
      updateFolderUI(
        `${dedupeIndex.counts.folderFiles} file${dedupeIndex.counts.folderFiles === 1 ? '' : 's'} on disk (${dedupeIndex.counts.uniquePostIds} post ID${dedupeIndex.counts.uniquePostIds === 1 ? '' : 's'}) — exact folder check active.`
      );
    } else {
      const existing = await loadExistingDownloads();
      dedupeIndex = Dedupe.buildDedupeIndex({
        folderEntries: [],
        downloadItems: existing.items,
        ledgerIds,
        includeLedger
      });
      updateFolderUI(
        runtime.linkedHandle
          ? `Folder permission needed — fell back to ${dedupeIndex.counts.existingDownloads} Chrome downloads. Click Rescan for exact disk check.`
          : `Using Chrome Downloads (${dedupeIndex.counts.existingDownloads} files). Link Downloads/Reddrop for exact delete & re-download detection.`,
        true
      );
    }
  }

  setRunBadge('running', 'Running');

  const feedPlan = autoCycle
    ? (isUserTarget ? USER_AUTO_FEED_PLAN : AUTO_FEED_PLAN)
    : [{ sort, time, label: sort === 'top' ? `Top · ${time}` : sort.charAt(0).toUpperCase() + sort.slice(1) }];

  const seenRunPostIds = new Set();
  const maxPagesPerFeed = Math.max(25, Math.ceil(targetCount * 0.45));

  const crawlTargetFeeds = async ({
    target,
    feedList,
    collectAuthors = false,
    filterSubLower = '',
    reuseSingleTab = false,
    maxPages = 25,
    logPrefix = ''
  }) => {
    const isTargetUser = target.kind === 'user';
    const label = target.kind === 'user' ? `u/${target.name}` : `r/${target.name}`;

    for (let feedIdx = 0; feedIdx < feedList.length; feedIdx += 1) {
      if (runtime.stats.saved >= targetCount || signal.aborted) break;
      const feed = feedList[feedIdx];
      const forceNav = reuseSingleTab || (autoCycle && feedIdx > 0);
      const seenHtmlUrls = new Set();
      const seenCursors = new Set();
      let after = '';
      let nextHtmlPath = '';
      let preferHtml = false;
      let stalePages = 0;
      let page = 0;

      if (feedList.length > 1 || logPrefix) {
        appendLog({
          kind: 'partial',
          title: logPrefix ? `${logPrefix} — ${label} (${feed.label})` : `${label} — ${feed.label}`,
          permalink: isTargetUser
            ? `/user/${target.name}/submitted/?sort=${feed.sort}${feed.sort === 'top' ? `&t=${feed.time}` : ''}`
            : (feed.sort === 'top'
              ? `/r/${target.name}/top/?t=${feed.time}`
              : `/r/${target.name}/${feed.sort}/`),
          detail: `Feed ${feedIdx + 1}/${feedList.length} · ${runtime.stats.saved}/${targetCount} collected${collectAuthors ? ` · ${runtime.discoveredAuthors.length} authors` : ''}`,
          mediaType: isTargetUser ? 'USER' : 'FEED'
        });
      }

      while (runtime.stats.saved < targetCount && page < maxPages && !signal.aborted) {
        await waitWhilePaused(signal);
        if (signal.aborted) break;

        page += 1;
        const listingUrl = Dedupe.buildTargetJsonUrl({
          kind: target.kind,
          name: target.name,
          sort: feed.sort,
          time: feed.time,
          after,
          limit: 100
        });
        const htmlPath = nextHtmlPath || buildHtmlListingPath({
          kind: target.kind,
          name: target.name,
          sort: feed.sort,
          time: feed.time,
          after
        });

        setProgress(
          runtime.stats.saved,
          targetCount,
          `[${feed.label}] Fetching ${label} — page ${page}${collectAuthors ? ` (${runtime.discoveredAuthors.length} authors found)` : ''}…`
        );

        let pageRes;
        try {
          pageRes = await fetchListingPage(listingUrl, htmlPath, preferHtml, signal);
        } catch (fetchErr) {
          if (fetchErr?.status === 403 && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            await runLiveTabHarvest({
              kind: target.kind,
              name: target.name,
              sort: feed.sort,
              time: feed.time,
              feedLabel: feed.label,
              forceNavigate: forceNav,
              targetCount,
              filters,
              skipDuplicates,
              dedupeIndex,
              seenRunPostIds,
              collectAuthors,
              sameSubFilter: filterSubLower,
              reuseSingleTab,
              signal
            });
            break;
          }
          throw fetchErr;
        }

        const beforeSeen = seenRunPostIds.size;

        if (pageRes.format === 'html' && typeof pageRes.html === 'string') {
          preferHtml = true;
          const parsedHtml = Dedupe.parseShredditHtmlPosts(pageRes.html);
          if (parsedHtml.posts.length === 0) break;

          for (const info of parsedHtml.posts) {
            if (runtime.stats.saved >= targetCount || signal.aborted) break;
            await waitWhilePaused(signal);
            if (signal.aborted) break;
            const resolved = Media.resolveFromDomFallback(info);
            await processCandidatePost({
              rawPost: { is_gallery: info.postType === 'gallery' },
              resolved,
              targetCount,
              filters,
              skipDuplicates,
              dedupeIndex,
              seenRunPostIds,
              collectAuthors,
              sameSubFilter: filterSubLower,
              signal
            });
          }

          const newPostsThisPage = seenRunPostIds.size - beforeSeen;
          stalePages = newPostsThisPage === 0 ? stalePages + 1 : 0;

          const nextUrlCandidate = parsedHtml.nextUrl || '';
          const nextCursorCandidate = parsedHtml.after || '';
          const repeatedUrl = nextUrlCandidate && seenHtmlUrls.has(nextUrlCandidate);
          const repeatedCursor = !nextUrlCandidate && nextCursorCandidate && seenCursors.has(nextCursorCandidate);

          if (stalePages >= 2 || repeatedUrl || repeatedCursor || (!nextUrlCandidate && !nextCursorCandidate)) {
            if (runtime.stats.saved < targetCount && !signal.aborted && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
              await runLiveTabHarvest({
                kind: target.kind,
                name: target.name,
                sort: feed.sort,
                time: feed.time,
                feedLabel: feed.label,
                forceNavigate: forceNav,
                targetCount,
                filters,
                skipDuplicates,
                dedupeIndex,
                seenRunPostIds,
                collectAuthors,
                sameSubFilter: filterSubLower,
                reuseSingleTab,
                signal
              });
            }
            break;
          }

          if (nextUrlCandidate) {
            seenHtmlUrls.add(nextUrlCandidate);
            nextHtmlPath = nextUrlCandidate;
          }
          if (nextCursorCandidate) {
            seenCursors.add(nextCursorCandidate);
            after = nextCursorCandidate;
          }
        } else {
          const children = pageRes.data?.data?.children;
          if (!Array.isArray(children) || children.length === 0) break;
          const nextAfter = pageRes.data?.data?.after || '';

          for (const child of children) {
            if (runtime.stats.saved >= targetCount || signal.aborted) break;
            await waitWhilePaused(signal);
            if (signal.aborted) break;

            const rawPost = child?.data;
            if (!rawPost || (rawPost.stickied && page === 1 && !rawPost.url)) continue;
            const resolved = Media.resolvePostFromJson(rawPost);
            await processCandidatePost({
              rawPost,
              resolved,
              targetCount,
              filters,
              skipDuplicates,
              dedupeIndex,
              seenRunPostIds,
              collectAuthors,
              sameSubFilter: filterSubLower,
              signal
            });
          }

          const newPostsThisPage = seenRunPostIds.size - beforeSeen;
          stalePages = newPostsThisPage === 0 ? stalePages + 1 : 0;

          if (!nextAfter || seenCursors.has(nextAfter) || stalePages >= 3) break;
          seenCursors.add(nextAfter);
          after = nextAfter;
        }

        await delay(REQUEST_GAP_MS, signal);
      }
    }
  };

  try {
    // Phase 1: Crawl primary subreddit or user profile.
    await crawlTargetFeeds({
      target: parsed,
      feedList: feedPlan,
      collectAuthors: crawlAuthors,
      filterSubLower: '',
      reuseSingleTab: false,
      maxPages: maxPagesPerFeed
    });

    // Phase 2: Recursive deep crawl over every unique author discovered in Phase 1.
    if (crawlAuthors && runtime.discoveredAuthors.length > 0 && runtime.stats.saved < targetCount && !signal.aborted) {
      const authorFeedList = autoCycle
        ? [
          { sort: 'new', time: 'month', label: 'New' },
          { sort: 'top', time: 'all', label: 'Top · All Time' }
        ]
        : [{ sort, time, label: sort === 'top' ? `Top · ${time}` : sort.charAt(0).toUpperCase() + sort.slice(1) }];

      appendLog({
        kind: 'partial',
        title: `Deep crawling ${runtime.discoveredAuthors.length} discovered authors`,
        permalink: targetBasePath,
        detail: sameSubFilter ? `Filtering to posts inside ${targetLabel}` : 'Collecting all media posts from each author',
        mediaType: 'CRAWL'
      });

      for (let ai = 0; ai < runtime.discoveredAuthors.length; ai += 1) {
        if (runtime.stats.saved >= targetCount || signal.aborted) break;
        const author = runtime.discoveredAuthors[ai];
        try {
          await crawlTargetFeeds({
            target: { kind: 'user', name: author },
            feedList: authorFeedList,
            collectAuthors: false,
            filterSubLower: sameSubFilter,
            reuseSingleTab: true,
            maxPages: 12,
            logPrefix: `Author ${ai + 1}/${runtime.discoveredAuthors.length}`
          });
        } catch (authorErr) {
          appendLog({
            kind: 'error',
            title: `u/${author}`,
            permalink: `/user/${author}/submitted/`,
            detail: authorErr?.message || 'Skipped author (unavailable or blocked)',
            mediaType: 'USER'
          });
        }
      }
    }

    if (isRemoteMode && runtime.telegramQueue.length > 0) {
      await flushTelegramQueue(tgBatchLabel, true);
    }
    if (runtime.mode === 'collect' && runtime.enrichQueue.length > 0) {
      await flushEnrichQueue(tgBatchLabel, true);
    }

    const doneVerb = runtime.mode === 'collect'
      ? 'cataloged in DB (no upload)'
      : (runtime.mode === 'telegram' ? 'queued to Telegram' : 'saved');
    if (signal.aborted) {
      setRunBadge('paused', 'Stopped');
      setProgress(runtime.stats.saved, targetCount, `Stopped — ${runtime.stats.saved} ${doneVerb}, ${runtime.stats.skipped} duplicates skipped.`);
    } else if (runtime.stats.saved < targetCount) {
      setRunBadge('done', 'Finished');
      setProgress(
        runtime.stats.saved,
        targetCount,
        `Finished — ${runtime.stats.saved} ${doneVerb}, ${runtime.stats.skipped} duplicates skipped.`
      );
    } else {
      setRunBadge('done', 'Complete');
      setProgress(
        runtime.stats.saved,
        targetCount,
        `Done! ${runtime.stats.saved} ${doneVerb} (${runtime.stats.skipped} duplicate${runtime.stats.skipped === 1 ? '' : 's'} skipped).`
      );
    }
  } catch (err) {
    setRunBadge('error', 'Error');
    if (err?.status === 403) {
      const banner = $('accessBanner');
      const bannerText = $('accessBannerText');
      banner.hidden = false;
      bannerText.textContent = err.hasRedditTab
        ? 'Your open Reddit tab returned 403. Make sure you are signed in (or confirmed 18+ for NSFW subreddits) and refresh the Reddit tab, then try again.'
        : 'Reddit blocks direct JSON requests without a browser tab session. Click Open Reddit Tab, wait for the page to load (confirm 18+ if asked), then click Start Bulk Download again.';
      $('openRedditTabBtn').textContent = `Open ${targetLabel}`;
    }
    setProgress(runtime.stats.saved, targetCount, err?.message || `Failed to fetch ${targetLabel}.`);
    appendLog({
      kind: 'error',
      title: targetLabel,
      permalink: targetBasePath,
      detail: err?.status === 403
        ? `HTTP 403 — open ${targetLabel} in a Reddit tab & retry`
        : (err?.message || 'Network or access error'),
      mediaType: 'LIST'
    });
  } finally {
    runtime.abortController = null;
    setRunningControls(false);
  }
}

async function init() {
  // Restore preferences
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const stored = await chrome.storage.local.get({
      [DASHBOARD_PREFS_KEY]: DEFAULT_PREFS,
      [TELEGRAM_PREFS_KEY]: DEFAULT_TELEGRAM_PREFS,
      organizeBySubreddit: false
    });
    const prefs = { ...DEFAULT_PREFS, ...(stored[DASHBOARD_PREFS_KEY] || {}) };
    const tgPrefs = { ...DEFAULT_TELEGRAM_PREFS, ...(stored[TELEGRAM_PREFS_KEY] || {}) };
    $('tgIngestUrl').value = tgPrefs.ingestUrl || '';
    $('tgIngestToken').value = tgPrefs.ingestToken || '';
    $('tgUserId').value = tgPrefs.userId || '';
    $('subredditInput').value = prefs.subredditInput || '';
    $('sortSelect').value = prefs.sort || 'hot';
    $('timeSelect').value = prefs.time || 'month';
    $('optAutoCycle').checked = prefs.autoCycle !== false;
    $('limitInput').value = String(prefs.limit || 25);
    $('fltImages').checked = prefs.images !== false;
    $('fltGalleries').checked = prefs.galleries !== false;
    $('fltVideos').checked = prefs.videos !== false;
    $('fltGifs').checked = prefs.gifs !== false;
    $('optSkipDuplicates').checked = prefs.skipDuplicates !== false;
    $('optIncludeLedger').checked = Boolean(prefs.includeLedger);
    $('optCrawlAuthors').checked = Boolean(prefs.crawlAuthors);
    $('optSameSubOnly').checked = Boolean(prefs.sameSubOnly);
    $('optOrganizeSub').checked = Boolean(stored.organizeBySubreddit);
  }

  syncSortSegmented($('sortSelect').value);
  $('progressText').textContent = `0 / ${$('limitInput').value}`;

  // Restore saved folder handle if available
  try {
    const savedHandle = await HandleStore.loadDirectoryHandle();
    if (savedHandle) {
      runtime.linkedHandle = savedHandle;
      await scanLinkedFolder(savedHandle, false);
    } else {
      updateFolderUI('', true);
    }
  } catch {
    updateFolderUI('', true);
  }

  // Event bindings
  for (const seg of document.querySelectorAll('.seg-btn[data-sort]')) {
    seg.addEventListener('click', () => {
      if (runtime.running) return;
      syncSortSegmented(seg.dataset.sort);
      savePrefs();
    });
  }

  $('sortSelect').addEventListener('change', () => {
    syncSortSegmented($('sortSelect').value);
    savePrefs();
  });

  $('optAutoCycle').addEventListener('change', () => {
    syncAutoCycleUI();
    savePrefs();
  });

  $('optCrawlAuthors').addEventListener('change', () => {
    syncAutoCycleUI();
    savePrefs();
  });

  $('openRedditTabBtn').addEventListener('click', async () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const target = runtime.lastTarget || Dedupe.parseTargetInput($('subredditInput').value);
      try {
        await chrome.runtime.sendMessage({
          type: 'REDDROP_OPEN_REDDIT_TAB',
          kind: target?.kind || 'subreddit',
          name: target?.name || '',
          subreddit: target?.kind === 'user' ? '' : (target?.name || '')
        });
      } catch {
        // Ignore.
      }
    }
  });

  $('limitInput').addEventListener('input', () => {
    if (!runtime.running) {
      const val = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt($('limitInput').value, 10) || 25));
      $('progressText').textContent = `0 / ${val}`;
    }
  });

  for (const btn of document.querySelectorAll('.pill-btn[data-limit]')) {
    btn.addEventListener('click', () => {
      if (runtime.running) return;
      $('limitInput').value = btn.dataset.limit;
      $('progressText').textContent = `0 / ${btn.dataset.limit}`;
      savePrefs();
    });
  }

  for (const id of ['subredditInput', 'timeSelect', 'limitInput', 'fltImages', 'fltGalleries', 'fltVideos', 'fltGifs', 'optSkipDuplicates', 'optIncludeLedger', 'optCrawlAuthors', 'optSameSubOnly', 'optOrganizeSub']) {
    $(id).addEventListener('change', () => savePrefs());
  }

  $('subredditInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !runtime.running) {
      e.preventDefault();
      startBulkDownload();
    }
  });

  $('linkFolderBtn').addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker !== 'function') {
      updateFolderUI('Folder picker is not supported in this browser; Chrome Downloads check remains active.');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'read' });
      runtime.linkedHandle = handle;
      await HandleStore.saveDirectoryHandle(handle);
      await scanLinkedFolder(handle, true);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        updateFolderUI(`Could not link folder: ${err?.message || 'error'}`);
      }
    }
  });

  $('rescanFolderBtn').addEventListener('click', async () => {
    if (runtime.linkedHandle) {
      await scanLinkedFolder(runtime.linkedHandle, true);
    }
  });

  $('unlinkFolderBtn').addEventListener('click', async () => {
    runtime.linkedHandle = null;
    runtime.folderEntries = [];
    runtime.folderScanOk = false;
    try {
      await HandleStore.clearDirectoryHandle();
    } catch {
      // Ignore cleanup errors.
    }
    updateFolderUI();
  });

  $('startBtn').addEventListener('click', () => startBulkDownload('folder'));
  $('sendTelegramBtn').addEventListener('click', () => startBulkDownload('telegram'));
  $('collectOnlyBtn').addEventListener('click', () => startBulkDownload('collect'));
  $('tgTestBtn').addEventListener('click', () => testTelegramConnection());
  for (const tgId of ['tgIngestUrl', 'tgIngestToken', 'tgUserId']) {
    $(tgId).addEventListener('change', () => saveTelegramBridgePrefs());
  }

  $('pauseBtn').addEventListener('click', () => {
    if (!runtime.running) return;
    runtime.paused = !runtime.paused;
    $('pauseBtn').textContent = runtime.paused ? 'Resume' : 'Pause';
    setRunBadge(runtime.paused ? 'paused' : 'running', runtime.paused ? 'Paused' : 'Running');
  });

  $('stopBtn').addEventListener('click', () => {
    if (runtime.abortController) {
      runtime.abortController.abort();
    }
  });

  $('clearLogBtn').addEventListener('click', () => {
    $('logList').innerHTML = '<div class="log-empty">Log cleared.</div>';
  });

  $('openFolderTopBtn').addEventListener('click', async () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      try {
        await chrome.runtime.sendMessage({ type: 'REDDROP_OPEN_FOLDER' });
      } catch {
        // Ignore.
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  init();
});
