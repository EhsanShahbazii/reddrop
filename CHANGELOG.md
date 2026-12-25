# Changelog

All notable changes to **Reddrop** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.5.1] - 2026-12-26

### Added
- **Collect Only (DB) mode** — New button in the Bulk Dashboard sends discovered post metadata & direct media URLs to `ingest.php` (`action: "collect"`) without downloading locally or uploading to Telegram yet. Deduplicates automatically against all posted, queued, and cataloged IDs (`include_catalog: true`).

## [1.5.0] - 2026-12-22

### Added
- **Deep crawl post authors** — New toggle in the Bulk Dashboard discovers every unique post author while scanning a subreddit (including authors of already-saved posts) and automatically crawls each author's `/user/<author>/submitted/` profile recursively to gather far more media posts without typing usernames manually.
- Optional **Only posts in this subreddit** filter when deep-crawling authors (off by default to collect all media from each author).
- Reuses a single browser tab during live-tab author crawling (`reuseTabId`) instead of opening dozens of tabs, and raises the post limit to `5,000`.

## [1.4.2] - 2026-12-22

### Added
- **User profile bulk downloads** — Paste any Reddit user profile (`https://www.reddit.com/user/<name>/`, `https://www.reddit.com/u/<name>/`, or `u/<name>`) in the Bulk Dashboard to collect their submitted images, galleries, videos, and GIFs in both local folder and Telegram Bot Bridge modes.
- Supports `Auto-cycle all` across user feeds (`New → Hot → Top (All Time → Today)`) and `MAIN`-world JSON / HTML / live-tab scroll harvesting on `/user/<name>/submitted/`.

## [1.4.1] - 2026-12-21

### Added
- **Auto-cycle all feeds** — One toggle automatically sweeps `Hot → New → Top (Today, This Week, This Month, This Year, All Time) → Rising` until the requested count of brand-new posts is reached (works in both local folder and Telegram Bot Bridge modes), with `limit` raised to `2,000`.
- **Automatic Telegram duplicate sync** — Before collecting in Telegram mode, the dashboard fetches already-uploaded post IDs from `ingest.php` (`action: "get_posted_ids"`) and skips them right in the browser so only brand-new posts count toward your target and get queued.

## [1.4.0] - 2026-12-21

### Added
- **Telegram Bot Bridge in Bulk Dashboard** — Added an optional collapsible `Telegram Bot Bridge` card and `Send to Telegram Bot` button in the dashboard. Reuses the exact same authenticated Reddit tab / HTML / live-scroll collection pipeline to push images, galleries, and GIFs securely (via `X-Reddrop-Token` and `optional_host_permissions` requested per origin on click) to a self-hosted `reddrop-bot` `ingest.php` endpoint.

## [1.3.3] - 2026-12-21

### Changed & Fixed
- **Strict folder-based duplicate detection** — When a download folder is linked via `Link Folder`, Reddrop now treats the live directory listing on disk as the **sole source of truth** (ignoring stale Chrome download history). Files currently in the folder are always skipped; deleting a file from the folder immediately allows re-downloading it on the next run.
- **Preserved click gesture for folder permission** — Moved `scanLinkedFolder(..., true)` ahead of `await savePrefs()` inside `startBulkDownload()` so Chrome's `requestPermission()` prompt always receives the active user gesture.
- **Ignored partial/system files during folder scans** — `scanDirectoryRecursively()` now skips `.crdownload`, `.part`, `.tmp`, `.DS_Store`, `Thumbs.db`, and `desktop.ini`.
- **Refreshed fallback Chrome Downloads check** — When no folder is linked, `REDDROP_CHECK_DOWNLOADS` now runs a two-pass `chrome.downloads.search({ limit: 0 })` with an `onChanged` listener to capture fresh `exists` updates, ignores 0-byte completed files, and tracks `in_progress` items so overlapping downloads are not duplicated.
- **Waited for downloads to finish writing to disk** — `handleSavePost()` now awaits `waitForDownloadComplete()` for images and direct videos so files exist cleanly on disk (not `.crdownload`) as soon as each post finishes saving.
- **Cleaner duplicate suffix matching** — Added `NFC` normalization and stripping of trailing Finder ` copy` / ` copy 2` suffixes alongside Chrome's ` (1)` suffix in `extractPostIdAndIndexFromFilename()`.
- **Clearer folder mode indicator** — Highlighted the folder card when unlinked so users know to select `Downloads/Reddrop` once for exact, zero-cache disk detection.

