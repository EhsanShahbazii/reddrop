<p align="center">
  <img src="assets/banner.png" alt="Reddrop — Original-quality Reddit images, galleries & videos with audio" width="100%">
</p>

<h1 align="center">Reddrop</h1>

<p align="center">
  <strong>Zero-dependency Manifest V3 Chrome extension for saving original-quality Reddit images, full galleries, and videos with audio — in one click or batch mode.</strong>
</p>

<p align="center">
  <a href="https://github.com/EhsanShahbazii/reddrop/releases/latest"><img src="https://img.shields.io/github/v/release/EhsanShahbazii/reddrop?style=flat-square&color=e03a2e&label=release" alt="Latest Release"></a>
  <a href="https://github.com/EhsanShahbazii/reddrop/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/EhsanShahbazii/reddrop/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status"></a>
  <img src="https://img.shields.io/badge/Manifest-V3-0d1117?style=flat-square" alt="Manifest V3">
  <img src="https://img.shields.io/badge/dependencies-0-16a34a?style=flat-square" alt="Zero Dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/EhsanShahbazii/reddrop?style=flat-square&color=57606a" alt="MIT License"></a>
</p>

---

## Why Reddrop?

Reddit feeds compress images into downscaled `preview.redd.it` thumbnails and split `v.redd.it` videos into silent MP4 streams separated from their audio tracks. Most downloaders force you to copy links into ad-heavy websites or rely on external backend servers.

**Reddrop** runs 100% locally inside your browser:

