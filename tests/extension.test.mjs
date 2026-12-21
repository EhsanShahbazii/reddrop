import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = buf.subarray(0, 8);
  assert.deepEqual(sig, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('manifest.json is valid Manifest V3 with minimal permissions and real PNG icons', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.sort(), ['downloads', 'offscreen', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions.includes('https://v.redd.it/*'), true);
  assert.equal(manifest.host_permissions.includes('<all_urls>'), false);

  for (const [sizeStr, relPath] of Object.entries(manifest.icons)) {
    const abs = path.join(ROOT, relPath);
    assert.ok(fs.existsSync(abs), `Missing icon file ${relPath}`);
    const { width, height } = readPngDimensions(abs);
    assert.equal(width, Number(sizeStr));
    assert.equal(height, Number(sizeStr));
  }

  assert.ok(fs.existsSync(path.join(ROOT, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));
  for (const cs of manifest.content_scripts) {
    for (const file of [...cs.js, ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(ROOT, file)), `Missing content asset ${file}`);
    }
  }
});

test('HTML and JS files obey MV3 CSP (no inline scripts/handlers, no .then() chains)', () => {
  for (const rel of ['src/popup/popup.html', 'src/offscreen/offscreen.html', 'src/dashboard/dashboard.html']) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false);
    assert.equal(/\son[a-z]+\s*=/i.test(html), false);
  }

  const jsFiles = [
    'src/lib/media-resolver.js',
    'src/lib/mp4-remuxer.js',
    'src/lib/dedupe.js',
    'src/lib/handle-store.js',
    'src/offscreen/offscreen.js',
    'src/background/service-worker.js',
    'src/content/content.js',
    'src/popup/popup.js',
    'src/dashboard/dashboard.js'
  ];
  for (const rel of jsFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/\.then\s*\(/.test(src), false, `${rel} should use async/await`);
    assert.equal(/\beval\s*\(/.test(src), false);
    assert.equal(/new\s+Function\s*\(/.test(src), false);
  }
});

