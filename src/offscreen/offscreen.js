'use strict';

const Mp4 = globalThis.ReddropMp4;
const activeBlobUrls = new Set();
const FETCH_TIMEOUT_MS = 25000;

async function fetchArrayBuffer(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirstAvailable(urls) {
  if (!Array.isArray(urls)) return null;
  for (const url of urls) {
    if (typeof url !== 'string' || !url) continue;
    try {
      const buf = await fetchArrayBuffer(url);
      if (buf && buf.byteLength > 0) {
        return { url, buffer: buf };
      }
    } catch {
      // Try next candidate URL.
    }
  }
  return null;
}

async function handleMuxVideo(message) {
  const videoCandidates = Array.isArray(message?.videoCandidates) ? message.videoCandidates : [];
  const audioCandidates = Array.isArray(message?.audioCandidates) ? message.audioCandidates : [];
  const expectAudio = message?.expectAudio !== false;

  if (!Mp4) {
    return { ok: false, error: 'MP4 remuxer unavailable' };
  }

  const videoRes = await fetchFirstAvailable(videoCandidates);
  if (!videoRes) {
    return { ok: false, error: 'Could not fetch video stream' };
  }

  let audioRes = null;
  if (expectAudio && audioCandidates.length > 0) {
    audioRes = await fetchFirstAvailable(audioCandidates);
  }

  if (!audioRes) {
    return {
      ok: true,
      hasAudio: false,
      directUrl: videoRes.url
    };
  }

  try {
    const muxedBytes = Mp4.remuxVideoAndAudio(videoRes.buffer, audioRes.buffer);
    const blob = new Blob([muxedBytes], { type: 'video/mp4' });
    const blobUrl = URL.createObjectURL(blob);
    activeBlobUrls.add(blobUrl);
    return {
      ok: true,
      hasAudio: true,
      blobUrl,
      byteLength: muxedBytes.byteLength
    };
  } catch (err) {
    return {
      ok: true,
      hasAudio: false,
      directUrl: videoRes.url,
      muxError: err?.message || 'Remux failed'
    };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target !== 'offscreen') return false;

  if (message.type === 'REDDROP_OFFSCREEN_MUX') {
    (async () => {
      try {
        const result = await handleMuxVideo(message);
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Offscreen mux error' });
      }
    })();
    return true;
  }

  if (message.type === 'REDDROP_OFFSCREEN_REVOKE') {
    const url = message.blobUrl;
    if (typeof url === 'string' && activeBlobUrls.has(url)) {
      URL.revokeObjectURL(url);
      activeBlobUrls.delete(url);
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
