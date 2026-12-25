'use strict';

importScripts('/src/lib/media-resolver.js');

const Media = globalThis.ReddropMedia;

const DEFAULT_SETTINGS = {
  organizeBySubreddit: false,
  showButtonLabel: true,
  saveFullGallery: true
};

const MAX_SAVED_IDS = 5000;
const DOWNLOAD_GAP_MS = 140;
const PROBE_TIMEOUT_MS = 8000;
const OFFSCREEN_PATH = 'src/offscreen/offscreen.html';
const DOWNLOAD_WAIT_TIMEOUT_MS = 120000;
const IMAGE_DOWNLOAD_TIMEOUT_MS = 20000;

const VERIFIABLE_HOSTS = new Set([
  'i.redd.it',
  'preview.redd.it',
  'external-preview.redd.it',
  'i.imgur.com',
  'v.redd.it'
]);

let offscreenCreatingPromise = null;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function canProbeHost(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return VERIFIABLE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, credentials: 'omit' });
  } finally {
    clearTimeout(timer);
  }
}

async function probeImageUrl(url) {
  if (!canProbeHost(url)) {
    return { ok: true, contentType: '', unverified: true };
  }

  try {
    const headRes = await fetchWithTimeout(url, { method: 'HEAD' });
    if (headRes.ok) {
      const ct = headRes.headers.get('content-type') || '';
      if (!ct || ct.toLowerCase().startsWith('image/')) {
        return { ok: true, contentType: ct };
      }
      return { ok: false, status: headRes.status, reason: `non-image:${ct}` };
    }

    if (headRes.status === 405 || headRes.status === 403) {
      const rangeRes = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' }
      });
      if (rangeRes.ok || rangeRes.status === 206) {
        const ct = rangeRes.headers.get('content-type') || '';
        if (!ct || ct.toLowerCase().startsWith('image/')) {
          return { ok: true, contentType: ct };
        }
        return { ok: false, status: rangeRes.status, reason: `non-image:${ct}` };
      }
      return { ok: false, status: rangeRes.status, reason: `http:${rangeRes.status}` };
    }

    return { ok: false, status: headRes.status, reason: `http:${headRes.status}` };
  } catch (err) {
    return { ok: false, reason: err?.message || 'network-error' };
  }
}

async function pickBestReachableCandidate(candidates, extHint) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  for (const candidate of candidates) {
    const probe = await probeImageUrl(candidate);
    if (probe.ok) {
      const mimeExt = Media.extensionFromMime(probe.contentType);
      const urlExt = Media.extensionFromUrl(candidate);
      return {
        url: candidate,
        ext: mimeExt || urlExt || extHint || 'jpg'
      };
    }
  }

  const lastCandidate = candidates[candidates.length - 1];
  return {
    url: lastCandidate,
    ext: Media.extensionFromUrl(lastCandidate) || extHint || 'jpg'
  };
}

async function downloadFile(url, filename) {
  const downloadId = await chrome.downloads.download({
    url,
    filename,
    conflictAction: 'uniquify',
    saveAs: false
  });
  if (typeof downloadId !== 'number') {
    throw new Error('No download ID returned');
  }
  return downloadId;
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen) {
    throw new Error('Offscreen API unavailable');
  }

  if (typeof chrome.runtime.getContexts === 'function') {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)]
    });
    if (existing.length > 0) return;
  }

  if (offscreenCreatingPromise) {
    await offscreenCreatingPromise;
    return;
  }

  offscreenCreatingPromise = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.BLOBS],
    justification: 'Combine Reddit DASH video and audio MP4 tracks locally into one playable file with sound.'
  });

  try {
    await offscreenCreatingPromise;
  } finally {
    offscreenCreatingPromise = null;
  }
}