test('service worker probes candidates, handles 405 Range fallback, detects MIME ext, and persists state', async () => {
  const store = {
    organizeBySubreddit: false,
    showButtonLabel: true,
    saveFullGallery: true,
    savedCount: 0,
    savedPostIds: []
  };
  const downloads = [];
  const progressEvents = [];
  let messageListener = null;

  const mockChrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } }
    },
    storage: {
      local: {
        async get(defaults) { return { ...defaults, ...store }; },
        async set(obj) { Object.assign(store, obj); }
      }
    },
    downloads: {
      async download(opts) { downloads.push(opts); return downloads.length; },
      showDefaultFolder() { downloads.push({ openedFolder: true }); }
    },
    tabs: {
      async sendMessage(tabId, msg) { progressEvents.push({ tabId, msg }); }
    }
  };

  const mockFetch = async (url, init = {}) => {
    if (url === 'https://i.redd.it/missing.png') {
      return { ok: false, status: 404, headers: new Headers() };
    }
    if (url.startsWith('https://preview.redd.it/missing.png')) {
      return { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/webp' }) };
    }
    if (url === 'https://i.redd.it/rangeok.jpg') {
      if (init.method === 'HEAD') return { ok: false, status: 405, headers: new Headers() };
      if (init.method === 'GET' && init.headers?.Range === 'bytes=0-0') {
        return { ok: true, status: 206, headers: new Headers({ 'content-type': 'image/png' }) };
      }
    }
    return { ok: false, status: 404, headers: new Headers() };
  };

  const sandbox = {
    console, URL, Headers, AbortController, setTimeout, clearTimeout,
    chrome: mockChrome, fetch: mockFetch, globalThis: null, self: null,
    importScripts(scriptPath) {
      const abs = path.join(ROOT, scriptPath.replace(/^\//, ''));
      vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8'), context);

  const response = await new Promise((resolve) => {
    const keepOpen = messageListener(
      {
        type: 'REDDROP_SAVE_POST',
        post: { id: 'p42', title: 'Alpine Ridge', subreddit: 'earthporn' },
        images: [
          {
            candidates: [
              'https://i.redd.it/missing.png',
              'https://preview.redd.it/missing.png?width=1600&s=ok'
            ],
            extHint: 'png'
          },
          {
            candidates: ['https://i.redd.it/rangeok.jpg'],
            extHint: 'jpg'
          }
        ]
      },
      { tab: { id: 7 } },
      resolve
    );
    assert.equal(keepOpen, true);
  });

  assert.equal(response.ok, true);
  assert.equal(response.saved, 2);
  assert.equal(downloads[0].url, 'https://preview.redd.it/missing.png?width=1600&s=ok');
  assert.equal(downloads[0].filename, 'Reddrop/earthporn - Alpine Ridge (p42)_01.webp');
  assert.equal(downloads[1].url, 'https://i.redd.it/rangeok.jpg');
  assert.equal(downloads[1].filename, 'Reddrop/earthporn - Alpine Ridge (p42)_02.png');
  assert.equal(progressEvents.length, 2);
  assert.equal(store.savedCount, 2);
  assert.deepEqual(store.savedPostIds, ['p42']);

  const folderRes = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_OPEN_FOLDER' }, {}, resolve);
  });
  assert.equal(folderRes.ok, true);
  assert.equal(downloads[2].openedFolder, true);
});

test('service worker parses DASHPlaylist.mpd and merges video + audio via offscreen document', async () => {
  const store = {
    organizeBySubreddit: false,
    showButtonLabel: true,
    saveFullGallery: true,
    savedCount: 0,
    savedPostIds: []
  };
  const downloads = [];
  const offscreenMessages = [];
  let createdOffscreen = 0;
  let onChangedListener = null;
  let messageListener = null;

  const mockChrome = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      async getContexts() {
        return createdOffscreen > 0 ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : [];
      },
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } },
      async sendMessage(msg) {
        offscreenMessages.push(msg);
        if (msg.type === 'REDDROP_OFFSCREEN_MUX') {
          assert.equal(msg.videoCandidates[0], 'https://v.redd.it/clip99/CMAF_1080.mp4');
          assert.equal(msg.audioCandidates[0], 'https://v.redd.it/clip99/CMAF_AUDIO_128.mp4');
          return { ok: true, hasAudio: true, blobUrl: 'blob:chrome-extension://test/muxed-1' };
        }
        return { ok: true };
      }
    },
    offscreen: {
      Reason: { BLOBS: 'BLOBS' },
      async createDocument() { createdOffscreen += 1; }
    },
    storage: {
      local: {
        async get(defaults) { return { ...defaults, ...store }; },
        async set(obj) { Object.assign(store, obj); }
      }
    },
    downloads: {
      onChanged: {
        addListener(fn) { onChangedListener = fn; },
        removeListener() {}
      },
      async download(opts) {
        downloads.push(opts);
        const id = downloads.length;
        setTimeout(() => onChangedListener?.({ id, state: { current: 'complete' } }), 5);
        return id;
      }
    },
    tabs: { async sendMessage() {} }
  };

  const mockFetch = async (url) => {
    if (url.includes('DASHPlaylist.mpd')) {
      return {
        ok: true,
        async text() {
          return `<MPD><Period>
            <AdaptationSet contentType="video" mimeType="video/mp4">
              <Representation height="1080" bandwidth="4000000" codecs="avc1.640028"><BaseURL>CMAF_1080.mp4</BaseURL></Representation>
              <Representation height="480" bandwidth="800000" codecs="avc1.4d401e"><BaseURL>CMAF_480.mp4</BaseURL></Representation>
            </AdaptationSet>
            <AdaptationSet contentType="audio" mimeType="audio/mp4">
              <Representation bandwidth="128000" codecs="mp4a.40.2"><BaseURL>CMAF_AUDIO_128.mp4</BaseURL></Representation>
            </AdaptationSet>
          </Period></MPD>`;
        }
      };
    }
    return { ok: false, status: 404, headers: new Headers() };
  };

  const sandbox = {
    console, URL, Headers, AbortController, setTimeout, clearTimeout,
    chrome: mockChrome, fetch: mockFetch, globalThis: null, self: null,
    importScripts(scriptPath) {
      const abs = path.join(ROOT, scriptPath.replace(/^\//, ''));
      vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8'), context);

  const response = await new Promise((resolve) => {
    messageListener(
      {
        type: 'REDDROP_SAVE_POST',
        post: { id: 'vid99', title: 'Coastal Waves', subreddit: 'nature' },
        images: [{
          kind: 'video',
          dashUrl: 'https://v.redd.it/clip99/DASHPlaylist.mpd',
          candidates: ['https://v.redd.it/clip99/DASH_480.mp4?source=fallback'],
          audioCandidates: ['https://v.redd.it/clip99/DASH_AUDIO_128.mp4'],
          expectAudio: true,
          extHint: 'mp4'
        }]
      },
      { tab: { id: 3 } },
      resolve
    );
  });

  assert.equal(response.ok, true);
  assert.equal(response.saved, 1);
  assert.equal(createdOffscreen, 1);
  assert.equal(downloads[0].url, 'blob:chrome-extension://test/muxed-1');
  assert.equal(downloads[0].filename, 'Reddrop/nature - Coastal Waves (vid99).mp4');
  assert.equal(offscreenMessages.some((m) => m.type === 'REDDROP_OFFSCREEN_REVOKE'), true);
});

test('service worker supports REDDROP_CHECK_DOWNLOADS, REDDROP_OPEN_DASHBOARD, and partial gallery originalIndex', async () => {
  const store = {
    organizeBySubreddit: true,
    showButtonLabel: true,
    saveFullGallery: true,
    savedCount: 0,
    savedPostIds: []
  };
  const downloads = [];
  const createdTabs = [];
  let messageListener = null;

  const mockChrome = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } }
    },
    storage: {
      local: {
        async get(defaults) { return { ...defaults, ...store }; },
        async set(obj) { Object.assign(store, obj); }
      }
    },
    tabs: {
      async create(opts) { createdTabs.push(opts); },
      async sendMessage() {}
    },
    downloads: {
      async search() {
        return [{ filename: '/tmp/Reddrop/Sub/a (id1).jpg', url: 'https://i.redd.it/id1.jpg', state: 'complete', exists: true }];
      },
      async download(opts) {
        downloads.push(opts);
        return downloads.length;
      }
    }
  };

  const sandbox = {
    console, URL, Headers, AbortController, setTimeout, clearTimeout,
    chrome: mockChrome,
    fetch: async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'image/jpeg' }) }),
    globalThis: null,
    self: null,
    importScripts(scriptPath) {
      const abs = path.join(ROOT, scriptPath.replace(/^\//, ''));
      vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8'), context);

  const checkRes = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_CHECK_DOWNLOADS' }, {}, resolve);
  });
  assert.equal(checkRes.ok, true);
  assert.equal(checkRes.items.length, 1);

  const openRes = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_OPEN_DASHBOARD' }, {}, resolve);
  });
  assert.equal(openRes.ok, true);
  assert.equal(createdTabs[0].url, 'chrome-extension://test/src/dashboard/dashboard.html');

  const partialRes = await new Promise((resolve) => {
    messageListener(
      {
        type: 'REDDROP_SAVE_POST',
        post: { id: 'gal9', title: 'Trip', subreddit: 'pics' },
        images: [
          { candidates: ['https://i.redd.it/s3.jpg'], extHint: 'jpg', originalIndex: 2, originalTotal: 4 },
          { candidates: ['https://i.redd.it/s4.jpg'], extHint: 'jpg', originalIndex: 3, originalTotal: 4 }
        ]
      },
      { tab: { id: 1 } },
      resolve
    );
  });
  assert.equal(partialRes.ok, true);
  assert.equal(downloads[0].filename, 'Reddrop/pics/pics - Trip (gal9)_03.jpg');
  assert.equal(downloads[1].filename, 'Reddrop/pics/pics - Trip (gal9)_04.jpg');
});

