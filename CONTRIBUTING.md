# Contributing to Reddrop

Thank you for your interest in contributing to **Reddrop**! Every bug report, test case, documentation fix, and pull request helps keep the extension fast, private, and reliable.

## Principles

- **Zero runtime dependencies**: Everything runs natively inside Chromium Manifest V3 with no bundler or external CDN calls.
- **Minimal permissions**: Never add broad host permissions like `<all_urls>` or unnecessary Chrome APIs.
- **Privacy first**: No telemetry, no analytics, no cookie extraction, and no external proxy servers.
- **Verified changes**: All media parsing and remuxing changes must pass automated tests.

## Development Setup

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/EhsanShahbazii/reddrop.git
   cd reddrop
   ```
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the repository root.
3. Make your changes and click the refresh icon on the extension card in `chrome://extensions`.

## Commands

| Command | Description |
|---------|-------------|
| `npm run validate` | Validates Manifest V3, icon dimensions, CSP rules, and JS syntax |
| `npm test` | Runs all unit and integration tests (including FFmpeg MP4 verification) |
| `npm run check` | Runs `validate` and `test` together |
| `npm run build` | Packages a clean release archive into `dist/reddrop-v<version>.zip` |
| `npm run icons` | Regenerates PNG icons from `scripts/generate-icons.py` |

## Commit Conventions

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` new user-facing capability
- `fix:` bug fix
- `perf:` performance improvement
- `refactor:` code cleanup without behavior change
- `test:` test additions or fixes
- `docs:` documentation updates
- `ci:` workflow or tooling updates
- `chore:` repository maintenance