function waitForDownloadComplete(downloadId, timeoutMs = DOWNLOAD_WAIT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (chrome.downloads?.onChanged) {
        chrome.downloads.onChanged.removeListener(onChanged);
      }
      resolve();
    };
    const onChanged = (delta) => {
      if (delta.id !== downloadId) return;
      const nextState = delta.state?.current;
      if (nextState === 'complete' || nextState === 'interrupted') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    if (chrome.downloads?.onChanged) {
      chrome.downloads.onChanged.addListener(onChanged);
    } else {
      finish();
    }
  });
}

async function queryActiveDownloads() {
  const firstPass = await chrome.downloads.search({ limit: 0 });
  const list = Array.isArray(firstPass) ? firstPass : [];
  if (list.length === 0 || !chrome.downloads?.onChanged) {
    return list
      .filter((d) => d && (
        (d.state === 'in_progress' && Boolean(d.filename)) ||
        (d.state === 'complete' && d.exists !== false && d.fileSize !== 0)
      ))
      .map((d) => ({
        filename: d.filename || '',
        url: d.url || '',
        finalUrl: d.finalUrl || '',
        state: d.state || 'complete',
        exists: d.exists !== false,
        fileSize: typeof d.fileSize === 'number' ? d.fileSize : undefined
      }));
  }

  // Trigger Chrome's asynchronous disk existence check and capture any exists deltas.
  const existsDeltas = new Map();
  const onChanged = (delta) => {
    if (delta && typeof delta.id === 'number' && delta.exists) {
      existsDeltas.set(delta.id, delta.exists.current);
    }
  };
  chrome.downloads.onChanged.addListener(onChanged);
  try {
    await delay(250);
  } finally {
    chrome.downloads.onChanged.removeListener(onChanged);
  }

  const secondPass = await chrome.downloads.search({ limit: 0 });
  const finalList = Array.isArray(secondPass) ? secondPass : list;

  return finalList
    .filter((d) => {
      if (!d) return false;
      if (d.state === 'in_progress') return Boolean(d.filename);
      if (d.state !== 'complete') return false;
      const latestExists = existsDeltas.has(d.id) ? existsDeltas.get(d.id) : d.exists;
      if (latestExists === false) return false;
      if (d.fileSize === 0) return false;
      return true;
    })
    .map((d) => ({
      filename: d.filename || '',
      url: d.url || '',
      finalUrl: d.finalUrl || '',
      state: d.state || 'complete',
      exists: existsDeltas.has(d.id) ? existsDeltas.get(d.id) !== false : d.exists !== false,
      fileSize: typeof d.fileSize === 'number' ? d.fileSize : undefined
    }));
}

async function resolveDashStreams(item) {
  let videoCandidates = Array.isArray(item?.candidates) ? item.candidates.slice() : [];
  let audioCandidates = Array.isArray(item?.audioCandidates) ? item.audioCandidates.slice() : [];

  if (item?.dashUrl && canProbeHost(item.dashUrl)) {
    try {
      const res = await fetchWithTimeout(item.dashUrl, { method: 'GET' });
      if (res.ok) {
        const xmlText = await res.text();
        const parsed = Media.parseDashManifest(xmlText, item.dashUrl);
        if (parsed.videoUrls.length > 0) {
          videoCandidates = [...parsed.videoUrls, ...videoCandidates.filter((u) => !parsed.videoUrls.includes(u))];
        }
        if (parsed.audioUrls.length > 0) {
          audioCandidates = [...parsed.audioUrls, ...audioCandidates.filter((u) => !parsed.audioUrls.includes(u))];
        }
      }
    } catch {
      // Fall back to known DASH/CMAF sidecar URLs.
    }
  }

  return { videoCandidates, audioCandidates };
}

