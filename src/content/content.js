(function initReddropContent() {
  'use strict';

  if (globalThis.__reddropContentLoaded) return;
  globalThis.__reddropContentLoaded = true;

  const Media = globalThis.ReddropMedia;
  if (!Media) return;

  const BTN_ATTR = 'data-reddrop-btn';
  const SELECT_ATTR = 'data-reddrop-select';
  const STYLE_ATTR = 'data-reddrop-style';
  const INJECTED_POST_ATTR = 'data-reddrop-attached';
  const BATCH_SIZE = 12;

  const SHADOW_CSS = `
    .reddrop-action-group {
      position: relative;
      z-index: 20;
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-inline-start: 6px;
      flex: none;
      vertical-align: middle;
    }
    .reddrop-save-btn {
      position: relative;
      z-index: 21;
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 32px;
      min-width: 32px;
      padding: 0 11px;
      border: 1px solid rgba(15, 23, 42, 0.12);
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.05);
      color: #111827;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      flex: none;
      overflow: visible;
      vertical-align: middle;
      transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease, transform 120ms ease;
    }
    .reddrop-save-btn[data-icon-only="true"] {
      width: 32px;
      padding: 0;
    }
    .reddrop-save-btn[data-reddrop-theme="dark"] {
      border-color: rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.08);
      color: #f3f4f6;
    }
    .reddrop-save-btn:hover {
      background: rgba(255, 69, 0, 0.12);
      border-color: rgba(255, 69, 0, 0.36);
      color: #c7320d;
    }
    .reddrop-save-btn[data-reddrop-theme="dark"]:hover {
      background: rgba(255, 87, 34, 0.2);
      border-color: rgba(255, 112, 67, 0.5);
      color: #ffab91;
    }
    .reddrop-save-btn:active {
      transform: scale(0.95);
    }
    .reddrop-save-btn:focus-visible,
    .reddrop-select-btn:focus-visible {
      outline: 2px solid #ff4500;
      outline-offset: 2px;
    }
    .reddrop-save-btn[data-state="saved"],
    .reddrop-save-btn[data-state="done"] {
      background: rgba(22, 163, 74, 0.12);
      border-color: rgba(22, 163, 74, 0.34);
      color: #166534;
    }
    .reddrop-save-btn[data-reddrop-theme="dark"][data-state="saved"],
    .reddrop-save-btn[data-reddrop-theme="dark"][data-state="done"] {
      background: rgba(74, 222, 128, 0.16);
      border-color: rgba(74, 222, 128, 0.4);
      color: #86efac;
    }
    .reddrop-save-btn[data-state="error"] {
      background: rgba(220, 38, 38, 0.12);
      border-color: rgba(220, 38, 38, 0.42);
      color: #b91c1c;
    }
    .reddrop-save-btn[data-reddrop-theme="dark"][data-state="error"] {
      color: #fca5a5;
    }
    .reddrop-save-btn[data-state="loading"] {
      cursor: progress;
    }
    .reddrop-save-btn .reddrop-icon {
      width: 15px;
      height: 15px;
      flex: none;
      pointer-events: none;
    }
    .reddrop-save-btn .reddrop-label {
      pointer-events: none;
    }
    .reddrop-save-btn .reddrop-label:empty,
    .reddrop-save-btn[data-icon-only="true"] .reddrop-label {
      display: none;
    }
    .reddrop-select-btn {
      position: relative;
      z-index: 21;
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1.5px solid rgba(15, 23, 42, 0.24);
      border-radius: 50%;
      background: rgba(15, 23, 42, 0.04);
      color: transparent;
      cursor: pointer;
      flex: none;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms ease;
    }
    .reddrop-select-btn[data-reddrop-theme="dark"] {
      border-color: rgba(255, 255, 255, 0.28);
      background: rgba(255, 255, 255, 0.06);
    }
    .reddrop-select-btn:hover {
      border-color: #ff4500;
      background: rgba(255, 69, 0, 0.1);
    }
    .reddrop-select-btn[aria-pressed="true"] {
      background: #e03a2e;
      border-color: #e03a2e;
      color: #ffffff;
    }
    .reddrop-select-btn[data-reddrop-theme="dark"][aria-pressed="true"] {
      background: #ff5722;
      border-color: #ff8a65;
      color: #ffffff;
    }
    .reddrop-select-btn:active {
      transform: scale(0.92);
    }
    .reddrop-select-btn .reddrop-icon {
      width: 14px;
      height: 14px;
      pointer-events: none;
    }
    .reddrop-spin {
      animation: reddrop-rotate 0.85s linear infinite;
      transform-origin: center;
    }
    @keyframes reddrop-rotate {
      to { transform: rotate(360deg); }
    }
    .reddrop-spark {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      pointer-events: none;
      opacity: 0;
      background: var(--spark-color, #ff7043);
      animation: reddrop-burst 560ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    @keyframes reddrop-burst {
      0% {
        opacity: 1;
        transform: translate(-50%, -50%) scale(0.5);
      }
      100% {
        opacity: 0;
        transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(1.1);
      }
    }
    .reddrop-fallback-bar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding: 6px 12px 10px;
    }
    @media (prefers-reduced-motion: reduce) {
      .reddrop-save-btn,
      .reddrop-select-btn { transition: none; }
      .reddrop-spin { animation: none; }
      .reddrop-spark { display: none; }
    }
  `;

  const ICONS = {
    download:
      '<svg class="reddrop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 19h14"/></svg>',
    spinner:
      '<svg class="reddrop-icon reddrop-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
    check:
      '<svg class="reddrop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    retry:
      '<svg class="reddrop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0 2.3 5.7"/><path d="M20 4v7h-7"/></svg>'
  };

  const TEXT = {
    save: 'Save',
    saveCount: (n) => `Save ${n}`,
    saving: 'Saving…',
    saved: 'Saved',
    savedCount: (n) => `Saved ${n}`,
    retry: 'Retry',
    titleIdle: 'Save original-quality media to Downloads/Reddrop',
    titleIdleVideo: 'Save highest-quality video with audio',
    titleIdleGallery: (n) => `Save all ${n} items at original quality`,
    titleSaved: 'Already saved — click to download again',
    titleError: 'Download failed — click to retry',
    toastSavedOne: 'Saved at original quality.',
    toastSavedMuted: 'Video saved (audio track could not be merged).',
    toastSavedMany: (n) => `Saved ${n} files at original quality.`,
    toastError: 'Could not save this post. Please try again.',
    selectPost: 'Select post for batch download',
    selectedPost: 'Selected — click to deselect',
    oldSelect: 'select',
    oldSelected: 'selected',
    batchSelectedOne: 'post selected',
    batchSelectedMany: 'posts selected',
    batchDownload: 'Download All',
    batchDownloading: (cur, total) => `Downloading ${cur}/${total}…`,
    batchClear: 'Clear',
    batchDone: (files, posts) => `Saved ${files} file${files === 1 ? '' : 's'} from ${posts} post${posts === 1 ? '' : 's'}.`,
    batchPartial: (savedPosts, failedPosts) => `Saved ${savedPosts} post${savedPosts === 1 ? '' : 's'}. ${failedPosts} failed — click Download All to retry.`
  };

  const state = {
    settings: {
      organizeBySubreddit: false,
      showButtonLabel: true,
      saveFullGallery: true
    },
    savedPostIds: new Set(),
    jsonCache: new Map(),
    buttonsByPostId: new Map(),
    selectButtonsByPostId: new Map(),
    selectedPosts: new Map(),
    batchDownloading: false,
    batchProgress: null,
    toastTimer: null,
    isOldReddit: location.hostname.toLowerCase() === 'old.reddit.com',
    scanScheduled: false,
    scanning: false,
    pendingScan: false
  };

  function detectTheme() {
    const htmlClasses = document.documentElement.classList;
    if (htmlClasses.contains('theme-dark')) return 'dark';
    if (htmlClasses.contains('theme-light')) return 'light';

    try {
      const bg = getComputedStyle(document.body).backgroundColor || '';
      const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (match) {
        const lum = (0.299 * Number(match[1]) + 0.587 * Number(match[2]) + 0.114 * Number(match[3])) / 255;
        return lum < 0.45 ? 'dark' : 'light';
      }
    } catch {
      // Ignore style read errors.
    }

    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function ensureShadowStyles(root) {
    if (!root || !(root instanceof ShadowRoot)) return;
    if (root.querySelector(`style[${STYLE_ATTR}]`)) return;
    const style = document.createElement('style');
    style.setAttribute(STYLE_ATTR, '1');
    style.textContent = SHADOW_CSS;
    root.appendChild(style);
  }

  function showToast(message, kind = 'success') {
    if (!document.body) return;
    let toast = document.querySelector('.reddrop-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'reddrop-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.dataset.kind = kind;
    toast.textContent = message;
    toast.dataset.visible = 'true';

    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toast.dataset.visible = 'false';
    }, 2600);
  }

  function spawnPulse(btn) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const palette = ['#ff7043', '#4ade80', '#ffffff', '#ffab91'];
    const vectors = [
      [-16, -15],
      [0, -20],
      [16, -14],
      [20, 4],
      [-20, 5]
    ];
    for (let i = 0; i < vectors.length; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'reddrop-spark';
      dot.setAttribute('aria-hidden', 'true');
      dot.style.setProperty('--dx', `${vectors[i][0]}px`);
      dot.style.setProperty('--dy', `${vectors[i][1]}px`);
      dot.style.setProperty('--spark-color', palette[i % palette.length]);
      btn.appendChild(dot);
      setTimeout(() => dot.remove(), 620);
    }
  }

  function escapeText(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function setButtonVisual(btn, mode, extra = {}) {
    if (!btn) return;
    const theme = detectTheme();
    const galleryCount = Number(btn.dataset.galleryCount) || 0;
    const isOld = btn.classList.contains('reddrop-old-btn');
    const isVideo = btn.dataset.mediaKind === 'video';

    btn.dataset.state = mode;
    btn.dataset.reddropTheme = theme;
    btn.dataset.iconOnly = (!isOld && !state.settings.showButtonLabel && mode !== 'loading') ? 'true' : 'false';

    let iconSvg = ICONS.download;
    let label = galleryCount > 1 && state.settings.saveFullGallery ? TEXT.saveCount(galleryCount) : TEXT.save;
    let ariaTitle = galleryCount > 1 && state.settings.saveFullGallery
      ? TEXT.titleIdleGallery(galleryCount)
      : (isVideo ? TEXT.titleIdleVideo : TEXT.titleIdle);

    if (mode === 'loading') {
      iconSvg = ICONS.spinner;
      label = extra.total > 1 ? `${extra.current}/${extra.total}` : TEXT.saving;
      ariaTitle = label;
    } else if (mode === 'done') {
      iconSvg = ICONS.check;
      label = extra.saved > 1 ? TEXT.savedCount(extra.saved) : TEXT.saved;
      ariaTitle = TEXT.titleSaved;
    } else if (mode === 'saved') {
      iconSvg = ICONS.check;
      label = TEXT.saved;
      ariaTitle = TEXT.titleSaved;
    } else if (mode === 'error') {
      iconSvg = ICONS.retry;
      label = TEXT.retry;
      ariaTitle = extra.error ? `${TEXT.titleError} (${extra.error})` : TEXT.titleError;
    }

    if (isOld) {
      btn.innerHTML = `${iconSvg.replace('reddrop-icon', 'reddrop-old-icon')}<span>${escapeText(label.toLowerCase())}</span>`;
    } else {
      btn.innerHTML = `${iconSvg}<span class="reddrop-label">${escapeText(label)}</span>`;
    }
    btn.setAttribute('title', ariaTitle);
    btn.setAttribute('aria-label', ariaTitle);
  }

  function registerButton(postId, btn) {
    if (!postId || !btn) return;
    let list = state.buttonsByPostId.get(postId);
    if (!list) {
      list = new Set();
      state.buttonsByPostId.set(postId, list);
    }
    list.add(btn);
  }

  function registerSelectButton(postId, btn) {
    if (!postId || !btn) return;
    let list = state.selectButtonsByPostId.get(postId);
    if (!list) {
      list = new Set();
      state.selectButtonsByPostId.set(postId, list);
    }
    list.add(btn);
  }

  function setSelectButtonVisual(btn, isSelected) {
    if (!btn) return;
    const theme = detectTheme();
    const isOld = btn.classList.contains('reddrop-old-select');
    btn.dataset.reddropTheme = theme;
    btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    const title = isSelected ? TEXT.selectedPost : TEXT.selectPost;
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', title);

    if (isOld) {
      btn.textContent = isSelected ? `✓ ${TEXT.oldSelected}` : `○ ${TEXT.oldSelect}`;
    } else {
      btn.innerHTML = ICONS.check;
    }
  }

  function blockEvent(e) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
  }

  function findReddropControlInEvent(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    for (const node of path) {
      if (node && node.nodeType === 1 && typeof node.hasAttribute === 'function') {
        if (node.hasAttribute(SELECT_ATTR)) {
          return { kind: 'select', el: node };
        }
        if (node.hasAttribute(BTN_ATTR)) {
          return { kind: 'save', el: node };
        }
      }
    }
    return null;
  }

  function shieldButtonEvents(el, onClick) {
    const quietEvents = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'auxclick'];
    for (const type of quietEvents) {
      el.addEventListener(type, (e) => {
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
      }, { capture: true });
    }
    el.addEventListener('click', (e) => {
      blockEvent(e);
      onClick(e);
    }, { capture: true });
  }

  function ensureBatchBar() {
    if (!document.body) return null;
    let bar = document.querySelector('.reddrop-batch-bar');
    if (bar) return bar;

    bar = document.createElement('div');
    bar.className = 'reddrop-batch-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Batch download');
    bar.dataset.visible = 'false';

    bar.innerHTML = `
      <span class="reddrop-batch-count">
        <span class="reddrop-batch-badge" data-role="badge">0</span>
        <span data-role="count-text"></span>
      </span>
      <button type="button" class="reddrop-batch-dl" data-role="download"></button>
      <button type="button" class="reddrop-batch-clear" data-role="clear"></button>
    `;

    bar.querySelector('[data-role="download"]').addEventListener('click', (e) => {
      blockEvent(e);
      handleBatchDownload();
    });

    bar.querySelector('[data-role="clear"]').addEventListener('click', (e) => {
      blockEvent(e);
      if (state.batchDownloading) return;
      clearSelection();
    });

    document.body.appendChild(bar);
    return bar;
  }

  function updateBatchBar() {
    const count = state.selectedPosts.size;
    const bar = count > 0 || state.batchDownloading ? ensureBatchBar() : document.querySelector('.reddrop-batch-bar');
    if (!bar) return;

    bar.dataset.visible = count > 0 || state.batchDownloading ? 'true' : 'false';

    const badge = bar.querySelector('[data-role="badge"]');
    const countText = bar.querySelector('[data-role="count-text"]');
    const dlBtn = bar.querySelector('[data-role="download"]');
    const clearBtn = bar.querySelector('[data-role="clear"]');

    if (badge) badge.textContent = String(count);
    if (countText) {
      countText.textContent = count === 1 ? TEXT.batchSelectedOne : TEXT.batchSelectedMany;
    }
    if (dlBtn) {
      dlBtn.disabled = state.batchDownloading;
      if (state.batchDownloading && state.batchProgress) {
        const icon = ICONS.spinner.replace('reddrop-icon reddrop-spin', 'reddrop-batch-icon reddrop-batch-spin');
        dlBtn.innerHTML = `${icon}<span>${escapeText(TEXT.batchDownloading(state.batchProgress.current, state.batchProgress.total))}</span>`;
      } else {
        const icon = ICONS.download.replace('reddrop-icon', 'reddrop-batch-icon');
        dlBtn.innerHTML = `${icon}<span>${escapeText(TEXT.batchDownload)}</span>`;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = state.batchDownloading;
      clearBtn.textContent = TEXT.batchClear;
    }
  }

  function syncPostSelectButtons(postId, isSelected) {
    const set = state.selectButtonsByPostId.get(postId);
    if (!set) return;
    for (const btn of set) {
      if (btn.isConnected) {
        setSelectButtonVisual(btn, isSelected);
      }
    }
  }

  function togglePostSelection(postId, getDomInfo, postEl) {
    if (state.batchDownloading || !postId) return;

    if (state.selectedPosts.has(postId)) {
      state.selectedPosts.delete(postId);
      syncPostSelectButtons(postId, false);
    } else {
      const snapshot = getDomInfo();
      if (!snapshot) return;
      state.selectedPosts.set(postId, {
        postId,
        domInfo: snapshot,
        postEl
      });
      syncPostSelectButtons(postId, true);
    }

    updateBatchBar();
  }

  function clearSelection() {
    const ids = Array.from(state.selectedPosts.keys());
    state.selectedPosts.clear();
    for (const id of ids) {
      syncPostSelectButtons(id, false);
    }
    updateBatchBar();
  }

  function setPostButtonsState(postId, mode, extra = {}) {
    const set = state.buttonsByPostId.get(postId);
    if (!set) return;
    for (const btn of set) {
      if (btn.isConnected) {
        setButtonVisual(btn, mode, extra);
      }
    }
  }

  async function handleBatchDownload() {
    if (state.batchDownloading || state.selectedPosts.size === 0) return;

    const entries = Array.from(state.selectedPosts.values());
    const totalPosts = entries.length;

    state.batchDownloading = true;
    state.batchProgress = { current: 0, total: totalPosts };
    updateBatchBar();

    let totalFilesSaved = 0;
    let savedPosts = 0;
    let failedPosts = 0;

    try {
      for (let i = 0; i < totalPosts; i += 1) {
        const entry = entries[i];
        state.batchProgress = { current: i + 1, total: totalPosts };
        updateBatchBar();

        setPostButtonsState(entry.postId, 'loading', { current: 1, total: 1 });

        try {
          const domInfo = (entry.postEl && entry.postEl.isConnected)
            ? (state.isOldReddit ? extractOldRedditPostInfo(entry.postEl) : extractShredditPostInfo(entry.postEl)) || entry.domInfo
            : entry.domInfo;

          const resolved = await resolveImagesForPost(domInfo, entry.postEl);
          if (!resolved || !Array.isArray(resolved.images) || resolved.images.length === 0) {
            throw new Error('No media found');
          }

          const postMeta = {
            id: resolved.post?.id || domInfo.postId || entry.postId,
            title: resolved.post?.title || domInfo.title || '',
            subreddit: resolved.post?.subreddit || domInfo.subreddit || 'reddit',
            permalink: resolved.post?.permalink || domInfo.permalink || ''
          };

          const response = await chrome.runtime.sendMessage({
            type: 'REDDROP_SAVE_POST',
            post: postMeta,
            images: resolved.images
          });

          if (response && response.ok) {
            savedPosts += 1;
            totalFilesSaved += response.saved || resolved.images.length;
            state.savedPostIds.add(postMeta.id);
            state.selectedPosts.delete(entry.postId);
            syncPostSelectButtons(entry.postId, false);
            setPostButtonsState(entry.postId, 'saved');
          } else {
            throw new Error(response?.error || 'Download failed');
          }
        } catch (err) {
          failedPosts += 1;
          setPostButtonsState(entry.postId, 'error', { error: err?.message || '' });
        }
      }
    } finally {
      state.batchDownloading = false;
      state.batchProgress = null;
      updateBatchBar();
    }

    if (failedPosts === 0 && savedPosts > 0) {
      showToast(TEXT.batchDone(totalFilesSaved, savedPosts), 'success');
    } else if (failedPosts > 0) {
      showToast(TEXT.batchPartial(savedPosts, failedPosts), 'error');
    }
  }

  function extractBestImgSrc(img) {
    if (!img) return '';
    const srcset = img.getAttribute('srcset') || img.getAttribute('data-lazy-srcset') || '';
    if (srcset) {
      const best = Media.pickBestSrcsetUrl(srcset);
      if (best) return best;
    }
    return img.getAttribute('data-lazy-src') || img.currentSrc || img.getAttribute('src') || '';
  }

  function getPostImageElements(post) {
    const candidates = post.querySelectorAll(
      'gallery-carousel img, shreddit-media-lightbox-listener img, img.media-lightbox-img, [slot="post-media-container"] img, [slot="text-body"] img, .md img'
    );
    const results = [];
    for (const img of candidates) {
      if (img.closest('shreddit-comment')) continue;
      if (img.getAttribute('role') === 'presentation' || img.getAttribute('aria-hidden') === 'true') continue;
      const cls = typeof img.className === 'string' ? img.className : '';
      if (/\bblur|background\b/i.test(cls)) continue;
      const src = extractBestImgSrc(img);
      if (!src || Media.isAvatarOrStaticAsset(src) || /[?&]blur=/i.test(src)) continue;
      results.push({ img, src });
    }
    return results;
  }

  function extractPostVideoUrls(post) {
    const urls = [];
    const players = post.querySelectorAll('shreddit-player, shreddit-player-2, video');
    for (const el of players) {
      if (el.closest('shreddit-comment')) continue;
      for (const attr of ['src', 'data-hls-url', 'data-dash-url', 'poster']) {
        const val = el.getAttribute(attr);
        if (!val) continue;
        if (attr === 'poster') {
          const pm = val.match(/https?:\/\/v\.redd\.it\/[a-zA-Z0-9_-]+/);
          if (pm && !urls.includes(pm[0])) urls.push(pm[0]);
        } else if (!urls.includes(val)) {
          urls.push(val);
        }
      }
      const packaged = el.getAttribute('packaged-media-json') || '';
      if (packaged) {
        const match = packaged.match(/https?:\/\/v\.redd\.it\/[a-zA-Z0-9_-]+/);
        if (match && !urls.includes(match[0])) urls.push(match[0]);
      }
      for (const srcEl of el.querySelectorAll('source[src]')) {
        const s = srcEl.getAttribute('src');
        if (s && !urls.includes(s)) urls.push(s);
      }
    }
    return urls;
  }

  function countGallerySlides(post) {
    const carousel = post.querySelector('gallery-carousel');
    if (!carousel) return 0;
    const directItems = carousel.querySelectorAll('ul > li, [slot^="page-"]');
    if (directItems.length > 1) return directItems.length;
    const imgs = carousel.querySelectorAll('img');
    const seen = new Set();
    for (const img of imgs) {
      const src = extractBestImgSrc(img);
      if (!src || Media.isAvatarOrStaticAsset(src)) continue;
      seen.add(src.split('?')[0]);
    }
    return seen.size;
  }

  function getVisibleGallerySlideIndex(post) {
    const carousel = post.querySelector('gallery-carousel');
    if (!carousel) return 0;

    const slides = Array.from(carousel.querySelectorAll('ul > li, [slot^="page-"]'));
    if (slides.length === 0) return 0;

    const ariaIndex = slides.findIndex((el) => el.getAttribute('aria-hidden') === 'false');
    if (ariaIndex !== -1 && slides.filter((el) => el.getAttribute('aria-hidden') === 'false').length === 1) {
      return ariaIndex;
    }

    const cRect = carousel.getBoundingClientRect();
    if (cRect.width > 0) {
      const cCenter = cRect.left + cRect.width / 2;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < slides.length; i += 1) {
        const sRect = slides[i].getBoundingClientRect();
        if (sRect.width === 0) continue;
        const dist = Math.abs(sRect.left + sRect.width / 2 - cCenter);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    return 0;
  }

  function extractShredditPostInfo(post) {
    if (!post || post.tagName.toLowerCase() !== 'shreddit-post') return null;
    if (post.hasAttribute('promoted') || post.hasAttribute('is-ad')) return null;

    const postType = (post.getAttribute('post-type') || '').toLowerCase();
    const contentHref = Media.decodeHtmlEntities(post.getAttribute('content-href') || '');
    const permalink = post.getAttribute('permalink') || '';
    const permalinkMatch = permalink.match(/\/comments\/([a-z0-9]+)/i);
    const attrId = post.getAttribute('id') || post.getAttribute('thing-id') || post.getAttribute('data-fullname') || '';
    const validAttrId = attrId && !/^t[012456]_/i.test(attrId) ? attrId : '';
    const postId = Media.cleanPostId(
      (permalinkMatch ? permalinkMatch[1] : '') ||
      validAttrId ||
      permalink ||
      ''
    );
    const title = Media.decodeHtmlEntities(post.getAttribute('post-title') || '');
    const subreddit = Media.cleanSubredditName(post.getAttribute('subreddit-prefixed-name') || post.getAttribute('subreddit-name') || '');
    const author = (post.getAttribute('author') || '').replace(/^\/?(?:u|user)\//i, '').trim();
    const isCrosspost = Boolean(
      post.hasAttribute('crosspost-origin') ||
      post.querySelector('shreddit-post') ||
      (postType === 'crosspost')
    );

    const hasGallery =
      Boolean(post.querySelector('gallery-carousel')) ||
      postType === 'gallery' ||
      /\/gallery\/[a-z0-9]+/i.test(contentHref);
    const videoUrls = extractPostVideoUrls(post);
    const hasVideo =
      postType === 'video' ||
      postType === 'gif' ||
      Boolean(post.querySelector('shreddit-player, shreddit-player-2')) ||
      Boolean(Media.extractRedditVideoId(contentHref)) ||
      Media.isDirectVideoUrl(contentHref) ||
      videoUrls.length > 0;
    const domMedia = getPostImageElements(post);
    const mediaUrls = [];
    for (const entry of domMedia) {
      if (!mediaUrls.includes(entry.src)) mediaUrls.push(entry.src);
    }

    const directImageLink = Media.isDirectImageUrl(contentHref);
    const hasMedia =
      hasGallery ||
      hasVideo ||
      postType === 'image' ||
      (postType === 'multi_media' && (mediaUrls.length > 0 || videoUrls.length > 0)) ||
      directImageLink ||
      ((postType === 'text' || postType === 'self' || isCrosspost) && mediaUrls.length > 0) ||
      (Boolean(post.querySelector('img.media-lightbox-img')) && mediaUrls.length > 0);

    if (!hasMedia) return null;

    const galleryCount = hasGallery ? countGallerySlides(post) : 0;
    const resolvedPostType = hasGallery ? 'gallery' : (hasVideo ? 'video' : (postType || (directImageLink ? 'image' : '')));

    return {
      postId,
      postType: resolvedPostType,
      contentHref,
      permalink,
      title,
      subreddit,
      author,
      isCrosspost,
      mediaUrls,
      videoUrls,
      imageCount: Math.max(galleryCount, mediaUrls.length, hasVideo ? 1 : 0)
    };
  }

  function findShredditActionBar(post, allowFallback = false) {
    const roots = [];
    if (post.shadowRoot) roots.push(post.shadowRoot);
    roots.push(post);

    const directSelectors = [
      '[data-testid="action-row"]',
      '[name="action-row"]',
      '[slot="action-bar"]',
      '[data-post-click-location="action-bar"]',
      'reddit-action-bar'
    ];

    for (const root of roots) {
      for (const selector of directSelectors) {
        const el = root.querySelector(selector);
        if (el) {
          return { container: el, root, isFallback: false };
        }
      }
    }

    const anchorSelectors = [
      'slot[name="share-button"]',
      'shreddit-post-share-button',
      'button[data-click-id="share"]',
      'slot[name="award-button"]',
      'button[aria-label*="Share" i]',
      'a[data-post-click-location="comments-button"]'
    ];

    for (const root of roots) {
      for (const selector of anchorSelectors) {
        const anchor = root.querySelector(selector);
        if (!anchor) continue;
        let current = anchor.parentElement;
        while (current && current !== root && current !== post) {
          const style = getComputedStyle(current);
          if ((style.display === 'flex' || style.display === 'inline-flex') && style.flexDirection.startsWith('row')) {
            return { container: current, root, isFallback: false };
          }
          current = current.parentElement;
        }
        if (anchor.parentElement && anchor.parentElement !== post) {
          return { container: anchor.parentElement, root, isFallback: false };
        }
      }
    }

    if (!allowFallback) return null;

    const hostRoot = post.shadowRoot || post;
    let fallback = hostRoot.querySelector('.reddrop-fallback-bar');
    if (!fallback) {
      fallback = document.createElement('div');
      fallback.className = 'reddrop-fallback-bar';
      hostRoot.appendChild(fallback);
    }
    return { container: fallback, root: hostRoot, isFallback: true };
  }

  async function fetchPostJson(permalink) {
    const jsonUrl = Media.buildJsonUrl(permalink);
    if (!jsonUrl) return null;

    if (state.jsonCache.has(jsonUrl)) {
      return state.jsonCache.get(jsonUrl);
    }

    const res = await fetch(jsonUrl, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = await res.json();
    if (state.jsonCache.size > 60) {
      const oldestKey = state.jsonCache.keys().next().value;
      state.jsonCache.delete(oldestKey);
    }
    state.jsonCache.set(jsonUrl, payload);
    return payload;
  }

  async function resolveImagesForPost(domInfo, postEl) {
    let resolved = null;

    if (Media.needsJsonLookup(domInfo) && domInfo.permalink) {
      try {
        const jsonPayload = await fetchPostJson(domInfo.permalink);
        const fromJson = Media.resolvePostFromJson(jsonPayload);
        if (fromJson && fromJson.images.length > 0) {
          resolved = fromJson;
        }
      } catch {
        // Fall back to DOM extraction when JSON endpoint is unavailable or rate-limited.
      }
    }

    if (!resolved) {
      resolved = Media.resolveFromDomFallback(domInfo);
    }

    if (
      resolved.images.length > 1 &&
      domInfo.postType === 'gallery' &&
      !state.settings.saveFullGallery &&
      postEl
    ) {
      const slideIdx = Math.min(getVisibleGallerySlideIndex(postEl), resolved.images.length - 1);
      resolved = {
        post: resolved.post,
        images: [resolved.images[Math.max(0, slideIdx)]]
      };
    }

    return resolved;
  }

  async function handleButtonClick(btn, getDomInfo, postEl) {
    if (btn.dataset.state === 'loading') return;

    const domInfo = getDomInfo();
    if (!domInfo) {
      setButtonVisual(btn, 'error', { error: 'Missing post info' });
      return;
    }

    setButtonVisual(btn, 'loading', { current: 1, total: 1 });

    try {
      const resolved = await resolveImagesForPost(domInfo, postEl);
      if (!resolved || !Array.isArray(resolved.images) || resolved.images.length === 0) {
        setButtonVisual(btn, 'error', { error: 'No media found' });
        showToast(TEXT.toastError, 'error');
        return;
      }

      const postMeta = {
        id: resolved.post?.id || domInfo.postId || '',
        title: resolved.post?.title || domInfo.title || '',
        subreddit: resolved.post?.subreddit || domInfo.subreddit || 'reddit',
        permalink: resolved.post?.permalink || domInfo.permalink || ''
      };

      const response = await chrome.runtime.sendMessage({
        type: 'REDDROP_SAVE_POST',
        post: postMeta,
        images: resolved.images
      });

      if (response && response.ok) {
        if (postMeta.id) {
          state.savedPostIds.add(postMeta.id);
        }
        setButtonVisual(btn, 'done', { saved: response.saved || resolved.images.length });
        spawnPulse(btn);
        const toastMsg = response.videoMutedFallback
          ? TEXT.toastSavedMuted
          : (response.saved > 1 ? TEXT.toastSavedMany(response.saved) : TEXT.toastSavedOne);
        showToast(toastMsg, 'success');
        setTimeout(() => {
          if (btn.dataset.state === 'done') {
            setButtonVisual(btn, 'saved');
          }
        }, 2200);
      } else {
        setButtonVisual(btn, 'error', { error: response?.error || '' });
        showToast(TEXT.toastError, 'error');
      }
    } catch (err) {
      setButtonVisual(btn, 'error', { error: err?.message || '' });
      showToast(TEXT.toastError, 'error');
    }
  }

  function attachToShredditPost(post, allowFallback = false) {
    if (!post) return;

    if (post.getAttribute(INJECTED_POST_ATTR) === '1') {
      const existingBtn = (post.shadowRoot || post).querySelector?.(`button[${BTN_ATTR}]`) || post.querySelector(`button[${BTN_ATTR}]`);
      if (existingBtn && !existingBtn.dataset.galleryCount && post.getAttribute('post-type') === 'gallery') {
        const count = countGallerySlides(post);
        if (count > 1) {
          existingBtn.dataset.galleryCount = String(count);
          if (existingBtn.dataset.state === 'idle') {
            setButtonVisual(existingBtn, 'idle');
          }
        }
      }
      return;
    }

    const info = extractShredditPostInfo(post);
    if (!info) return;

    const target = findShredditActionBar(post, allowFallback);
    if (!target || !target.container) return;

    if (target.container.querySelector(`button[${BTN_ATTR}]`)) {
      post.setAttribute(INJECTED_POST_ATTR, '1');
      return;
    }

    ensureShadowStyles(target.root);

    const group = document.createElement('div');
    group.className = 'reddrop-action-group';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reddrop-save-btn';
    btn.setAttribute(BTN_ATTR, '1');
    btn.dataset.postId = info.postId;
    if (info.postType === 'video') {
      btn.dataset.mediaKind = 'video';
    }
    if (info.postType === 'gallery' && info.imageCount > 1) {
      btn.dataset.galleryCount = String(info.imageCount);
    }

    const initialMode = info.postId && state.savedPostIds.has(info.postId) ? 'saved' : 'idle';
    setButtonVisual(btn, initialMode);
    shieldButtonEvents(btn, () => {
      handleButtonClick(btn, () => extractShredditPostInfo(post), post);
    });

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'reddrop-select-btn';
    selectBtn.setAttribute(SELECT_ATTR, '1');
    selectBtn.dataset.postId = info.postId;
    setSelectButtonVisual(selectBtn, Boolean(info.postId && state.selectedPosts.has(info.postId)));
    shieldButtonEvents(selectBtn, () => {
      togglePostSelection(info.postId, () => extractShredditPostInfo(post), post);
    });

    btn._reddropAction = () => handleButtonClick(btn, () => extractShredditPostInfo(post), post);
    selectBtn._reddropAction = () => togglePostSelection(info.postId, () => extractShredditPostInfo(post), post);

    group.appendChild(btn);
    group.appendChild(selectBtn);
    target.container.appendChild(group);
    post.setAttribute(INJECTED_POST_ATTR, '1');
    registerButton(info.postId, btn);
    registerSelectButton(info.postId, selectBtn);
  }

  function extractOldRedditPostInfo(thing) {
    if (!thing || thing.classList.contains('promoted')) return null;
    const dataUrl = Media.decodeHtmlEntities(thing.getAttribute('data-url') || '');
    const domain = (thing.getAttribute('data-domain') || '').toLowerCase();
    const isGallery = dataUrl.includes('/gallery/');
    const isDirect = Media.isDirectImageUrl(dataUrl);
    const isCrosspost = thing.hasAttribute('data-crosspost-root-fullname');
    const inlineImgs = thing.querySelectorAll('.expando .md img, .expando img.preview');
    const mediaUrls = [];
    for (const img of inlineImgs) {
      const src = extractBestImgSrc(img);
      if (src && !Media.isAvatarOrStaticAsset(src) && !mediaUrls.includes(src)) {
        mediaUrls.push(src);
      }
    }

    const isVideo = domain === 'v.redd.it' || Boolean(Media.extractRedditVideoId(dataUrl)) || Media.isDirectVideoUrl(dataUrl);
    if (!isDirect && !isGallery && !isVideo && mediaUrls.length === 0 && !isCrosspost) return null;

    const titleEl = thing.querySelector('a.title');
    return {
      postId: Media.cleanPostId(thing.getAttribute('data-fullname') || ''),
      postType: isGallery ? 'gallery' : (isVideo ? 'video' : (isDirect ? 'image' : 'self')),
      contentHref: dataUrl,
      permalink: thing.getAttribute('data-permalink') || '',
      title: titleEl ? titleEl.textContent.trim() : '',
      subreddit: Media.cleanSubredditName(thing.getAttribute('data-subreddit') || ''),
      isCrosspost,
      mediaUrls,
      videoUrls: isVideo ? [dataUrl] : [],
      imageCount: mediaUrls.length || ((isDirect || isVideo) ? 1 : 0)
    };
  }

  function attachToOldRedditPost(thing) {
    if (!thing || thing.getAttribute(INJECTED_POST_ATTR) === '1') return;
    const info = extractOldRedditPostInfo(thing);
    if (!info) return;

    const buttonList = thing.querySelector('ul.flat-list.buttons');
    if (!buttonList || buttonList.querySelector(`[${BTN_ATTR}]`)) return;

    const li = document.createElement('li');
    li.className = 'reddrop-old-item';

    const btn = document.createElement('a');
    btn.href = '#';
    btn.setAttribute('role', 'button');
    btn.className = 'reddrop-old-btn';
    btn.setAttribute(BTN_ATTR, '1');
    btn.dataset.postId = info.postId;
    if (info.postType === 'video') btn.dataset.mediaKind = 'video';

    const initialMode = info.postId && state.savedPostIds.has(info.postId) ? 'saved' : 'idle';
    setButtonVisual(btn, initialMode);
    shieldButtonEvents(btn, () => {
      handleButtonClick(btn, () => extractOldRedditPostInfo(thing), thing);
    });

    li.appendChild(btn);
    buttonList.appendChild(li);

    const selectLi = document.createElement('li');
    selectLi.className = 'reddrop-old-item';
    const selectBtn = document.createElement('a');
    selectBtn.href = '#';
    selectBtn.setAttribute('role', 'button');
    selectBtn.className = 'reddrop-old-select';
    selectBtn.setAttribute(SELECT_ATTR, '1');
    selectBtn.dataset.postId = info.postId;
    setSelectButtonVisual(selectBtn, Boolean(info.postId && state.selectedPosts.has(info.postId)));
    shieldButtonEvents(selectBtn, () => {
      togglePostSelection(info.postId, () => extractOldRedditPostInfo(thing), thing);
    });

    btn._reddropAction = () => handleButtonClick(btn, () => extractOldRedditPostInfo(thing), thing);
    selectBtn._reddropAction = () => togglePostSelection(info.postId, () => extractOldRedditPostInfo(thing), thing);

    selectLi.appendChild(selectBtn);
    buttonList.appendChild(selectLi);

    thing.setAttribute(INJECTED_POST_ATTR, '1');
    registerButton(info.postId, btn);
    registerSelectButton(info.postId, selectBtn);
  }

  async function processPostsInBatches(allowFallback = false) {
    if (state.scanning) {
      state.pendingScan = true;
      return;
    }
    state.scanning = true;

    try {
      do {
        state.pendingScan = false;
        const selector = state.isOldReddit
          ? `div.thing.link:not([${INJECTED_POST_ATTR}="1"])`
          : 'shreddit-post';
        const posts = Array.from(document.querySelectorAll(selector));

        for (let i = 0; i < posts.length; i += BATCH_SIZE) {
          const batch = posts.slice(i, i + BATCH_SIZE);
          await new Promise((resolve) => {
            requestAnimationFrame(() => {
              for (const post of batch) {
                try {
                  if (state.isOldReddit) {
                    attachToOldRedditPost(post);
                  } else {
                    attachToShredditPost(post, allowFallback);
                  }
                } catch {
                  // Never let a single unusual DOM node stop scanning remaining posts.
                }
              }
              resolve();
            });
          });
          if (globalThis.scheduler?.yield) {
            await globalThis.scheduler.yield();
          }
        }
      } while (state.pendingScan);
    } finally {
      state.scanning = false;
    }
  }

  function scheduleScan(allowFallback = false) {
    if (state.scanScheduled) return;
    state.scanScheduled = true;
    requestAnimationFrame(() => {
      state.scanScheduled = false;
      processPostsInBatches(allowFallback);
    });
  }

  function refreshAllButtons() {
    for (const [postId, btnSet] of state.buttonsByPostId.entries()) {
      for (const btn of btnSet) {
        if (!btn.isConnected) {
          btnSet.delete(btn);
          continue;
        }
        const current = btn.dataset.state || 'idle';
        if (current === 'loading' || current === 'done') continue;
        const nextMode = postId && state.savedPostIds.has(postId) ? 'saved' : 'idle';
        setButtonVisual(btn, nextMode);
      }
    }
    for (const [postId, selectSet] of state.selectButtonsByPostId.entries()) {
      for (const btn of selectSet) {
        if (!btn.isConnected) {
          selectSet.delete(btn);
          continue;
        }
        setSelectButtonVisual(btn, Boolean(postId && state.selectedPosts.has(postId)));
      }
    }
    if (state.selectedPosts.size > 0 || state.batchDownloading) {
      updateBatchBar();
    }
  }

  async function loadInitialState() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'REDDROP_GET_STATE' });
      if (response && response.ok) {
        state.settings = { ...state.settings, ...response.settings };
        state.savedPostIds = new Set(Array.isArray(response.savedPostIds) ? response.savedPostIds : []);
      }
    } catch {
      // Proceed with safe defaults if the service worker is waking up.
    }
  }

  function setupListeners() {
    const captureGuardTypes = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick'];
    for (const type of captureGuardTypes) {
      window.addEventListener(type, (e) => {
        if (findReddropControlInEvent(e)) {
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
          }
        }
      }, true);
    }
    window.addEventListener('click', (e) => {
      const hit = findReddropControlInEvent(e);
      if (!hit) return;
      blockEvent(e);
      if (typeof hit.el._reddropAction === 'function') {
        hit.el._reddropAction();
      }
    }, true);

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;

      if (message.type === 'REDDROP_TAB_FETCH_JSON') {
        (async () => {
          try {
            const relUrl = typeof message.url === 'string' ? message.url : '';
            const parsed = new URL(relUrl, location.origin);
            if (
              parsed.origin !== location.origin ||
              !parsed.pathname.startsWith('/r/') ||
              !parsed.pathname.endsWith('.json')
            ) {
              sendResponse({ ok: false, status: 400, error: 'Blocked non-subreddit JSON path.' });
              return;
            }
            const res = await fetch(`${parsed.pathname}${parsed.search}`, {
              credentials: 'same-origin',
              headers: { Accept: 'application/json' }
            });
            const retryAfter = res.headers.get('retry-after') || '';
            if (!res.ok) {
              sendResponse({ ok: false, status: res.status, retryAfter });
              return;
            }
            const data = await res.json();
            sendResponse({ ok: true, status: res.status, data });
          } catch (err) {
            sendResponse({ ok: false, status: 0, error: err?.message || 'Tab fetch failed.' });
          }
        })();
        return true;
      }

      if (message.type === 'REDDROP_DOM_HARVEST') {
        (async () => {
          try {
            if (message.scroll) {
              const prevY = window.scrollY;
              const prevHeight = document.documentElement.scrollHeight;
              window.scrollTo({ top: prevHeight, behavior: 'instant' });
              await new Promise((resolve) => setTimeout(resolve, 1600));
              const newHeight = document.documentElement.scrollHeight;
              const moved = window.scrollY > prevY || newHeight > prevHeight;
              if (!moved) {
                await new Promise((resolve) => setTimeout(resolve, 900));
              }
            }

            const bodyText = (document.body?.innerText || '').slice(0, 1200);
            const isNsfwGate =
              Boolean(document.querySelector('shreddit-async-loader[bundlename*="nsfw"], faceplate-dialog[open], [data-testid="over18-interstitial"]')) &&
              document.querySelectorAll('shreddit-post, div.thing.link').length === 0;
            const looksBlocked = !isNsfwGate &&
              document.querySelectorAll('shreddit-post, div.thing.link').length === 0 &&
              /you've been blocked|whoa there, pardner|over 18|must be 18\+/i.test(bodyText);

            const harvested = [];
            const elements = state.isOldReddit
              ? Array.from(document.querySelectorAll('div.thing.link'))
              : Array.from(document.querySelectorAll('shreddit-post'));

            for (const el of elements) {
              const info = state.isOldReddit
                ? extractOldRedditPostInfo(el)
                : extractShredditPostInfo(el);
              if (!info || !info.postId) continue;
              const resolved = Media.resolveFromDomFallback(info);
              if (!resolved || !Array.isArray(resolved.images) || resolved.images.length === 0) continue;
              harvested.push({
                post: resolved.post,
                domInfo: info,
                images: resolved.images
              });
            }

            sendResponse({
              ok: true,
              posts: harvested,
              totalNodes: elements.length,
              scrollHeight: document.documentElement.scrollHeight,
              scrollY: window.scrollY,
              isNsfwGate: isNsfwGate || /over 18|must be 18\+/i.test(bodyText) && elements.length === 0,
              looksBlocked,
              currentUrl: location.href
            });
          } catch (err) {
            sendResponse({ ok: false, error: err?.message || 'DOM harvest failed.' });
          }
        })();
        return true;
      }

      if (message.type === 'REDDROP_PROGRESS') {
        const btnSet = state.buttonsByPostId.get(message.postId);
        if (btnSet) {
          for (const btn of btnSet) {
            if (btn.isConnected) {
              setButtonVisual(btn, 'loading', { current: message.current, total: message.total });
            }
          }
        }
      }
      return false;
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      let shouldRefresh = false;

      for (const key of ['organizeBySubreddit', 'showButtonLabel', 'saveFullGallery']) {
        if (changes[key]) {
          state.settings[key] = changes[key].newValue;
          shouldRefresh = true;
        }
      }
      if (changes.savedPostIds) {
        state.savedPostIds = new Set(Array.isArray(changes.savedPostIds.newValue) ? changes.savedPostIds.newValue : []);
        shouldRefresh = true;
      }

      if (shouldRefresh) refreshAllButtons();
    });

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          scheduleScan();
          break;
        }
      }
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const htmlObserver = new MutationObserver(() => {
      refreshAllButtons();
    });
    htmlObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    setTimeout(() => scheduleScan(false), 900);
    setTimeout(() => scheduleScan(true), 2400);
  }

  async function boot() {
    await loadInitialState();
    setupListeners();
    scheduleScan();
  }

  boot();
})();