- **Original-quality images** — Automatically upgrades `preview.redd.it` thumbnails (including `-v0-<id>` URLs) to uncompressed `i.redd.it` originals while preserving signed URLs as fallbacks.
- **Full gallery support** — Lazily resolves `gallery_data` and `media_metadata` in exact slide order, including mixed image, animated GIF, and video galleries.
- **Videos with audio (no backend, no WASM)** — Includes a pure JavaScript ISO BMFF MP4 remuxer that parses DASH/CMAF manifests and merges H.264 video + AAC audio directly into a standard progressive `.mp4` that plays everywhere (QuickTime, iOS Photos, Android, Windows, VLC, Telegram).
- **Multi-post batch selection** — Pick multiple image, gallery, and video posts using the circular toggle beside **Save**, then click **Download All** in the floating action bar.
- **Bulk subreddit dashboard** — Open the full dashboard tab, paste any subreddit URL, pick the post count and media types (images, galleries, videos, GIFs), and download cleanly with pause/resume/stop controls.
- **macOS Liquid Glass dashboard & popup** — Translucent frosted glass UI inspired by [0kzh/glisse](https://github.com/0kzh/glisse) (segmented controls, specular rims, squircle corners, macOS switches, light/dark modes) paired with clean Reddit-native in-feed controls.
- **Browser-session Reddit listing bridge** — Bulk downloads route requests through an open Reddit tab using a 3-stage pipeline (`MAIN`-world `.json` → Shreddit HTML → live-tab auto-scroll DOM harvesting) to avoid `HTTP 403` blocks from Reddit's edge WAF.
- **Exact folder-based duplicate protection** — Link your local `Downloads/Reddrop` folder once (via the File System Access API) to use the live directory listing on disk as the sole source of truth: existing files are always skipped, and deleting a file lets you re-download it immediately. Chrome Downloads (`exists` + `in_progress` refresh) serves as a fallback when unlinked.
- **Optional Telegram Bot Bridge** — Push collected image, gallery, and GIF batches from your authenticated Reddit tab to a self-hosted [reddrop-bot](https://github.com/EhsanShahbazii/reddrop-bot) `ingest.php` endpoint on click (requires explicit per-origin host permission).
- **Crossposts & inline media** — Recursively unwraps `crosspost_parent_list`, extracts inline self-post images, converts `i.imgur.com/*.gifv` to `.gif`, and supports direct external image links.
- **Native-feeling UI** — Sits cleanly inside both modern Reddit (`www.reddit.com` / `sh.reddit.com` open Shadow DOM) and Classic Reddit (`old.reddit.com`), adapting automatically to light and dark modes.
- **Private & zero-tracking** — Zero cookies read, zero analytics, zero external servers, zero inline scripts.

---

## Preview

| Feed Controls & Batch Bar | Extension Popup |
| :---: | :---: |
| <img src="assets/screenshot-feed.png" alt="Reddrop Save and Select buttons with floating batch download bar" width="460"> | <img src="assets/screenshot-popup.png" alt="Reddrop popup interface" width="260"> |

<p align="center">
  <img src="assets/screenshot-dashboard.png" alt="Reddrop Bulk Subreddit Dashboard" width="100%">
</p>

*Buttons only appear on posts with downloadable media. Text-only and promoted posts stay completely clean.*

---

## Installation

### Option 1 — From GitHub Releases (Recommended)

1. Download the latest `reddrop-v*.zip` from the [Latest Release](https://github.com/EhsanShahbazii/reddrop/releases/latest) page.
2. Unzip the archive into a permanent folder.
3. Open `chrome://extensions` (works in Chrome, Brave, Edge, Arc, and Vivaldi).
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** and select the extracted folder.
6. Pin **Reddrop** from the toolbar extensions menu for quick access to settings and your Downloads folder.

### Option 2 — From Source

```bash
git clone https://github.com/EhsanShahbazii/reddrop.git
cd reddrop
npm run check
```

Then load the repository root directly via `chrome://extensions` → **Load unpacked**.

---

## Usage

### Single Post Download
1. Browse Reddit (`www.reddit.com`, `sh.reddit.com`, or `old.reddit.com`).
2. Click **Save** at the bottom of any image, gallery, or video post.
   - Galleries display the item count (e.g., **Save 4**).
   - Files save directly into `Downloads/Reddrop/` with sanitized titles and MIME-accurate extensions.

### Batch Download
1. Click the small circle next to **Save** on any number of posts (images, galleries, and videos can be mixed freely).
2. Use the floating bottom bar to click **Download All** (or **Clear** to reset).
3. Progress updates live; if any individual post fails, only the failed posts remain selected for one-click retry.

### Bulk Subreddit Dashboard
1. Click the **Reddrop** toolbar icon and choose **Open Bulk Dashboard**.
2. Paste a subreddit URL or name (such as `https://www.reddit.com/r/photography/` or `r/earthporn`).
3. Choose the **Sort** order, target **Posts to Download** (`1–500`), and toggle the **Media Types** you want (**Images**, **Galleries**, **Videos**, **GIFs**).
4. *(Recommended)* Click **Link Folder** once and select `Downloads/Reddrop` so Reddrop can scan all existing subfolders recursively and skip any files already on disk (even manually copied files). Chrome's existing download history (`exists: true`) is also checked automatically even without linking a folder.
5. Click **Start Bulk Download** and track progress live — partial galleries download only the missing slides with their original numbering preserved.

### Popup Settings
- **Show “Save” label** — Toggle between pill label (`Save`) and compact icon-only button.
- **Save full galleries** — Save every slide in multi-media posts or only the currently visible slide.
- **Sort by subreddit** — Save flat into `Downloads/Reddrop/` or organize into `Downloads/Reddrop/<subreddit>/`.
- **Open Downloads Folder** — Jump straight to your saved files in one click.

---

## Architecture

Reddrop is built with **zero runtime dependencies** and **no build step**:

```text
manifest.json                 Manifest V3 definition (scoped permissions)
icons/                        Generated anti-aliased PNG icons (16/48/128)
src/
  styles/
    liquid-glass.css          macOS Liquid Glass tokens & primitives (inspired by 0kzh/glisse)
  lib/
    media-resolver.js         URL normalization, JSON/gallery/crosspost/DASH parser
    mp4-remuxer.js            Pure-JS ISO BMFF MP4 remuxer (fMP4 + progressive)
    dedupe.js                 Subreddit parser, media filters, and 3-layer deduplication
    handle-store.js           IndexedDB persistence for linked directory handles
  dashboard/
    dashboard.html / .css / .js  Full bulk subreddit downloader & duplicate scanner tab
  background/
    service-worker.js         Candidate probing, downloads, offscreen orchestration
  offscreen/
    offscreen.html / .js      Local video + audio muxing & blob URL lifecycle
  content/
    content.js / .css         Shadow DOM injection, event shielding, batch bar UI
  popup/
    popup.html / .css / .js   Auto light/dark popup settings & stats card
scripts/
  validate.mjs                Manifest, CSP, icon, and syntax validator
  package.mjs                 Release ZIP builder -> dist/reddrop-v*.zip
  generate-icons.py           Pure Python stdlib icon generator
tests/                        Node test runner + FFmpeg/ffprobe binary verification
docs/                         ARCHITECTURE.md and PRIVACY.md
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for deep technical details on the remuxer, candidate probing, and Shadow DOM capture-phase event guard.

---

## Permissions & Privacy

| Permission | Reason |
|------------|--------|
| `downloads` | Save downloaded images/videos and open the default Downloads folder |
| `storage` | Store preferences, download count, and up to 5,000 saved post IDs locally |
| `offscreen` | Run local MP4 remuxing and create temporary `blob:` URLs for video + audio merges |
| `scripting` | Execute same-origin Reddit listing fetches inside an open Reddit tab's `MAIN` world and re-inject the content script on pre-existing tabs |
| `host_permissions` | Strictly scoped to Reddit domains, Reddit media CDNs (`i.redd.it`, `preview.redd.it`, `external-preview.redd.it`, `v.redd.it`), and `i.imgur.com` |
| `optional_host_permissions` | Requested per origin only if you configure the optional Telegram Bot Bridge and click **Test Connection** or **Send to Telegram Bot** |

Read the full [Privacy Policy](docs/PRIVACY.md).

---

## Development & Testing

Requirements: **Node.js >= 20** (optional: **FFmpeg** for binary MP4 verification tests, **Python 3** to regenerate icons).

```bash
npm run validate   # Validate manifest, icons, CSP rules, and JS syntax
npm test           # Run unit, service worker, and FFmpeg MP4 remux tests
npm run check      # Run both validation and tests
npm run build      # Create dist/reddrop-v<version>.zip
npm run icons      # Regenerate PNG icons
```

---

## Roadmap

- [ ] Keyboard shortcut to save the focused post
- [ ] Optional custom filename templates (`{subreddit}`, `{author}`, `{date}`, `{id}`)
- [ ] Optional video quality selector (`1080p` / `720p` / `480p`)
- [ ] Firefox Manifest V3 port

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and follow our [Code of Conduct](CODE_OF_CONDUCT.md). Security vulnerabilities should be reported privately per [SECURITY.md](SECURITY.md).

## Credits & License

Glass optical design tokens inspired by [0kzh/glisse](https://github.com/0kzh/glisse) (MIT). Released under the [MIT License](LICENSE). © 2026 Ehsan Shahbazi.