async function downloadVideoItem(item, post, index, total, settings) {
  const { videoCandidates, audioCandidates } = await resolveDashStreams(item);
  if (videoCandidates.length === 0) {
    throw new Error('No video stream URL found');
  }

  const ext = Media.normalizeExt(item.extHint) || 'mp4';
  const filename = Media.buildDownloadPath({
    subreddit: post.subreddit || 'reddit',
    title: post.title || '',
    postId: post.id || '',
    index,
    total,
    ext,
    organizeBySubreddit: settings.organizeBySubreddit
  });

  if (!item.expectAudio || !chrome.offscreen || audioCandidates.length === 0) {
    const downloadId = await downloadFile(videoCandidates[0], filename);
    await waitForDownloadComplete(downloadId, DOWNLOAD_WAIT_TIMEOUT_MS);
    return { hasAudio: false, mutedFallback: false };
  }

  await ensureOffscreenDocument();
  const muxRes = await chrome.runtime.sendMessage({
    target: 'offscreen',
    type: 'REDDROP_OFFSCREEN_MUX',
    videoCandidates,
    audioCandidates,
    expectAudio: true
  });

  if (!muxRes || !muxRes.ok) {
    throw new Error(muxRes?.error || 'Could not download video');
  }

  if (muxRes.blobUrl) {
    try {
      const downloadId = await downloadFile(muxRes.blobUrl, filename);
      await waitForDownloadComplete(downloadId);
    } finally {
      try {
        await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'REDDROP_OFFSCREEN_REVOKE',
          blobUrl: muxRes.blobUrl
        });
      } catch {
        // Offscreen document may already be closed.
      }
    }
    return { hasAudio: true, mutedFallback: false };
  }

  if (muxRes.directUrl) {
    const downloadId = await downloadFile(muxRes.directUrl, filename);
    await waitForDownloadComplete(downloadId, DOWNLOAD_WAIT_TIMEOUT_MS);
    return { hasAudio: false, mutedFallback: Boolean(muxRes.muxError) };
  }

  throw new Error('No video output produced');
}

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return {
    organizeBySubreddit: Boolean(stored.organizeBySubreddit),
    showButtonLabel: stored.showButtonLabel !== false,
    saveFullGallery: stored.saveFullGallery !== false
  };
}

async function recordSavedPost(postId, filesDownloaded) {
  const data = await chrome.storage.local.get({
    savedCount: 0,
    savedPostIds: []
  });

  const nextCount = (Number(data.savedCount) || 0) + filesDownloaded;
  const ids = Array.isArray(data.savedPostIds) ? data.savedPostIds.slice() : [];
  if (postId) {
    const existingIdx = ids.indexOf(postId);
    if (existingIdx !== -1) ids.splice(existingIdx, 1);
    ids.push(postId);
    while (ids.length > MAX_SAVED_IDS) {
      ids.shift();
    }
  }

  await chrome.storage.local.set({
    savedCount: nextCount,
    savedPostIds: ids
  });

  return { savedCount: nextCount, savedPostIds: ids };
}

async function sendProgressToTab(tabId, payload) {
  if (typeof tabId !== 'number') return;
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'REDDROP_PROGRESS',
      ...payload
    });
  } catch {
    // Tab may have navigated away or closed.
  }
}