test('service worker routes REDDROP_FETCH_LISTING through an open Reddit tab to avoid HTTP 403', async () => {
  let messageListener = null;
  const tabMessages = [];
  const openedTabs = [];

  const mockChrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } }
    },
    storage: { local: { async get(d) { return d; }, async set() {} } },
    tabs: {
      async query() { return [{ id: 42 }]; },
      async sendMessage(tabId, msg) {
        tabMessages.push({ tabId, msg });
        return { ok: true, status: 200, data: { data: { children: [{ data: { id: 'ok1' } }], after: '' } } };
      },
      async create(opts) { openedTabs.push(opts); }
    },
    downloads: {}
  };

  const sandbox = {
    console, URL, Headers, AbortController, setTimeout, clearTimeout,
    chrome: mockChrome,
    fetch: async () => ({ ok: false, status: 403, headers: new Headers() }),
    globalThis: null,
    self: null,
    importScripts(scriptPath) {
      const abs = path.join(ROOT, scriptPath.replace(/^\//, ''));
      vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8'), context);

  const res = await new Promise((resolve) => {
    messageListener(
      { type: 'REDDROP_FETCH_LISTING', url: 'https://www.reddit.com/r/pics/hot.json?raw_json=1&limit=25' },
      {},
      resolve
    );
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.source, 'tab');
  assert.equal(tabMessages[0].tabId, 42);
  assert.equal(tabMessages[0].msg.url, '/r/pics/hot.json?raw_json=1&limit=25');

  // Reject arbitrary non-Reddit URLs
  const blocked = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_FETCH_LISTING', url: 'https://evil.example.com/r/pics/hot.json' }, {}, resolve);
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 400);

  // Open Reddit tab helper sanitizes subreddit and user tokens
  const tabOpen = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_OPEN_REDDIT_TAB', subreddit: 'pics/../../bad' }, {}, resolve);
  });
  assert.equal(tabOpen.ok, true);
  assert.equal(openedTabs[0].url, 'https://www.reddit.com/r/picsbad/');

  const userTabOpen = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_OPEN_REDDIT_TAB', kind: 'user', name: 'Sample_User/../../x' }, {}, resolve);
  });
  assert.equal(userTabOpen.ok, true);
  assert.equal(openedTabs[1].url, 'https://www.reddit.com/user/Sample_Userx/submitted/');

  // Allow user profile JSON listings through tab relay
  const userListingRes = await new Promise((resolve) => {
    messageListener(
      { type: 'REDDROP_FETCH_LISTING', url: 'https://www.reddit.com/user/Sample_User/submitted.json?raw_json=1&limit=25&sort=new' },
      {},
      resolve
    );
  });
  assert.equal(userListingRes.ok, true);
  assert.equal(tabMessages[1].msg.url, '/user/Sample_User/submitted.json?raw_json=1&limit=25&sort=new');
});