## [1.3.2] - 2026-12-21

### Fixed
- **Eliminated duplicate `_01` + `_02` downloads of the same image** — Reddit renders both a blurred background copy / `-v0-` slug preview and the foreground copy inside `<shreddit-post>`. `resolveFromDomFallback()` now canonicalizes Reddit media IDs (stripping `-v0-` slugs and normalizing extensions), prioritizes non-blurred URLs, and deduplicates resolved primary candidate URLs. Added a final resolved-URL dedupe guard in `service-worker.js`, and filtered out `role="presentation"` / `aria-hidden="true"` / `blur=` / background `<img>` elements in both `parseShredditHtmlPosts()` and `content.js`.
- **Fixed `author-id` (`t2_...`) leaking into filenames as post ID** — Changed `extractXmlAttr()` in `src/lib/dedupe.js` from `\b` to `(?:^|\s)` so `id` never matches `author-id` or `subreddit-id`, and prioritized permalink post IDs (`t3_...`) over non-post identifiers in both `dedupe.js` and `content.js`.

## [1.3.1] - 2026-12-21

### Fixed
- **Shreddit HTML pagination loop** — Fixed `extractMorePostsCursor()` matching unrelated `cursor="..."` attributes instead of the actual `community-more-posts` `src` URL. Reddrop now preserves Reddit's exact `nextUrl`, tracks `seenHtmlUrls` / `seenCursors`, remembers `preferHtml` to avoid redundant 403 `.json` probes on pages 2+, and automatically hands off to **Live Tab Scroll Mode** if pagination stalls or repeats.
- **More accurate gallery duplicate detection** — A previous single-photo record no longer falsely blocks a full multi-slide gallery unless the post is explicitly in the history ledger (`Also skip deleted history IDs`). Duplicate log entries now state the exact matched reason (existing file, slide index, URL match, or history ledger).
- Support for single-quoted HTML attributes in `parseShredditHtmlPosts()`.

## [1.3.0] - 2026-12-21

### Fixed
- **Eliminated HTTP 403 dead-end in Bulk Subreddit Dashboard** — Reddit blocks unauthenticated `.json` endpoints (and sometimes isolated-world fetches) with `HTTP 403`. Added a 3-stage automatic fallback pipeline:
  1. `MAIN`-world same-origin `.json` fetch via `chrome.scripting.executeScript({ world: 'MAIN' })`.
  2. `MAIN`-world Shreddit HTML feed fetch (`/r/<sub>/<sort>/` and `/svc/shreddit/community-more-posts/<sort>/`) parsed with `parseShredditHtmlPosts()`.
  3. Automatic **Live Tab Auto-Scroll DOM Harvester** (`REDDROP_PREPARE_HARVEST_TAB` / `REDDROP_HARVEST_TAB` / `REDDROP_DOM_HARVEST`) that reads `<shreddit-post>` elements directly from the real visible Reddit tab and scrolls smoothly to load more posts — immune to `.json` API blocks.
- Auto-waits cleanly on Reddit 18+ confirmation or login gates and resumes automatically once posts render.
- Auto-injects the content script on pre-existing Reddit tabs (`__reddropContentLoaded` idempotent guard) so users never need to manually refresh after reloading the extension.

## [1.2.0] - 2026-12-21