async function handleSavePost(message, sender) {
  const tabId = sender?.tab?.id;
  const post = message?.post || {};
  const images = Array.isArray(message?.images) ? message.images : [];

  if (images.length === 0) {
    return { ok: false, error: 'No downloadable media found on this post.' };
  }

  const settings = await getSettings();
  const total = images.length;
  let saved = 0;
  let failed = 0;
  let videoMutedFallback = false;
  const errors = [];
  const seenResolvedUrls = new Set();

  for (let i = 0; i < total; i += 1) {
    const item = images[i];
    await sendProgressToTab(tabId, {
      postId: post.id,
      current: i + 1,
      total
    });

    try {
      const fileIndex = typeof item?.originalIndex === 'number' ? item.originalIndex : i;
      const fileTotal = typeof item?.originalTotal === 'number' ? item.originalTotal : total;

      if (item?.kind === 'video') {
        const videoOut = await downloadVideoItem(item, post, fileIndex, fileTotal, settings);
        if (videoOut.mutedFallback) videoMutedFallback = true;
        saved += 1;
      } else {
        const resolved = await pickBestReachableCandidate(item?.candidates || [], item?.extHint || 'jpg');
        if (!resolved) {
          failed += 1;
          errors.push(`Item ${fileIndex + 1}: no reachable URL`);
          continue;
        }

        const resolvedKey = resolved.url.toLowerCase();
        if (seenResolvedUrls.has(resolvedKey)) {
          // Safety net: skip duplicate resolved URL inside the same post.
          continue;
        }
        seenResolvedUrls.add(resolvedKey);

        const filename = Media.buildDownloadPath({
          subreddit: post.subreddit || 'reddit',
          title: post.title || '',
          postId: post.id || '',
          index: fileIndex,
          total: fileTotal,
          ext: resolved.ext,
          organizeBySubreddit: settings.organizeBySubreddit
        });

        const downloadId = await downloadFile(resolved.url, filename);
        await waitForDownloadComplete(downloadId, IMAGE_DOWNLOAD_TIMEOUT_MS);
        saved += 1;
      }

      if (i < total - 1) {
        await delay(DOWNLOAD_GAP_MS);
      }
    } catch (err) {
      failed += 1;
      errors.push(err?.message || `Item ${i + 1} failed`);
    }
  }

  if (saved > 0) {
    await recordSavedPost(post.id, saved);
  }

  return {
    ok: saved > 0,
    saved,
    failed,
    total,
    videoMutedFallback,
    error: saved === 0 ? (errors[0] || 'Could not save media.') : ''
  };
}

async function waitForTabComplete(tabId, timeoutMs = 18000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (chrome.tabs?.onUpdated) {
        chrome.tabs.onUpdated.removeListener(onUpdated);
      }
      resolve();
    };
    const onUpdated = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    if (chrome.tabs?.onUpdated) {
      chrome.tabs.onUpdated.addListener(onUpdated);
    } else {
      finish();
    }
  });
}

async function ensureContentScriptInjected(tabId) {
  if (!chrome.scripting?.executeScript) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['src/lib/media-resolver.js', 'src/content/content.js']
    });
  } catch {
    // Tab may still be navigating or restricted; caller handles sendMessage errors.
  }
}

async function executeMainWorldFetch(tabId, pathAndQuery, acceptKind = 'json') {
  if (!chrome.scripting?.executeScript) return null;
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [pathAndQuery, acceptKind],
      func: async (relUrl, kind) => {
        try {
          const parsed = new URL(relUrl, location.origin);
          if (parsed.origin !== location.origin) {
            return { ok: false, status: 400, error: 'Origin mismatch' };
          }
          const isJson = kind === 'json';
          const res = await fetch(`${parsed.pathname}${parsed.search}`, {
            credentials: 'same-origin',
            headers: {
              Accept: isJson ? 'application/json' : 'text/html,application/xhtml+xml'
            }
          });
          const retryAfter = res.headers.get('retry-after') || '';
          const ratelimitRemaining = res.headers.get('x-ratelimit-remaining') || '';
          const ratelimitReset = res.headers.get('x-ratelimit-reset') || '';
          if (!res.ok) {
            return { ok: false, status: res.status, retryAfter, ratelimitRemaining, ratelimitReset, format: kind };
          }
          if (isJson) {
            const data = await res.json();
            return { ok: true, status: res.status, data, ratelimitRemaining, ratelimitReset, format: 'json' };
          }
          const html = await res.text();
          return { ok: true, status: res.status, html, ratelimitRemaining, ratelimitReset, format: 'html' };
        } catch (err) {
          return { ok: false, status: 0, error: err?.message || 'Main-world fetch failed', format: kind };
        }
      }
    });
    return results?.[0]?.result || null;
  } catch {
    return null;
  }
}

