# Changelog

All notable changes to **Reddrop** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
