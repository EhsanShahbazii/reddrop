# Architecture Overview

Reddrop is a zero-dependency Chromium **Manifest V3** extension designed for reliability, privacy, and crisp original-quality media downloads directly inside the browser.

## System Flow

```text
Reddit Tab (www.reddit.com / sh.reddit.com / old.reddit.com)
  └─ src/content/content.js
       ├─ Observes feed mutations (MutationObserver + rAF batching)
       ├─ Injects Save + Select controls inside shreddit-post Shadow DOM
       ├─ Guards click/pointer events in window capture phase (composedPath)
       ├─ Lazily fetches <permalink>.json?raw_json=1 only on click
       └─ Sends REDDROP_SAVE_POST ───────────────┐
                                                 ▼
                              src/background/service-worker.js
                                ├─ Image path: HEAD / Range GET probe
                                │   ├─ MIME-accurate extension detection
                                │   ├─ i.redd.it raw -> signed preview fallback
                                │   └─ chrome.downloads.download()
                                └─ Video path: DASHPlaylist.mpd parser
                                    └─ src/offscreen/offscreen.js
                                         ├─ Fetches video & audio MP4 tracks
                                         ├─ src/lib/mp4-remuxer.js (pure JS)
                                         │   └─ Progressive fast-start MP4 blob
                                         └─ Returns blob: URL for download
                                              └─ Revokes URL on download complete
```

## Module Responsibilities

### 1. Media Resolver (`src/lib/media-resolver.js`)
Pure, side-effect-free logic shared between the content script, service worker, and Node test suite:
- HTML entity decoding and MIME/URL extension normalization
- Highest-quality candidate generation (`preview.redd.it` → `i.redd.it`, including Reddit's `-v0-<mediaId>` naming pattern, while retaining signed preview URLs intact to avoid HTTP 403)
- Recursive crosspost unwrapping (`crosspost_parent_list`)
- Ordered gallery extraction (`gallery_data.items` + `media_metadata`) supporting mixed image, animated GIF, and `RedditVideo` entries
- DASH MPD XML parsing favoring universal H.264 (`avc1`) video and highest-bitrate AAC (`mp4a`) audio
- Cross-platform filename sanitization (Unicode-safe, Windows reserved names protected)

### 2. MP4 Remuxer (`src/lib/mp4-remuxer.js`)
Reddit hosts `v.redd.it` video and audio as separate DASH/CMAF streams. Instead of shipping WebAssembly FFmpeg binaries or routing user downloads through an external server, Reddrop remuxes both tracks natively in JavaScript:
- Parses both **fragmented MP4** (`moof`/`traf`/`tfhd`/`tfdt`/`trun` + `mvex`/`trex`) and **progressive MP4** (`stts`/`stsz`/`stsc`/`stco`/`co64`/`stss`/`ctts`) inputs
- Preserves original `stsd` sample descriptions losslessly (`avcC`, `esds`, `pasp`, `colr`) and `tkhd` rotation matrices for upright vertical video playback
- Writes 0.5s chronological interleaved chunks in a standard fast-start progressive layout (`ftyp` + `moov` + `mdat`) with `stco` (or `co64` above 4 GiB)
- Avoids argument spreading on sample arrays to handle long videos safely without call-stack overflows

### 3. Service Worker (`src/background/service-worker.js`)
- Stateless across restarts (all preferences and download statistics live in `chrome.storage.local`)
- Probes image candidates (`HEAD`, falling back to `GET Range: bytes=0-0` on `405`/`403`) so broken URLs never pollute Chrome's downloads list
- Coordinates single-instance `chrome.offscreen` creation with a concurrency promise lock
- Tracks up to 5,000 recently saved post IDs for subtle in-feed **Saved** indicators and optional history deduplication

### 4. Content Script (`src/content/content.js`)
- Batch-processes posts inside `requestAnimationFrame` with optional `scheduler.yield()` to keep infinite scrolling smooth
- Injects encapsulated stylesheets directly into open `shreddit-post` shadow roots
- Uses a `window`-level capture-phase event guard inspecting `event.composedPath()` to stop Reddit's SPA router and full-post overlay links from swallowing clicks on **Save** or **Select**
- Maintains snapshot metadata for selected posts so batch downloads succeed even after Reddit virtualizes off-screen nodes

## Permission Boundaries

| Permission | Purpose |
|------------|---------|
| `downloads` | Save files directly to `Downloads/Reddrop/` and open the Downloads folder |
| `storage` | Persist user preferences, total count, and saved post IDs locally |
| `offscreen` | Run local MP4 remuxing and create temporary `blob:` URLs for video downloads |
| `scripting` | Run `MAIN`-world same-origin Reddit listing fetches and inject the content script on open Reddit tabs |
| Scoped `host_permissions` | Access Reddit pages, Reddit media CDNs (`i.redd.it`, `preview.redd.it`, `external-preview.redd.it`, `v.redd.it`), and `i.imgur.com` |
| `optional_host_permissions` | Requested per origin only when the user enables and tests/triggers the optional Telegram Bot Bridge |