async function handleFetchListing(message) {
  const rawUrl = typeof message.url === 'string' ? message.url : '';
  const htmlPath = typeof message.htmlPath === 'string' ? message.htmlPath : '';

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, status: 400, error: 'Invalid subreddit URL.' };
  }
  const allowedHosts = new Set(['www.reddit.com', 'sh.reddit.com', 'old.reddit.com', 'reddit.com']);
  const allowedPath = parsed.pathname.startsWith('/r/') || parsed.pathname.startsWith('/user/');
  if (!allowedHosts.has(parsed.hostname.toLowerCase()) || !allowedPath || !parsed.pathname.endsWith('.json')) {
    return { ok: false, status: 400, error: 'Only Reddit subreddit and user JSON listings are allowed.' };
  }

  let tabs = [];
  try {
    tabs = await chrome.tabs.query({
      url: ['https://www.reddit.com/*', 'https://sh.reddit.com/*', 'https://old.reddit.com/*']
    });
  } catch {
    tabs = [];
  }

  let lastStatus = 0;
  let lastRetry = '';
  const jsonRel = `${parsed.pathname}${parsed.search}`;

  const preferHtml = Boolean(message.preferHtml);

  // Tier 1: Execute fetch in the Reddit tab's MAIN world (genuine Origin, Sec-Fetch-Site: same-origin, session cookies).
  for (const tab of tabs) {
    if (typeof tab.id !== 'number') continue;

    if (!preferHtml) {
      const mainJson = await executeMainWorldFetch(tab.id, jsonRel, 'json');
      if (mainJson && mainJson.ok) {
        return { ...mainJson, source: 'main-json', hasRedditTab: true };
      }
      if (mainJson && mainJson.status > 0) {
        lastStatus = mainJson.status;
        lastRetry = mainJson.retryAfter || '';
        if (mainJson.status === 429 || mainJson.status === 404) {
          return { ...mainJson, source: 'main-json', hasRedditTab: true };
        }
      }
    }

    // Tier 2: Shreddit HTML feed endpoint in MAIN world when .json is blocked with 403 (or already in HTML mode).
    if (htmlPath && (htmlPath.startsWith('/r/') || htmlPath.startsWith('/user/') || htmlPath.startsWith('/svc/shreddit/'))) {
      const mainHtml = await executeMainWorldFetch(tab.id, htmlPath, 'html');
      if (mainHtml && mainHtml.ok && typeof mainHtml.html === 'string' && mainHtml.html.includes('<shreddit-post')) {
        return { ...mainHtml, source: 'main-html', hasRedditTab: true };
      }
      if (mainHtml && mainHtml.status > 0) {
        lastStatus = mainHtml.status;
        lastRetry = mainHtml.retryAfter || '';
      }
    }

    if (preferHtml) {
      continue;
    }

    // Fallback: isolated-world content script message relay (keeps backward compatibility).
    try {
      const tabRes = await chrome.tabs.sendMessage(tab.id, {
        type: 'REDDROP_TAB_FETCH_JSON',
        url: jsonRel
      });
      if (tabRes && tabRes.ok) {
        return { ...tabRes, format: 'json', source: 'tab', hasRedditTab: true };
      }
      if (tabRes && typeof tabRes.status === 'number' && tabRes.status > 0) {
        lastStatus = tabRes.status;
        lastRetry = tabRes.retryAfter || '';
      }
    } catch {
      // Tab may have opened before reload; continue.
    }
  }

  // Tier 3: Direct fallback when no open Reddit tab exists.
  if (tabs.length === 0) {
    for (const candidateUrl of [
      `https://www.reddit.com${jsonRel}`,
      `https://old.reddit.com${jsonRel}`
    ]) {
      try {
        const res = await fetchWithTimeout(candidateUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'include'
        });
        lastStatus = res.status;
        lastRetry = res.headers.get('retry-after') || '';
        const ratelimitRemaining = res.headers.get('x-ratelimit-remaining') || '';
        const ratelimitReset = res.headers.get('x-ratelimit-reset') || '';
        if (res.ok) {
          const data = await res.json();
          return { ok: true, status: res.status, data, ratelimitRemaining, ratelimitReset, format: 'json', source: 'direct', hasRedditTab: false };
        }
        if (res.status === 429 || res.status === 404) {
          return { ok: false, status: res.status, retryAfter: lastRetry, ratelimitRemaining, ratelimitReset, source: 'direct', hasRedditTab: false };
        }
      } catch {
        // Continue to next host.
      }
    }
  }

  return {
    ok: false,
    status: lastStatus || 403,
    retryAfter: lastRetry,
    source: tabs.length > 0 ? 'tab' : 'direct',
    hasRedditTab: tabs.length > 0
  };
}

