# {{projectName}}

Minimal StellarForge API service starter for backend services that need clear Stellar integration boundaries without premature SDK coupling.

## Requirements

- Node.js 22.13 or newer

The starter has no runtime dependencies. It uses Node's built-in HTTP server and test runner, so there is no separate install step; `npm start`, `npm run check`, and `npm test` run directly. On Windows, copy the example file with `copy .env.example .env`.

## Start

```bash
npm start
```

By default the service listens on `http://127.0.0.1:3000` and uses Stellar Testnet public endpoint configuration.

### Port already in use (EADDRINUSE)

If the configured port is already in use, startup fails with a raw Node error such as:

```text
Error: listen EADDRINUSE: address already in use 127.0.0.1:3000
```

That message is printed by the operating system, not by the service. The port shown in the error matches `API_PORT` (or the `3000` default when it is not set), and the bind address matches `API_HOST`.

Resolve it safely by either changing the port or stopping only a process you recognize as your own:

1. Change the port:
   - set `API_PORT=3100` in the environment, or in `.env` (`API_PORT=3100`) together with `node --env-file=.env src/start.js`;
   - `API_HOST` is the interface to bind, not the port — it selects the local interface the server listens on;
   - the port must be an integer between 1 and 65535 — an invalid `API_PORT` is rejected at startup before the listener is created, so a bad value can never be mistaken for "port in use";
2. Or find and stop only the process you recognize as your own previous instance:
   - Windows: `netstat -ano | findstr :3000` shows the owning PID; stop it with `taskkill /PID <pid> /T`;
   - macOS/Linux: `lsof -i :3000` shows the owning process; stop it with `kill <pid>`;
   - inspect what the process actually is first — handle only the one you started yourself, for example an earlier instance of this service;
   - never kill arbitrary processes that happen to hold the port; prefer the owning PID you found above (`taskkill /PID <pid>` or `kill <pid>`) and avoid killing by process name, broad `pkill` matching, or SIGKILL-style forced termination.

The service never hops ports automatically; it always binds exactly the configured address and port, so collisions stay visible instead of hiding on a random port.

### Graceful shutdown

The service drains active requests on `SIGINT` and `SIGTERM`; Windows also uses `SIGBREAK`. Shutdown stops accepting new connections, closes idle connections, and allows active requests up to 10 seconds to finish. At the deadline, remaining connections are force-closed and the process exits once. Signal listeners are removed when shutdown begins.

Available routes:

- `GET /health` – liveness probe; always answers locally in bounded time, with no configuration values, no initialization state, and no Stellar calls. Not for routing traffic. Responds `200 {"status":"ok"}`;
- `GET /ready` – readiness probe; answers `200 {"status":"ready"}` once required initialization (configuration and boundary setup) completes, and `503 {"status":"unavailable"}` while initializing or after a failure. The body never carries configuration values or internal error details;
- `GET /stellar/network` – configured public Horizon and RPC endpoints (only while readiness is `ready`).

### Health checks

The service exposes two probes with different contracts:

- `GET /health` (liveness) is synchronous, dependency-free, and answers within a bounded time even while initialization is stuck or failing. It exists so a process supervisor can distinguish "process is wedged" from "process is alive but not ready"; it is not a statement about configuration, network reachability, or Stellar services.
- `GET /ready` (readiness) reports whether the required initialization completed. Initialization is bounded by `INITIALIZATION_TIMEOUT_MS` (1 second by default, injectable in `createRequestHandler` options); a timed-out or failed initialization reports `503` with a generic body. An initialization failure never appears in response bodies – operators see one generic startup log line instead.

Both probes return `application/json`, respond `404 {"error":"not_found"}` to non-`GET` methods and to any other path, and never perform Stellar RPC/Horizon calls or embed configuration.

HTTP ingress has explicit bounds: headers must arrive within 10 seconds, the full request within 30 seconds, and idle keep-alive connections are closed after 5 seconds. The exported `readJsonBody()` helper applies a 10-second body-receive deadline (callers may select up to 30 seconds), accepts only decimal non-negative `Content-Length` values, rejects conflicting or unsupported transfer metadata with `400`, and returns `413` for declared or streamed bodies over the configured byte limit before buffering beyond that limit. An incomplete body returns `400`; a body that misses its deadline returns `408`. Fixed-length and chunked requests remain supported.

