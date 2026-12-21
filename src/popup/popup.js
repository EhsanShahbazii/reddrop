'use strict';

const DEFAULT_SETTINGS = {
  organizeBySubreddit: false,
  showButtonLabel: true,
  saveFullGallery: true
};

function updateCountUI(count) {
  const safeCount = Number(count) || 0;
  const countEl = document.getElementById('savedCount');
  const unitEl = document.getElementById('savedUnit');
  if (countEl) countEl.textContent = String(safeCount);
  if (unitEl) unitEl.textContent = safeCount === 1 ? 'file' : 'files';
}

async function init() {
  const optShowLabel = document.getElementById('optShowLabel');
  const optFullGallery = document.getElementById('optFullGallery');
  const optOrganize = document.getElementById('optOrganize');
  const openFolderBtn = document.getElementById('openFolderBtn');
  const openDashboardBtn = document.getElementById('openDashboardBtn');

  let currentCount = 0;

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const stored = await chrome.storage.local.get({
      ...DEFAULT_SETTINGS,
      savedCount: 0
    });

    currentCount = Number(stored.savedCount) || 0;
    optShowLabel.checked = stored.showButtonLabel !== false;
    optFullGallery.checked = stored.saveFullGallery !== false;
    optOrganize.checked = Boolean(stored.organizeBySubreddit);

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.savedCount) {
        currentCount = Number(changes.savedCount.newValue) || 0;
        updateCountUI(currentCount);
      }
    });
  }

  updateCountUI(currentCount);

  const persistSetting = async (key, value) => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
    }
  };

  optShowLabel.addEventListener('change', async () => {
    await persistSetting('showButtonLabel', optShowLabel.checked);
  });

  optFullGallery.addEventListener('change', async () => {
    await persistSetting('saveFullGallery', optFullGallery.checked);
  });

  optOrganize.addEventListener('change', async () => {
    await persistSetting('organizeBySubreddit', optOrganize.checked);
  });

  openDashboardBtn.addEventListener('click', async () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      try {
        await chrome.runtime.sendMessage({ type: 'REDDROP_OPEN_DASHBOARD' });
      } catch {
        // Ignore if popup closes immediately.
      }
    }
  });

  openFolderBtn.addEventListener('click', async () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      try {
        await chrome.runtime.sendMessage({ type: 'REDDROP_OPEN_FOLDER' });
      } catch {
        // Ignore if popup closes immediately.
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  init();
});