async function handlePrepareHarvestTab(message) {
  const isUser = message.kind === 'user';
  const rawName = typeof message.name === 'string' && message.name.trim()
    ? message.name
    : (typeof message.subreddit === 'string' ? message.subreddit : '');
  const cleanName = isUser
    ? rawName.trim().replace(/[^a-zA-Z0-9_-]/g, '')
    : rawName.trim().replace(/[^a-zA-Z0-9_]/g, '');

  if (!cleanName) {
    return { ok: false, error: isUser ? 'Invalid Reddit username.' : 'Invalid subreddit name.' };
  }

  const sort = ['hot', 'new', 'top', 'rising'].includes(message.sort) ? message.sort : 'hot';
  const time = ['hour', 'day', 'week', 'month', 'year', 'all'].includes(message.time) ? message.time : 'month';
  const userSort = (sort === 'new' || sort === 'top' || sort === 'hot') ? sort : 'hot';

  const targetUrl = isUser
    ? (userSort === 'top'
      ? `https://www.reddit.com/user/${cleanName}/submitted/?sort=top&t=${encodeURIComponent(time)}`
      : `https://www.reddit.com/user/${cleanName}/submitted/?sort=${encodeURIComponent(userSort)}`)
    : (sort === 'top'
      ? `https://www.reddit.com/r/${cleanName}/top/?t=${encodeURIComponent(time)}`
      : `https://www.reddit.com/r/${cleanName}/${sort}/`);

  let matching = [];
  try {
    matching = await chrome.tabs.query({
      url: isUser
        ? [
          `https://www.reddit.com/user/${cleanName}/*`,
          `https://sh.reddit.com/user/${cleanName}/*`,
          `https://old.reddit.com/user/${cleanName}/*`,
          `https://www.reddit.com/u/${cleanName}/*`,
          `https://sh.reddit.com/u/${cleanName}/*`
        ]
        : [
          `https://www.reddit.com/r/${cleanName}/*`,
          `https://sh.reddit.com/r/${cleanName}/*`,
          `https://old.reddit.com/r/${cleanName}/*`
        ]
    });
  } catch {
    matching = [];
  }

  let tab = matching[0] || null;
  if (!tab && typeof message.reuseTabId === 'number' && typeof chrome.tabs.update === 'function') {
    try {
      const reused = await chrome.tabs.update(message.reuseTabId, { url: targetUrl });
      if (reused && typeof reused.id === 'number') {
        tab = reused;
        await waitForTabComplete(tab.id, 18000);
        await delay(1400);
      }
    } catch {
      tab = null;
    }
  } else if (!tab) {
    tab = await chrome.tabs.create({ url: targetUrl, active: true });
    await waitForTabComplete(tab.id, 18000);
    await delay(1400);
  } else if (message.forceNavigate) {
    const currentUrl = typeof tab.url === 'string' ? tab.url.toLowerCase() : '';
    const lowerName = cleanName.toLowerCase();
    const sameTarget = isUser
      ? currentUrl.includes(`/user/${lowerName}/submitted`) && currentUrl.includes(`sort=${userSort}`)
      : currentUrl.includes(`/r/${lowerName}/${sort}/`);
    const sameTime = (isUser ? userSort : sort) !== 'top' || currentUrl.includes(`t=${time.toLowerCase()}`);
    if ((!sameTarget || !sameTime) && typeof chrome.tabs.update === 'function') {
      await chrome.tabs.update(tab.id, { url: targetUrl });
      await waitForTabComplete(tab.id, 18000);
      await delay(1400);
    }
  }

  if (!tab) {
    tab = await chrome.tabs.create({ url: targetUrl, active: true });
    await waitForTabComplete(tab.id, 18000);
    await delay(1400);
  }

  await ensureContentScriptInjected(tab.id);
  return { ok: true, tabId: tab.id, url: targetUrl };
}

