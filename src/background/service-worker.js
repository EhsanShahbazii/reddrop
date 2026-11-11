'use strict';

importScripts('/src/lib/media-resolver.js');

const Media = globalThis.ReddropMedia;

const DEFAULT_SETTINGS = {
  organizeBySubreddit: false,
  showButtonLabel: true,
  saveFullGallery: true
};

const MAX_SAVED_IDS = 500;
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
