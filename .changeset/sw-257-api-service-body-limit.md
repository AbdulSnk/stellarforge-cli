---
'@diginodes/stellarforge-cli': patch
---

Validate the API Service JSON body limit before reading a request body (SW-257):

- The generated `api-service` template's exported `readJsonBody` now rejects a `maxBytes` value that is not a finite positive integer, so `NaN`, `Infinity`, zero, negative, or fractional limits can no longer silently disable the streaming size check.
- Invalid limits fail deterministically before any request data is buffered; the documented 64 KiB default and the existing `400`/`413`/`415` responses are unchanged.
- Add direct-call regression tests covering invalid and boundary limits.
