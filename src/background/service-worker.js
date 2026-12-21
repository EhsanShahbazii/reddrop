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

function waitForDownloadComplete(downloadId) {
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
    const timer = setTimeout(finish, DOWNLOAD_WAIT_TIMEOUT_MS);
    if (chrome.downloads?.onChanged) {
      chrome.downloads.onChanged.addListener(onChanged);
    } else {
      finish();
    }
  });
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
    await downloadFile(videoCandidates[0], filename);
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
    await downloadFile(muxRes.directUrl, filename);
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

        const filename = Media.buildDownloadPath({
          subreddit: post.subreddit || 'reddit',
          title: post.title || '',
          postId: post.id || '',
          index: fileIndex,
          total: fileTotal,
          ext: resolved.ext,
          organizeBySubreddit: settings.organizeBySubreddit
        });

        await downloadFile(resolved.url, filename);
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
        const items = await chrome.downloads.search({
          state: 'complete',
          exists: true,
          limit: 0
        });
        const compact = items.map((d) => ({
          filename: d.filename || '',
          url: d.url || '',
          finalUrl: d.finalUrl || '',
          state: d.state || 'complete',
          exists: d.exists !== false
        }));
        sendResponse({ ok: true, items: compact });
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
        const sub = typeof message.subreddit === 'string'
          ? message.subreddit.trim().replace(/[^a-zA-Z0-9_]/g, '')
          : '';
        const targetUrl = sub ? `https://www.reddit.com/r/${sub}/` : 'https://www.reddit.com/';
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
        const rawUrl = typeof message.url === 'string' ? message.url : '';
        let parsed;
        try {
          parsed = new URL(rawUrl);
        } catch {
          sendResponse({ ok: false, status: 400, error: 'Invalid subreddit URL.' });
          return;
        }
        const allowedHosts = new Set(['www.reddit.com', 'sh.reddit.com', 'old.reddit.com', 'reddit.com']);
        if (!allowedHosts.has(parsed.hostname.toLowerCase()) || !parsed.pathname.startsWith('/r/') || !parsed.pathname.endsWith('.json')) {
          sendResponse({ ok: false, status: 400, error: 'Only Reddit subreddit JSON listings are allowed.' });
          return;
        }

        // Tier 1: Same-origin fetch inside an already-open Reddit tab (bypasses WAF 403s using natural browser session).
        let tabs = [];
        try {
          tabs = await chrome.tabs.query({
            url: ['https://www.reddit.com/*', 'https://sh.reddit.com/*', 'https://old.reddit.com/*']
          });
        } catch {
          tabs = [];
        }

        for (const tab of tabs) {
          if (typeof tab.id !== 'number') continue;
          try {
            const tabRes = await chrome.tabs.sendMessage(tab.id, {
              type: 'REDDROP_TAB_FETCH_JSON',
              url: `${parsed.pathname}${parsed.search}`
            });
            if (tabRes && typeof tabRes.status === 'number' && tabRes.status > 0) {
              sendResponse({ ...tabRes, source: 'tab', hasRedditTab: true });
              return;
            }
          } catch {
            // Tab may have been opened before extension reload; try next tab.
          }
        }

        // Tier 2: Direct fallback fetch on www.reddit.com then old.reddit.com.
        const fallbackUrls = [
          `https://www.reddit.com${parsed.pathname}${parsed.search}`,
          `https://old.reddit.com${parsed.pathname}${parsed.search}`
        ];
        let lastStatus = 0;
        let lastRetry = '';
        for (const candidateUrl of fallbackUrls) {
          try {
            const res = await fetchWithTimeout(candidateUrl, {
              method: 'GET',
              headers: { Accept: 'application/json' },
              credentials: 'include'
            });
            lastStatus = res.status;
            lastRetry = res.headers.get('retry-after') || '';
            if (res.ok) {
              const data = await res.json();
              sendResponse({ ok: true, status: res.status, data, source: 'direct', hasRedditTab: tabs.length > 0 });
              return;
            }
            if (res.status === 429 || res.status === 404) {
              sendResponse({ ok: false, status: res.status, retryAfter: lastRetry, source: 'direct', hasRedditTab: tabs.length > 0 });
              return;
            }
          } catch {
            // Try next fallback host.
          }
        }

        sendResponse({
          ok: false,
          status: lastStatus || 403,
          retryAfter: lastRetry,
          source: 'direct',
          hasRedditTab: tabs.length > 0
        });
      } catch (err) {
        sendResponse({ ok: false, status: 0, error: err?.message || 'Listing fetch failed.' });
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
