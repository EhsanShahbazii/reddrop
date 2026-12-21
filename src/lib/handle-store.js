(function initReddropHandleStore(globalScope) {
  'use strict';

  const DB_NAME = 'reddrop-handles';
  const DB_VERSION = 1;
  const STORE_NAME = 'directories';
  const LINKED_KEY = 'downloadRoot';

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!globalScope.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = globalScope.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    });
  }

  async function saveDirectoryHandle(handle) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, LINKED_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to save folder handle'));
      };
    });
  }

  async function loadDirectoryHandle() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(LINKED_KEY);
      req.onsuccess = () => {
        const result = req.result || null;
        db.close();
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error('Failed to load folder handle'));
      };
    });
  }

  async function clearDirectoryHandle() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(LINKED_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to clear folder handle'));
      };
    });
  }

  const IGNORED_FILE_RE = /\.(?:crdownload|part|tmp)$/i;
  const IGNORED_BASENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

  async function scanDirectoryRecursively(dirHandle, maxFiles = 50000) {
    const entries = [];
    const stack = [{ handle: dirHandle, prefix: '' }];

    while (stack.length > 0 && entries.length < maxFiles) {
      const current = stack.pop();
      for await (const [name, entryHandle] of current.handle.entries()) {
        if (entries.length >= maxFiles) break;
        const relPath = current.prefix ? `${current.prefix}/${name}` : name;
        if (entryHandle.kind === 'directory') {
          stack.push({ handle: entryHandle, prefix: relPath });
        } else if (entryHandle.kind === 'file') {
          const lower = name.toLowerCase();
          if (IGNORED_BASENAMES.has(lower) || IGNORED_FILE_RE.test(lower)) continue;
          entries.push({ name, path: relPath });
        }
      }
    }

    return entries;
  }

  globalScope.ReddropHandleStore = {
    saveDirectoryHandle,
    loadDirectoryHandle,
    clearDirectoryHandle,
    scanDirectoryRecursively
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
