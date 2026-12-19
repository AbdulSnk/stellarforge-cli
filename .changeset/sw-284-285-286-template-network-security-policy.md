---
'@diginodes/stellarforge-cli': patch
---

Harden API Service and Full Stack template configuration boundaries (SW-284, SW-285, SW-286):

- The generated `api-service` template now requires HTTPS for non-loopback CORS origins while allowing plain HTTP only for explicit loopback hosts (`localhost`, `127.0.0.1`, and `[::1]`), and keeps exact-origin matching, wildcard rejection, and credential/path/query/fragment rejection unchanged.
- The `api-service` network contract now supports only `TESTNET` (default) and `LOCAL` identifiers, selects matching Horizon and Soroban RPC defaults, rejects unsupported or mismatched network/endpoint combinations, and documents the no-signing passphrase policy. No network calls occur during configuration loading.
- Both templates document that its unauthenticated starter endpoints require authentication, rate limiting, TLS termination, and logging review before public exposure, and that CORS is not an authorization boundary. `API_HOST` and the new `BACKEND_HOST` setting remain configurable with loopback defaults and emit a startup warning without echoing the configured host when binding beyond loopback.