test('service worker falls back to MAIN-world HTML fetch when .json returns 403 and supports live DOM harvest', async () => {
  let messageListener = null;
  const scriptCalls = [];
  const harvestedCalls = [];

  const mockChrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } }
    },
    storage: { local: { async get(d) { return d; }, async set() {} } },
    scripting: {
      async executeScript(opts) {
        scriptCalls.push(opts);
        if (opts.world === 'MAIN') {
          const [, acceptKind] = opts.args;
          if (acceptKind === 'json') {
            return [{ result: { ok: false, status: 403, format: 'json' } }];
          }
          if (acceptKind === 'html') {
            return [{ result: { ok: true, status: 200, format: 'html', html: '<shreddit-post id="t3_abc1" post-type="image" content-href="https://i.redd.it/a.jpg" permalink="/r/pics/comments/abc1/hi/" post-title="Hi"></shreddit-post>' } }];
          }
        }
        return [{ result: null }];
      }
    },
    tabs: {
      onUpdated: { addListener() {}, removeListener() {} },
      async query() { return [{ id: 88 }]; },
      async create() { return { id: 99 }; },
      async sendMessage(tabId, msg) {
        harvestedCalls.push({ tabId, msg });
        if (msg.type === 'REDDROP_DOM_HARVEST') {
          return { ok: true, posts: [{ post: { id: 'dom1' }, images: [{ kind: 'image', candidates: ['https://i.redd.it/d1.jpg'] }] }], totalNodes: 1 };
        }
        return { ok: false, status: 403 };
      }
    },
    downloads: {}
  };

  const sandbox = {
    console, URL, Headers, AbortController, setTimeout, clearTimeout,
    chrome: mockChrome,
    fetch: async () => ({ ok: false, status: 403, headers: new Headers() }),
    globalThis: null,
    self: null,
    importScripts(scriptPath) {
      const abs = path.join(ROOT, scriptPath.replace(/^\//, ''));
      vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8'), context);

  const htmlRes = await new Promise((resolve) => {
    messageListener({
      type: 'REDDROP_FETCH_LISTING',
      url: 'https://www.reddit.com/r/pics/hot.json?raw_json=1&limit=25',
      htmlPath: '/r/pics/hot/'
    }, {}, resolve);
  });
  assert.equal(htmlRes.ok, true);
  assert.equal(htmlRes.format, 'html');
  assert.equal(htmlRes.source, 'main-html');

  const harvestRes = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_HARVEST_TAB', tabId: 88, scroll: true }, {}, resolve);
  });
  assert.equal(harvestRes.ok, true);
  assert.equal(harvestRes.posts[0].post.id, 'dom1');
  assert.equal(harvestedCalls[0].msg.scroll, true);
});