async function handleHarvestTab(message) {
  const tabId = message.tabId;
  if (typeof tabId !== 'number') {
    return { ok: false, error: 'Missing tab ID.' };
  }

  try {
    return await chrome.tabs.sendMessage(tabId, {
      type: 'REDDROP_DOM_HARVEST',
      scroll: Boolean(message.scroll)
    });
  } catch {
    await ensureContentScriptInjected(tabId);
    await delay(300);
    try {
      return await chrome.tabs.sendMessage(tabId, {
        type: 'REDDROP_DOM_HARVEST',
        scroll: Boolean(message.scroll)
      });
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not reach Reddit tab.' };
    }
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await chrome.storage.local.set({
      ...DEFAULT_SETTINGS,
      savedCount: 0,
      savedPostIds: []
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target === 'offscreen' || typeof message.type !== 'string') return false;

  if (message.type === 'REDDROP_SAVE_POST') {
    (async () => {
      try {
        const result = await handleSavePost(message, sender);
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Unexpected error.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_OPEN_FOLDER') {
    (async () => {
      try {
        chrome.downloads.showDefaultFolder();
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Unable to open folder.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_CHECK_DOWNLOADS') {
    (async () => {
      try {
        const items = await queryActiveDownloads();
        sendResponse({ ok: true, items });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Unable to query downloads.', items: [] });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_OPEN_DASHBOARD') {
    (async () => {
      try {
        await chrome.tabs.create({ url: chrome.runtime.getURL('src/dashboard/dashboard.html') });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Unable to open dashboard.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_OPEN_REDDIT_TAB') {
    (async () => {
      try {
        const isUser = message.kind === 'user';
        const rawName = typeof message.name === 'string' && message.name.trim()
          ? message.name
          : (typeof message.subreddit === 'string' ? message.subreddit : '');
        const cleanName = isUser
          ? rawName.trim().replace(/[^a-zA-Z0-9_-]/g, '')
          : rawName.trim().replace(/[^a-zA-Z0-9_]/g, '');
        const targetUrl = cleanName
          ? (isUser ? `https://www.reddit.com/user/${cleanName}/submitted/` : `https://www.reddit.com/r/${cleanName}/`)
          : 'https://www.reddit.com/';
        await chrome.tabs.create({ url: targetUrl });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Unable to open Reddit.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_FETCH_LISTING') {
    (async () => {
      try {
        sendResponse(await handleFetchListing(message));
      } catch (err) {
        sendResponse({ ok: false, status: 0, error: err?.message || 'Listing fetch failed.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_PREPARE_HARVEST_TAB') {
    (async () => {
      try {
        sendResponse(await handlePrepareHarvestTab(message));
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Failed to prepare Reddit tab.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_HARVEST_TAB') {
    (async () => {
      try {
        sendResponse(await handleHarvestTab(message));
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'DOM harvest failed.' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_GET_STATE') {
    (async () => {
      try {
        const settings = await getSettings();
        const stats = await chrome.storage.local.get({ savedCount: 0, savedPostIds: [] });
        sendResponse({
          ok: true,
          settings,
          savedCount: Number(stats.savedCount) || 0,
          savedPostIds: Array.isArray(stats.savedPostIds) ? stats.savedPostIds : []
        });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Failed to read state.' });
      }
    })();
    return true;
  }

  return false;
});