Request completion logs retain method, status, duration, and correlation ID. The logged `path` is an allow-listed route template (`/health`, `/ready`, or `/stellar/network`); every other path is recorded as `<unmatched>`, so identifier-bearing path segments are never persisted. Query strings, fragments, headers, and request bodies are not logged. Initialization failure is reported once through the configured logger's `error` method, or `console.error` when that method is not provided, using only a generic message.

## Environment configuration

Copy the example file when you want to override defaults:

```bash
cp .env.example .env
node --env-file=.env src/start.js
```

Supported values and defaults:

- `API_HOST` – local interface to bind (default: `127.0.0.1`); loopback addresses are `localhost`, `127.0.0.1`, `::1`, and `[::1]`. Non-loopback values emit a startup warning (see public-bind policy below);
- `API_PORT` – port number between 1 and 65535 (default: `3000`);
- `API_CORS_ALLOWED_ORIGINS` ? optional comma-separated allowlist of explicit browser origins; closed by default when unset (the example file keeps this commented out).
- `STELLAR_NETWORK` – supported network identifier: `TESTNET` (default) or `LOCAL` (case-insensitive);
- `STELLAR_HORIZON_URL` – Horizon API endpoint (defaults to `https://horizon-testnet.stellar.org` for `TESTNET`, or `http://127.0.0.1:8000` for `LOCAL`);
- `STELLAR_RPC_URL` – Soroban RPC endpoint (defaults to `https://soroban-testnet.stellar.org` for `TESTNET`, or `http://127.0.0.1:8000/rpc` for `LOCAL`).

### Network configuration policy

- Supported identifiers are `TESTNET` and `LOCAL`; arbitrary custom network names are rejected with a stable `STELLAR_NETWORK` configuration error.
- Each identifier selects matching Horizon and Soroban RPC defaults. `TESTNET` defaults to the public Testnet endpoints; `LOCAL` defaults to the Stellar Quickstart loopback endpoints.
- Endpoint overrides are allowed but must remain consistent with the selected network. For `TESTNET`, custom remote HTTPS endpoints are accepted without a separate opt-in, but canonical Mainnet hosts (`horizon.stellar.org`, `soroban.stellar.org`) and hosts labeled `mainnet`, `pubnet`, `public`, or `futurenet` are rejected. This is the API Service policy recorded in SW-285 / #541: it supports third-party Testnet endpoint providers, but hostname checks cannot verify a provider's actual network, so operators must verify custom endpoints independently. `LOCAL` requires loopback endpoints.
- This policy intentionally differs from Full Stack: the Full Stack starter defaults to canonical Testnet and loopback endpoints, and requires `STELLAR_ALLOW_CUSTOM_TESTNET_ENDPOINTS=true` before accepting other remote HTTPS hosts. Both templates reject remote plain HTTP; HTTP is only permitted for loopback development endpoints.
- No network passphrase is accepted or exposed because this starter does not sign transactions. If signing is added later, passphrases must be configured explicitly per network rather than inferred.
- Configuration loading is local and performs no network requests.

### Validation rules

Configuration is validated at startup via `src/config.js`:

- Remote Stellar endpoints must use HTTPS; plain HTTP is allowed only for loopback development (`localhost`, `127.0.0.1`, and `[::1]`, e.g. `http://127.0.0.1:8000`), including when custom endpoints are configured;
- Endpoint URLs must be valid absolute URLs and cannot contain embedded credentials or secrets, fragments, query strings, or whitespace;
- `API_PORT` must be a valid integer port between 1 and 65535;
- `STELLAR_NETWORK` must be `TESTNET` or `LOCAL` and `API_HOST` must not be empty;
- CORS origins must be explicit origins; remote origins must use HTTPS and plain HTTP origins are accepted only for `localhost`, `127.0.0.1`, and `[::1]`.

