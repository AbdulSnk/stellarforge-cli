---
'@diginodes/stellarforge-cli': patch
---

Make Full Stack HEAD responses match their corresponding GET responses (SW-391):

- Dispatch HEAD requests through matching GET route handlers while preserving status and representation headers and omitting the response body.
- Preserve the documented 405 response for unsupported methods and 404 response for unmapped routes.
