(function initReddropContent() {
  'use strict';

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