`.env` is ignored by Git. Never commit secret keys, seed phrases, signing material, or production credentials.

### Public bind exposure policy

Loopback binding is the default and is intended for local development. Setting `API_HOST` to a non-loopback interface remains configurable, but the service emits a strong startup warning that does not echo the configured host value.

The starter routes (`/health`, `/ready`, and `/stellar/network`) are unauthenticated. Binding beyond loopback can expose them to other machines, and CORS is a browser access policy, **not** authentication or authorization. Before any public deployment, add authentication, rate limiting, TLS termination, and a logging review.

## Check and test

```bash
npm run check
npm test
```

The tests use an ephemeral local port and do not call Stellar network services.

## Adding Stellar functionality

`src/stellar-client.js` is the integration boundary. Add a Stellar SDK, RPC client, or Horizon client there only when the application has a concrete requirement. Keep transaction signing and secret management outside HTTP route handlers, validate all network responses, and never hard-code signing keys.

The starter intentionally does not fabricate account, payment, contract, or transaction behavior. Consult the official Stellar documentation for the current SDK and RPC APIs before adding those capabilities.

## CORS policy

Cross-origin requests are **closed by default**. The service only reflects an `Origin` when it is explicitly listed in `API_CORS_ALLOWED_ORIGINS`; opaque `Origin: null` and every unlisted origin are rejected. No wildcard or credential CORS headers are emitted.

Simple responses include `Vary: Origin`. Preflight responses include `Vary: Origin, Access-Control-Request-Method, Access-Control-Request-Headers`, even when the preflight is rejected. Requested header names are trimmed, lowercased, and de-duplicated; empty entries are ignored and unknown header names are rejected.

- `API_CORS_ALLOWED_ORIGINS` format: comma-separated absolute origins (scheme + host + optional port), for example `https://app.example.com,https://admin.example.com`. Wildcards (`*`), credentialed origins, and non-origin values are not accepted. Remote origins must use HTTPS; plain HTTP origins are allowed only for loopback hosts (`localhost`, `127.0.0.1`, and `[::1]`), and lookalike hosts are not treated as loopback.
- Preflight (`OPTIONS`) advertises only the methods and headers this starter actually uses:
  - `Access-Control-Allow-Methods`: `GET, OPTIONS`
  - `Access-Control-Allow-Headers`: `content-type, x-correlation-id, x-request-id`
  - `Access-Control-Max-Age`: `600`
- `POST /api/echo` exists as a same-origin JSON route, but it is **not** cross-origin accessible under the current preflight policy because `POST` is not advertised in `Access-Control-Allow-Methods`. This is intentional for the starter's minimal browser surface; changing it requires an explicit, reviewed runtime behavior change.
- CORS is a browser access policy, **not** authentication or authorization. Do not treat an allowed origin as proof of identity, and enforce authz/validation server-side for sensitive operations.

## Security headers and production review

The service includes conservative baseline HTTP response security headers suitable for JSON APIs:

- `X-Content-Type-Options: nosniff` — prevents MIME type sniffing of responses;
- `X-Frame-Options: DENY` — defends against clickjacking and frame embedding;
- `Referrer-Policy: no-referrer` — prevents leaking path or query data in referrer headers.

The starter avoids opinionated Content-Security-Policy (CSP) headers that could conflict with client applications, and deliberately does not include HTTP Strict Transport Security (`Strict-Transport-Security`) headers without an established HTTPS deployment context.

Production deployments must undergo a deployment-specific security review:
- Terminate TLS with valid certificates and enable `Strict-Transport-Security` when served exclusively over HTTPS;
- Review reverse proxy / API gateway forwarding, CORS policies, rate limiting, and request payload limits;
- Align CSP headers with upstream application architecture where applicable.

## Offline smoke coverage

`npm start`, `npm run check`, and `npm test` are executed in a freshly generated temporary project. The `cp .env.example .env` line is a local shell step; the offline smoke test uses an equivalent temporary `.env` file and does not require `cp` to be installed. No Stellar CLI, signing identity, credential, or external network access is required.
