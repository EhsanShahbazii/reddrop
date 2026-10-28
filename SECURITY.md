# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| `1.x` | Yes |

## Reporting a Vulnerability

If you discover a security vulnerability in **Reddrop**, please **do not** open a public issue with exploit details.

Instead, report it privately via GitHub Security Advisories (`Security` → `Report a vulnerability`) on the repository:
https://github.com/EhsanShahbazii/reddrop/security/advisories/new

Please include:

- A concise description of the issue and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected Chrome version and Reddrop version

You can expect an acknowledgment within 72 hours and a fix or mitigation plan as quickly as possible.

## Security Design

- Strict Manifest V3 Content Security Policy (zero `eval()`, zero `new Function()`, zero inline scripts)
- No remote code execution, no analytics, and no third-party servers
- Minimal permissions (`downloads`, `storage`, `offscreen`) and explicitly scoped `host_permissions`
- Safe filename sanitization preventing path traversal and Windows reserved filenames
