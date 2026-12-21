# Privacy Policy

**Effective Date:** December 21, 2026

**Reddrop** is designed to operate completely locally inside your browser.

## Data Collection

- Reddrop does **not** collect, transmit, sell, or share any personal data.
- Reddrop does **not** use analytics, telemetry, crash reporters, or third-party tracking scripts.
- Reddrop does **not** read or export browser cookies, browsing history, or Reddit account credentials.
- Reddrop does **not** communicate with any developer-controlled server.
- If you explicitly configure the optional **Telegram Bot Bridge** in the Bulk Dashboard and click **Test Connection** or **Send to Telegram Bot**, Reddrop requests per-origin host permission (`optional_host_permissions`) and sends only the collected post metadata and public media URLs directly to **your own** configured `ingest.php` endpoint.

## Local Storage

The extension stores only the following data locally via `chrome.storage.local`:

- Your UI preferences (label visibility, full gallery toggle, subreddit folder organization, dashboard filters)
- Optional **Telegram Bot Bridge** settings you enter manually (ingest URL, ingest token, and Telegram user ID) — stored strictly in local browser storage and never transmitted unless you trigger a test or send
- A numeric counter of downloaded files
- Up to 5,000 recently saved Reddit post IDs to display the **Saved** indicator in your feed and support optional history deduplication

## Network Requests

All standard network requests go strictly between your browser and Reddit / its media hosts (or the direct image URL you click to save) to resolve highest-quality media and verify file availability before saving. When you explicitly use the optional Telegram Bot Bridge, requests also go directly to the endpoint URL you configured.

## Contact

For privacy questions, please open an issue at:
https://github.com/EhsanShahbazii/reddrop/issues
