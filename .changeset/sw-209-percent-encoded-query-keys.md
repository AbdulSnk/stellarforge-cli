---
'@diginodes/stellarforge-cli': patch
---

Redact credentials embedded in percent-encoded URL query parameter keys (SW-209):
- Decode query parameter keys safely before testing against the sensitive key allowlist to catch both literal and percent-encoded forms (e.g., `access%5Ftoken`, `%61pi_key`).
- Handle malformed percent-encoding gracefully with try-catch; fallback to original key if decoding fails.
- Preserve original key spelling in redacted output for readability and compatibility.
- Add comprehensive test coverage for encoded underscores, letters, mixed encoding, duplicate keys, malformed escapes, and non-sensitive keys.