### Added
- **macOS Liquid Glass UI** (`src/styles/liquid-glass.css`) for the extension popup and Bulk Dashboard — optical tokens, translucent frosted layering, ambient mesh backdrop, specular rim highlights, squircle corners (`corner-shape: squircle`), Glisse-inspired segmented `Sort` control, and glossy macOS switches, inspired by [0kzh/glisse](https://github.com/0kzh/glisse) (MIT).
- Subtle Liquid Glass frosted finish on the floating batch bar and toast notifications while preserving native Reddit-style **Save** / **Select** pills in the feed.
- One-click **Open Reddit Tab** recovery banner inside the Dashboard when Reddit returns `HTTP 403`.

### Fixed
- **Dashboard HTTP 403 error on subreddit listings** — Reddit's edge WAF blocks `.json` requests sent from non-Reddit origins (`chrome-extension://`). Added a strict, same-origin listing fetch bridge (`REDDROP_FETCH_LISTING` → `REDDROP_TAB_FETCH_JSON`) that queries through an already-open Reddit tab session (`credentials: 'same-origin'`), falling back cleanly to `www.reddit.com` / `old.reddit.com` direct fetch when no tab is open.

## [1.1.0] - 2026-12-21

### Added
- **Bulk Subreddit Dashboard** (`src/dashboard/`) accessible directly from the popup (**Open Bulk Dashboard**).
- Accepts any subreddit URL or name (e.g., `https://www.reddit.com/r/photography/`, `r/photography`, `photography`) with sort (`Hot`, `New`, `Top`, `Rising`), time range, and configurable post count (`1–500` with quick-select pills).
- Granular media-type filters for **Images**, **Galleries**, **Videos**, and **GIFs**, plus **Pause / Resume / Stop** controls, automatic HTTP `429` retry backoff, live progress bar, and activity log.
- **3-layer folder-aware duplicate protection** (`src/lib/dedupe.js` & `src/lib/handle-store.js`):
  1. Recursive disk scan via the File System Access API (`Link Folder` persisted in IndexedDB) so even manually moved or copied files are detected.
  2. Automatic `chrome.downloads.search({ state: 'complete', exists: true })` scan matching both post IDs and normalized media URLs.
  3. Optional history-ledger toggle (`Also skip deleted posts from history`, off by default so deleted files can be re-downloaded cleanly).
- Partial gallery deduplication preserving exact original slide numbering (`originalIndex` / `originalTotal`, e.g., skipping `_01`/`_02` and saving `_03`/`_04`).
- Expanded saved post ID ledger capacity (`5,000` IDs) in `src/background/service-worker.js`.

## [1.0.0] - 2026-12-21

### Added
- Original-quality single-image downloads (`i.redd.it` raw file upgrade with intact signed `preview.redd.it` fallback).
- Ordered multi-image and mixed-media gallery extraction via lazy `<permalink>.json?raw_json=1` lookup.
- Crosspost unwrapping (`crosspost_parent_list`), inline self-post image detection, animated GIF preservation, and direct external image links (`i.imgur.com`, `.gifv` → `.gif`).
- Pure JavaScript ISO BMFF MP4 remuxer (`src/lib/mp4-remuxer.js`) supporting both fragmented DASH/CMAF and progressive MP4 inputs, preserving B-frames (`ctts`), keyframes (`stss`), rotation matrices, and AAC audio sync.
- DASH MPD manifest parser prioritizing highest-resolution H.264 (`avc1`) video and highest-bitrate AAC (`mp4a`) audio.
- Manifest V3 offscreen document (`src/offscreen/`) for local video + audio muxing and `blob:` URL lifecycle management.
- Multi-post selection toggle beside every **Save** button with a floating batch download bar (`Download All` / `Clear`), resilient snapshot state across scroll virtualization, and partial-failure retry retention.
- Capture-phase `window` event guard with `composedPath()` and elevated stacking context so buttons never accidentally open Reddit posts.
- Support for modern Shreddit (`www.reddit.com` / `sh.reddit.com` open Shadow DOM) and Classic Reddit (`old.reddit.com`).
- Sleek popup UI with automatic light/dark color scheme, total download counter, toggles for label visibility / full galleries / subreddit folders, and one-click Downloads folder access.
- Automated static validator (`npm run validate`), release packager (`npm run build`), GitHub Actions CI workflow, and comprehensive unit + FFmpeg integration tests.

### Security
- Minimal Manifest V3 permissions (`downloads`, `storage`, `offscreen`) with strictly scoped `host_permissions` and zero external backend servers.
- Zero cookie extraction, zero tracking, and zero inline scripts.