test('service worker REDDROP_CHECK_DOWNLOADS refreshes exists deltas, tracks in_progress, and drops 0-byte files', async () => {
  let messageListener = null;
  const listeners = new Set();

  const mockChrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } }
    },
    storage: { local: { async get(d) { return d; }, async set() {} } },
    tabs: { async sendMessage() {} },
    downloads: {
      onChanged: {
        addListener(fn) { listeners.add(fn); },
        removeListener(fn) { listeners.delete(fn); }
      },
      async search() {
        setTimeout(() => {
          for (const fn of listeners) {
            fn({ id: 1, exists: { previous: true, current: false } });
          }
        }, 10);
        return [
          { id: 1, filename: '/tmp/Reddrop/deleted (del1).jpg', url: 'https://i.redd.it/del1.jpg', state: 'complete', exists: true, fileSize: 5000 },
          { id: 2, filename: '/tmp/Reddrop/kept (keep2).jpg', url: 'https://i.redd.it/keep2.jpg', state: 'complete', exists: true, fileSize: 8000 },
          { id: 3, filename: '/tmp/Reddrop/empty (zero3).jpg', url: 'https://i.redd.it/zero3.jpg', state: 'complete', exists: true, fileSize: 0 },
          { id: 4, filename: '/tmp/Reddrop/active (act4).jpg', url: 'https://i.redd.it/act4.jpg', state: 'in_progress', exists: true }
        ];
      }
    }
  };

  const sandbox = {
    console, URL, Headers, AbortController, setTimeout, clearTimeout,
    chrome: mockChrome,
    fetch: async () => ({ ok: true, status: 200, headers: new Headers() }),
    globalThis: null,
    self: null,
    importScripts(scriptPath) {
      const abs = path.join(ROOT, scriptPath.replace(/^\//, ''));
      vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8'), context);

  const checkRes = await new Promise((resolve) => {
    messageListener({ type: 'REDDROP_CHECK_DOWNLOADS' }, {}, resolve);
  });
  assert.equal(checkRes.ok, true);
  assert.deepEqual(
    checkRes.items.map((x) => x.filename),
    ['/tmp/Reddrop/kept (keep2).jpg', '/tmp/Reddrop/active (act4).jpg']
  );
});
