import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { EventEmitter, once } from 'node:events';
import http from 'node:http';
import { test } from 'node:test';
import { setImmediate, setTimeout } from 'node:timers';
import { getConfig } from '../src/config.js';
import {
  ALLOWED_CORS_HEADERS,
  ALLOWED_CORS_METHODS,
  BASELINE_SECURITY_HEADERS,
  BODY_RECEIVE_TIMEOUT_MS,
  CORRELATION_ID_HEADER,
  createApiServer,
  INITIALIZATION_TIMEOUT_MS,
  isJsonContentType,
  MAX_BODY_RECEIVE_TIMEOUT_MS,
  MAX_INITIALIZATION_TIMEOUT_MS,
  MAX_REQUEST_BODY_BYTES,
  readJsonBody,
  resolveInitializationTimeoutMs,
  REQUEST_ID_HEADER,
  SERVER_HEADERS_TIMEOUT_MS,
  SERVER_KEEP_ALIVE_TIMEOUT_MS,
  SERVER_REQUEST_TIMEOUT_MS,
  resolveCorrelationId,
} from '../src/server.js';
import {
  getPublicBindWarning,
  registerGracefulShutdown,
  SHUTDOWN_GRACE_MS,
} from '../src/start.js';
import {
  createStellarBoundary,
  getStellarNetworkDescriptor,
} from '../src/stellar-client.js';

function rawRequest(port, path, method = 'GET', headers = {}, body) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port, path, method, headers },
      (response) => {
        let raw = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          raw += chunk;
        });
        response.on('end', () => {
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: raw,
          });
        });
      },
    );

    request.on('error', reject);
    if (body !== undefined) {
      request.write(body);
    }
    request.end();
  });
}

function createFakeBodyRequest(headers) {
  const request = new EventEmitter();
  request.headers = headers;
  request.resume = () => {
    request.resumed = true;
  };
  return request;
}

function createFakeHttpServer() {
  const server = new EventEmitter();
  server.calls = { close: 0, idle: 0, all: 0 };
  server.close = (callback) => {
    server.calls.close += 1;
    server.closeCallback = callback;
  };
  server.closeIdleConnections = () => {
    server.calls.idle += 1;
  };
  server.closeAllConnections = () => {
    server.calls.all += 1;
  };
  return server;
}

test('configuration validates ports and remote endpoint protocols', () => {
  assert.throws(() => getConfig({ API_PORT: '70000' }), /API_PORT/);
  assert.throws(
    () => getConfig({ STELLAR_RPC_URL: 'http://example.com/rpc' }),
    /HTTPS/,
  );
});

test('Stellar boundary exposes configured public endpoints without network calls', () => {
  const config = getConfig({
    STELLAR_NETWORK: 'TESTNET',
    STELLAR_HORIZON_URL: 'https://horizon-testnet.stellar.org',
    STELLAR_RPC_URL: 'https://soroban-testnet.stellar.org',
  });

  assert.deepEqual(
    getStellarNetworkDescriptor(createStellarBoundary(config)),
    {
      network: 'TESTNET',
      horizonUrl: 'https://horizon-testnet.stellar.org',
      rpcUrl: 'https://soroban-testnet.stellar.org',
    },
  );
});

test('HTTP server exposes health and Stellar network routes', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;
    const health = await globalThis.fetch(`${baseUrl}/health`);
    const healthPayload = await health.json();

    assert.equal(health.status, 200);
    assert.deepEqual(healthPayload, { status: 'ok' });

    // Readiness reports ready only after initialization completes.
    const ready = await globalThis.fetch(`${baseUrl}/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: 'ready' });

    const stellar = await globalThis.fetch(`${baseUrl}/stellar/network`);
    const stellarPayload = await stellar.json();

    assert.equal(stellar.status, 200);
    assert.equal(stellarPayload.network, 'TESTNET');
    assert.match(stellarPayload.horizonUrl, /^https:\/\//);
    assert.match(stellarPayload.rpcUrl, /^https:\/\//);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('health route rejects invalid HTTP methods', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Test POST to /health
    const postResponse = await globalThis.fetch(`${baseUrl}/health`, {
      method: 'POST',
    });
    assert.equal(postResponse.status, 404);
    const postPayload = await postResponse.json();
    assert.deepEqual(postPayload, { error: 'not_found' });

    // Test PUT to /health
    const putResponse = await globalThis.fetch(`${baseUrl}/health`, {
      method: 'PUT',
    });
    assert.equal(putResponse.status, 404);
    const putPayload = await putResponse.json();
    assert.deepEqual(putPayload, { error: 'not_found' });

    // Test DELETE to /health
    const deleteResponse = await globalThis.fetch(`${baseUrl}/health`, {
      method: 'DELETE',
    });
    assert.equal(deleteResponse.status, 404);
    const deletePayload = await deleteResponse.json();
    assert.deepEqual(deletePayload, { error: 'not_found' });

    // Test PATCH to /health
    const patchResponse = await globalThis.fetch(`${baseUrl}/health`, {
      method: 'PATCH',
    });
    assert.equal(patchResponse.status, 404);
    const patchPayload = await patchResponse.json();
    assert.deepEqual(patchPayload, { error: 'not_found' });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('health route rejects invalid paths', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Test /health with trailing slash
    const trailingSlashResponse = await globalThis.fetch(
      `${baseUrl}/health/`,
    );
    assert.equal(trailingSlashResponse.status, 404);
    const trailingSlashPayload = await trailingSlashResponse.json();
    assert.deepEqual(trailingSlashPayload, { error: 'not_found' });

    // Test /health with extra path segments
    const extraPathResponse = await globalThis.fetch(
      `${baseUrl}/health/status`,
    );
    assert.equal(extraPathResponse.status, 404);
    const extraPathPayload = await extraPathResponse.json();
    assert.deepEqual(extraPathPayload, { error: 'not_found' });

    // Test completely invalid path
    const invalidPathResponse = await globalThis.fetch(`${baseUrl}/invalid`);
    assert.equal(invalidPathResponse.status, 404);
    const invalidPathPayload = await invalidPathResponse.json();
    assert.deepEqual(invalidPathPayload, { error: 'not_found' });

    // Test root path
    const rootResponse = await globalThis.fetch(`${baseUrl}/`);
    assert.equal(rootResponse.status, 404);
    const rootPayload = await rootResponse.json();
    assert.deepEqual(rootPayload, { error: 'not_found' });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('health route response structure remains stable', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;
    const health = await globalThis.fetch(`${baseUrl}/health`);
    const healthPayload = await health.json();

    // Verify the liveness response is status-only (no configuration values).
    assert.equal(typeof healthPayload, 'object');
    assert.deepEqual(Object.keys(healthPayload), ['status']);
    assert.equal(healthPayload.status, 'ok');

    // Readiness reports a stable exact shape.
    const ready = await globalThis.fetch(`${baseUrl}/ready`);
    const readyPayload = await ready.json();
    assert.deepEqual(Object.keys(readyPayload), ['status']);
    assert.equal(readyPayload.status, 'ready');

    // Verify content-type header
    assert.equal(
      health.headers.get('content-type'),
      'application/json',
    );
    assert.equal(
      ready.headers.get('content-type'),
      'application/json',
    );
    assert.equal(
      health.headers.get('x-content-type-options'),
      'nosniff',
    );
    assert.equal(
      health.headers.get('x-frame-options'),
      'DENY',
    );
    assert.equal(
      health.headers.get('referrer-policy'),
      'no-referrer',
    );
    assert.equal(
      health.headers.get('strict-transport-security'),
      null,
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('HTTP server applies baseline security headers to success and error responses without HSTS', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const path of ['/health', '/stellar/network', '/non-existent']) {
      const response = await globalThis.fetch(`${baseUrl}${path}`);
      for (const [header, expectedValue] of Object.entries(BASELINE_SECURITY_HEADERS)) {
        assert.equal(
          response.headers.get(header),
          expectedValue,
          `expected header ${header} to match ${expectedValue} on ${path}`,
        );
      }
      assert.equal(
        response.headers.get('strict-transport-security'),
        null,
        `HSTS must not be enabled without an HTTPS deployment context on ${path}`,
      );
      assert.equal(
        response.headers.get('content-type'),
        'application/json',
      );
      const json = await response.json();
      assert.equal(typeof json, 'object');
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('readiness reports unavailable until a delayed initialization completes', async () => {
  let releaseInit;
  const gate = new Promise((resolve) => {
    releaseInit = resolve;
  });

  const server = createApiServer(
    { STELLAR_NETWORK: 'TESTNET' },
    {
      initialize: () => gate,
      initializationTimeoutMs: 5000,
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Readiness is unavailable during initialization.
    const during = await globalThis.fetch(`${baseUrl}/ready`);
    assert.equal(during.status, 503);
    assert.deepEqual(await during.json(), { status: 'unavailable' });

    // Liveness is always available, independent of initialization.
    const alive = await globalThis.fetch(`${baseUrl}/health`);
    assert.equal(alive.status, 200);

    // Recovery: readiness flips to ready once initialization completes.
    releaseInit();
    await gate;
    await new Promise((resolve) => setImmediate(resolve));

    const after = await globalThis.fetch(`${baseUrl}/ready`);
    assert.equal(after.status, 200);
    assert.deepEqual(await after.json(), { status: 'ready' });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('synchronous configuration failure logs once through the injected logger', () => {
  const errors = [];
  let initializeCalls = 0;

  createApiServer(
    { API_PORT: 'invalid-port-value' },
    {
      initialize: () => {
        initializeCalls += 1;
      },
      logger: { error: (message) => errors.push(message) },
    },
  );

  assert.equal(initializeCalls, 0);
  assert.deepEqual(errors, ['Service initialization failed.']);
});

test('missing injected error logger safely falls back to console.error', () => {
  const errors = [];
  const originalError = globalThis.console.error;
  globalThis.console.error = (message) => errors.push(message);

  try {
    createApiServer(
      { API_PORT: 'invalid-port-value' },
      { logger: { info() {} } },
    );
  } finally {
    globalThis.console.error = originalError;
  }

  assert.deepEqual(errors, ['Service initialization failed.']);
});

test('readiness stays unavailable and does not expose internal error details on failure', async () => {
  const errors = [];
  const server = createApiServer(
    { STELLAR_NETWORK: 'TESTNET' },
    {
      initialize: () =>
        Promise.reject(new Error('secret C:\\internal\\path bootstrap')),
      initializationTimeoutMs: 5000,
      logger: { error: (message) => errors.push(message) },
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Let the initialization rejection settle.
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(errors, ['Service initialization failed.']);

    const ready = await globalThis.fetch(`${baseUrl}/ready`);
    assert.equal(ready.status, 503);
    const payload = await ready.json();
    assert.deepEqual(payload, { status: 'unavailable' });
    assert.doesNotMatch(JSON.stringify(payload), /secret|internal|path/i);

    // Liveness still responds; no internal details leak there either.
    const alive = await globalThis.fetch(`${baseUrl}/health`);
    assert.equal(alive.status, 200);
    assert.deepEqual(await alive.json(), { status: 'ok' });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('timeout followed by late initialization rejection logs only one generic failure', async () => {
  let rejectInitialization;
  const errors = [];
  createApiServer(
    { STELLAR_NETWORK: 'TESTNET' },
    {
      initialize: () =>
        new Promise((_resolve, reject) => {
          rejectInitialization = reject;
        }),
      initializationTimeoutMs: 20,
      logger: { error: (message) => errors.push(message) },
    },
  );

  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(errors, ['Service initialization failed.']);

  rejectInitialization(new Error('late secret initialization failure'));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(errors, ['Service initialization failed.']);
});

test('readiness fails within the bounded initialization timeout', async () => {
  const server = createApiServer(
    { STELLAR_NETWORK: 'TESTNET' },
    {
      initialize: () => new Promise(() => {}), // never settles
      initializationTimeoutMs: 50,
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // The liveness probe answers immediately regardless.
    const alive = await globalThis.fetch(`${baseUrl}/health`);
    assert.equal(alive.status, 200);

    // Wait beyond the configured bound, then readiness must be 503.
    await new Promise((resolve) => setTimeout(resolve, 150));

    const ready = await globalThis.fetch(`${baseUrl}/ready`);
    assert.equal(ready.status, 503);
    assert.deepEqual(await ready.json(), { status: 'unavailable' });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('ready route rejects invalid HTTP methods', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const response = await globalThis.fetch(`${baseUrl}/ready`, { method });
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), { error: 'not_found' });
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('CORS allowlist configuration is restrictive by default and validates origins strictly', () => {
  assert.deepEqual(getConfig({}).corsAllowedOrigins, []);
  assert.deepEqual(
    getConfig({
      API_CORS_ALLOWED_ORIGINS:
        'https://app.example.com, https://admin.example.com, https://app.example.com',
    }).corsAllowedOrigins,
    ['https://app.example.com', 'https://admin.example.com'],
  );

  assert.throws(
    () => getConfig({ API_CORS_ALLOWED_ORIGINS: '*' }),
    /wildcards/,
  );
  assert.throws(
    () => getConfig({ API_CORS_ALLOWED_ORIGINS: 'https://*.example.com' }),
    /wildcards/,
  );
  assert.throws(
    () => getConfig({ API_CORS_ALLOWED_ORIGINS: 'null' }),
    /valid absolute origin/,
  );
  assert.throws(
    () => getConfig({ API_CORS_ALLOWED_ORIGINS: 'https://example.com/app' }),
    /without credentials, path/,
  );
  assert.throws(
    () => getConfig({ API_CORS_ALLOWED_ORIGINS: 'ftp://example.com' }),
    /HTTPS or HTTP/,
  );
  assert.throws(
    () => getConfig({ API_CORS_ALLOWED_ORIGINS: 'https://user@example.com' }),
    /without credentials, path/,
  );
});

test('CORS origin transport matrix is enforced for remote and loopback origins', async () => {
  for (const origin of [
    'http://app.example.com',
    'http://localhost.example.com',
    'http://127.0.0.1.example.com',
  ]) {
    assert.throws(
      () => getConfig({ API_CORS_ALLOWED_ORIGINS: origin }),
      /must use HTTPS unless it targets a loopback host/,
    );
  }

  const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://[::1]:5173',
    'https://app.example.com',
  ];
  const server = createApiServer({
    API_CORS_ALLOWED_ORIGINS: allowedOrigins.join(','),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    for (const origin of allowedOrigins) {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/health`,
        { headers: { origin } },
      );
      assert.equal(response.status, 200, `${origin} should be allowed`);
      assert.equal(
        response.headers.get('access-control-allow-origin'),
        origin,
      );
      await response.json();
    }

    const rejected = await globalThis.fetch(
      `http://127.0.0.1:${port}/health`,
      { headers: { origin: 'http://remote.example.com' } },
    );
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    await rejected.json();
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('LOCAL network descriptor exposes loopback Quickstart endpoints', async () => {
  const server = createApiServer({ STELLAR_NETWORK: 'LOCAL' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();
    const response = await globalThis.fetch(
      `http://127.0.0.1:${port}/stellar/network`,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      network: 'LOCAL',
      horizonUrl: 'http://127.0.0.1:8000',
      rpcUrl: 'http://127.0.0.1:8000/rpc',
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('public bind warnings require loopback-only defaults and do not echo host values', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]']) {
    assert.equal(getPublicBindWarning({ host }), null);
  }

  const sentinelHost = 'public-bind-secret.example';
  const warning = getPublicBindWarning({ host: sentinelHost });
  assert.equal(typeof warning, 'string');
  assert.match(warning, /unauthenticated starter endpoints/);
  assert.match(warning, /CORS is not authentication or authorization/);
  assert.match(warning, /authentication/);
  assert.match(warning, /rate limiting/);
  assert.match(warning, /TLS termination/);
  assert.match(warning, /logging review/);
  assert.doesNotMatch(warning, new RegExp(sentinelHost));
});

test('responses carry a bounded correlation id and reuse only valid incoming ids', async () => {
  const server = createApiServer({});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    const reused = await globalThis.fetch(`http://127.0.0.1:${port}/health`, {
      headers: { 'x-correlation-id': 'client-trace.123abc' },
    });
    assert.equal(
      reused.headers.get(CORRELATION_ID_HEADER),
      'client-trace.123abc',
    );
    assert.equal(
      reused.headers.get(REQUEST_ID_HEADER),
      'client-trace.123abc',
    );
    await reused.json();

    const generated = await globalThis.fetch(
      `http://127.0.0.1:${port}/health`,
    );
    const generatedId = generated.headers.get(CORRELATION_ID_HEADER);
    assert.match(generatedId, /^[0-9a-f-]{36}$/);
    assert.equal(generated.headers.get(REQUEST_ID_HEADER), generatedId);
    await generated.json();
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('malformed, oversized, and multi-value correlation ids are replaced', async () => {
  assert.match(resolveCorrelationId('has spaces'), /^[0-9a-f-]{36}$/);
  assert.match(resolveCorrelationId('x'.repeat(65)), /^[0-9a-f-]{36}$/);
  assert.match(resolveCorrelationId('bad\r\nInjected: yes'), /^[0-9a-f-]{36}$/);
  assert.match(resolveCorrelationId(['first', 'second']), /^[0-9a-f-]{36}$/);

  const server = createApiServer({});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    for (const value of ['has spaces', 'x'.repeat(65), 'id,other', ';bad']) {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/health`,
        { headers: { 'x-correlation-id': value } },
      );
      const actual = response.headers.get(CORRELATION_ID_HEADER);
      assert.match(actual, /^[0-9a-f-]{36}$/);
      assert.notEqual(actual, value);
      await response.json();
    }

    const headers = new globalThis.Headers();
    headers.append('x-correlation-id', 'first');
    headers.append('x-correlation-id', 'second');
    const repeated = await globalThis.fetch(
      `http://127.0.0.1:${port}/health`,
      { headers },
    );
    assert.match(
      repeated.headers.get(CORRELATION_ID_HEADER),
      /^[0-9a-f-]{36}$/,
    );
    await repeated.json();
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('secret-like correlation ids are replaced and never reflected in headers or logs', async () => {
  const lines = [];
  const server = createApiServer(
    {},
    { logger: { info: (line) => lines.push(line) } },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    // Test cases: secret-like patterns that should be replaced
    // All must pass CORRELATION_ID_PATTERN: ^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$
    const secretLikeIds = [
      // OAuth/Bearer tokens
      'bearer_eyjhbgcioisij',
      'bearer_sk_test_1234',

      // API keys (Stripe pattern)
      'sk_test_51h9hkfbz3bwbyu6w',
      'pk_live_51h9hkfbz3bwbyu6w',

      // General API key patterns
      'api_key_1234567890abc',
      'api-secret-xyz123abc',

      // OAuth flows
      'access_token_1234567890abcd',
      'client_secret_abcdefgh1234567',
      'refresh_token-xyz123abc456def',

      // AWS credentials
      'aws_access_key_id_1234',
      'aws-secret-access-key',

      // GitHub tokens
      'ghp_1234567890abcdefghijk1234567',
      'ghs_1234567890abcdefghijk1234567',
      'ghu_1234567890abcdefghijk1234567',
      'gho_1234567890abcdefghijk1234567',

      // Slack tokens
      'xoxb-1234567890123-1234567890-ab',
      'xoxp-1234567890123-1234567890-ab',

      // Stellar StrKeys (truncated to fit pattern length)
      'SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'GBUQWP3BOUZX34ULNQG23RQ6F4BVWCI',
      'TBGAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    ];

    for (const secretId of secretLikeIds) {
      lines.length = 0; // Clear logs

      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/health`,
        { headers: { 'x-correlation-id': secretId } },
      );

      // Should be replaced with a UUID
      const responseId = response.headers.get(CORRELATION_ID_HEADER);
      assert.match(
        responseId,
        /^[0-9a-f-]{36}$/,
        `expected UUID for secret-like ID: ${secretId}`,
      );
      assert.notEqual(
        responseId,
        secretId,
        `secret-like ID should not be reused: ${secretId}`,
      );

      // Secret value must not appear in response headers
      assert.doesNotMatch(
        JSON.stringify(response.headers),
        new RegExp(secretId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        `secret ID should not appear in response headers: ${secretId}`,
      );

      await response.json();
      await new Promise((resolve) => setImmediate(resolve));

      // Secret value must not appear in logs
      if (lines.length > 0) {
        assert.doesNotMatch(
          lines[0],
          new RegExp(secretId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
          `secret ID should not appear in logs: ${secretId}`,
        );
      }
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('ordinary trace ids and uuids are safely reused', async () => {
  const ordinaryIds = [
    'trace-123',
    'request.abc123',
    'span-id-456',
    '123-456-789',
    'client_request_xyz',
    'trace_id_v1',
    'd4a5c6e7-b8f9-4a2d-9e1c-7f5b3a1d8c9e', // UUID format is safe
  ];

  const server = createApiServer({});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    for (const id of ordinaryIds) {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/health`,
        { headers: { 'x-correlation-id': id } },
      );

      const responseId = response.headers.get(CORRELATION_ID_HEADER);
      assert.equal(
        responseId,
        id,
        `ordinary trace ID should be reused: ${id}`,
      );
      assert.equal(
        response.headers.get(REQUEST_ID_HEADER),
        id,
        `request ID should match correlation ID: ${id}`,
      );

      await response.json();
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('request logs contain only bounded transport metadata and never sensitive inputs', async () => {
  const lines = [];
  const server = createApiServer(
    {},
    { logger: { info: (line) => lines.push(line) } },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();
    const secret = 'super-secret-payload-value';

    const response = await globalThis.fetch(
      `http://127.0.0.1:${port}/health?token=${secret}&password=hunter2`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${secret}`,
          cookie: `session=${secret}`,
          'x-correlation-id': 'log-trace-1',
        },
        body: JSON.stringify({ secret, password: 'hunter2' }),
      },
    );

    assert.equal(response.status, 404);
    await response.json();
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(lines.length, 1);
    const record = JSON.parse(lines[0]);
    assert.deepEqual(Object.keys(record).sort(), [
      'correlationId',
      'durationMs',
      'method',
      'path',
      'status',
    ]);
    assert.equal(record.method, 'POST');
    assert.equal(record.path, '/health');
    assert.equal(record.status, 404);
    assert.equal(record.correlationId, 'log-trace-1');
    assert.equal(typeof record.durationMs, 'number');
    assert.ok(Number.isFinite(record.durationMs) && record.durationMs >= 0);
    assert.doesNotMatch(
      lines[0],
      /super-secret|hunter2|token=|password=|authorization|cookie/i,
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('request logs use route templates instead of sensitive or unknown path segments', async () => {
  const lines = [];
  const server = createApiServer(
    {},
    { logger: { info: (line) => lines.push(line) } },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();
    const paths = [
      '/health?token=query-secret#fragment-secret',
      '/users/person@example.com',
      '/reset/reset-token-secret',
      '/records/550e8400-e29b-41d4-a716-446655440000',
      '/assets/app.js',
    ];

    await rawRequest(port, paths[0]);
    for (const path of paths.slice(1)) {
      await globalThis.fetch(`http://127.0.0.1:${port}${path}`);
    }

    assert.equal(lines.length, paths.length);
    const records = lines.map((line) => JSON.parse(line));
    assert.deepEqual(
      records.map((record) => record.path),
      ['/health', '<unmatched>', '<unmatched>', '<unmatched>', '<unmatched>'],
    );
    assert.doesNotMatch(
      lines.join('\n'),
      /query-secret|fragment-secret|person@example\.com|reset-token-secret|550e8400|app\.js/,
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('cross-origin requests and preflight are denied by default', async () => {
  const server = createApiServer({});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    const actual = await globalThis.fetch(`http://127.0.0.1:${port}/health`, {
      headers: { origin: 'https://app.example.com' },
    });
    assert.equal(actual.status, 403);
    assert.deepEqual(await actual.json(), { error: 'origin_not_allowed' });
    assert.equal(actual.headers.get('access-control-allow-origin'), null);

    const preflight = await rawRequest(
      port,
      '/health',
      'OPTIONS',
      {
        origin: 'https://app.example.com',
        'access-control-request-method': 'GET',
      },
    );
    assert.equal(preflight.status, 403);
    assert.deepEqual(JSON.parse(preflight.body), {
      error: 'origin_not_allowed',
    });
    assert.equal(preflight.headers['access-control-allow-origin'], undefined);

    const sameOrigin = await globalThis.fetch(
      `http://127.0.0.1:${port}/health`,
    );
    assert.equal(sameOrigin.status, 200);
    assert.equal(sameOrigin.headers.get('access-control-allow-origin'), null);
    assert.equal(sameOrigin.headers.get('vary'), 'Origin');
    assert.equal(sameOrigin.headers.get('access-control-allow-credentials'), null);
    await sameOrigin.json();
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('explicit CORS allowlist matches origins exactly and rejects spoofed or null origins', async () => {
  const server = createApiServer({
    API_CORS_ALLOWED_ORIGINS:
      'https://app.example.com, https://admin.example.com',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    for (const origin of [
      'https://app.example.com',
      'https://admin.example.com',
    ]) {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/health`,
        { headers: { origin } },
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('vary'), 'Origin');
      assert.equal(
        response.headers.get('access-control-allow-credentials'),
        null,
      );
      assert.notEqual(response.headers.get('access-control-allow-origin'), '*');
      await response.json();
    }

    for (const origin of [
      'null',
      'https://app.example.com.evil.test',
      'https://app.example.com/',
      'http://app.example.com',
      'https://evil.test/?next=https://app.example.com',
    ]) {
      const response = await rawRequest(port, '/health', 'GET', { origin });
      assert.equal(response.status, 403);
      assert.deepEqual(JSON.parse(response.body), {
        error: 'origin_not_allowed',
      });
      assert.equal(response.headers['access-control-allow-origin'], undefined);
      assert.equal(response.headers['access-control-allow-credentials'], undefined);
      assert.equal(response.headers.vary, 'Origin');
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('preflight normalizes duplicate, empty, whitespace, and mixed-case requested headers', async () => {
  const server = createApiServer({
    API_CORS_ALLOWED_ORIGINS: 'https://app.example.com',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    const allowed = await rawRequest(port, '/health', 'OPTIONS', {
      origin: 'https://app.example.com',
      'access-control-request-method': ' get ',
      'access-control-request-headers':
        ' Content-Type, content-type,  X-Correlation-ID, , x-request-id ',
    });
    assert.equal(allowed.status, 204);
    assert.equal(
      allowed.headers['access-control-allow-origin'],
      'https://app.example.com',
    );
    assert.equal(
      allowed.headers.vary,
      'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    );

    const empty = await rawRequest(port, '/health', 'OPTIONS', {
      origin: 'https://app.example.com',
      'access-control-request-method': 'GET',
      'access-control-request-headers': ' ,  , ',
    });
    assert.equal(empty.status, 204);

    const unknown = await rawRequest(port, '/health', 'OPTIONS', {
      origin: 'https://app.example.com',
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'Authorization, content-type',
    });
    assert.equal(unknown.status, 403);
    assert.equal(unknown.headers['access-control-allow-origin'], undefined);
    assert.equal(
      unknown.headers.vary,
      'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    );

    const opaque = await rawRequest(port, '/health', 'OPTIONS', {
      origin: 'null',
      'access-control-request-method': 'GET',
    });
    assert.equal(opaque.status, 403);
    assert.equal(opaque.headers['access-control-allow-origin'], undefined);
    assert.equal(opaque.headers['access-control-allow-credentials'], undefined);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('preflight exposes only intended CORS methods and headers', async () => {
  const server = createApiServer({
    API_CORS_ALLOWED_ORIGINS: 'https://app.example.com',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();

    const allowed = await rawRequest(
      port,
      '/stellar/network',
      'OPTIONS',
      {
        origin: 'https://app.example.com',
        'access-control-request-method': 'GET',
        'access-control-request-headers': `content-type, ${CORRELATION_ID_HEADER}`,
        'x-correlation-id': 'preflight-1',
      },
    );
    assert.equal(allowed.status, 204);
    assert.equal(allowed.body, '');
    assert.equal(
      allowed.headers['access-control-allow-origin'],
      'https://app.example.com',
    );
    assert.equal(
      allowed.headers['access-control-allow-methods'],
      ALLOWED_CORS_METHODS.join(', '),
    );
    assert.equal(
      allowed.headers['access-control-allow-headers'],
      ALLOWED_CORS_HEADERS.join(', '),
    );
    assert.equal(allowed.headers['access-control-max-age'], '600');
    assert.equal(allowed.headers[CORRELATION_ID_HEADER], 'preflight-1');
    assert.equal(allowed.headers['access-control-allow-credentials'], undefined);
    assert.doesNotMatch(JSON.stringify(allowed.headers), /authorization|cookie/i);

    const badMethod = await rawRequest(port, '/health', 'OPTIONS', {
      origin: 'https://app.example.com',
      'access-control-request-method': 'DELETE',
    });
    assert.equal(badMethod.status, 403);
    assert.equal(badMethod.headers['access-control-allow-methods'], undefined);

    const badHeaders = await rawRequest(port, '/health', 'OPTIONS', {
      origin: 'https://app.example.com',
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization',
    });
    assert.equal(badHeaders.status, 403);
    assert.equal(badHeaders.headers['access-control-allow-headers'], undefined);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('unsupported methods reject bodies before parsing', async () => {
  const server = createApiServer({});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const { port } = server.address();
    const secret = 'payload-secret-abc123';
    const cases = [
      { 'content-type': 'text/plain', body: secret },
      {
        'content-type': 'application/json; charset=utf-8',
        body: `{"secret":"${secret}",`,
      },
      {
        'content-type': 'application/json',
        body: JSON.stringify({ secret: secret.repeat(20) }),
      },
    ];

    for (const { 'content-type': contentType, body } of cases) {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/health`,
        { method: 'POST', headers: { 'content-type': contentType }, body },
      );
      assert.equal(response.status, 404);
      const payload = await response.json();
      assert.deepEqual(payload, { error: 'not_found' });
      assert.doesNotMatch(JSON.stringify(payload), /abc123|payload-secret/);
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('initialization timeout accepts only positive integer timer values', () => {
  assert.equal(INITIALIZATION_TIMEOUT_MS, 1000);
  assert.equal(resolveInitializationTimeoutMs(undefined), 1000);
  assert.equal(resolveInitializationTimeoutMs(50), 50);
  assert.equal(
    resolveInitializationTimeoutMs(MAX_INITIALIZATION_TIMEOUT_MS),
    MAX_INITIALIZATION_TIMEOUT_MS,
  );

  for (const invalid of [
    0,
    -1,
    1.5,
    Number.NaN,
    Infinity,
    MAX_INITIALIZATION_TIMEOUT_MS + 1,
    '100',
  ]) {
    assert.equal(resolveInitializationTimeoutMs(invalid), 1000);
  }
});

test('JSON body reader enforces byte boundaries without unbounded buffering', async () => {
  assert.equal(MAX_REQUEST_BODY_BYTES, 64 * 1024);
  assert.equal(isJsonContentType('application/json'), true);
  assert.equal(isJsonContentType('application/json; charset=utf-8'), true);
  assert.equal(isJsonContentType('application/jsonp'), false);
  assert.equal(isJsonContentType('text/plain'), false);

  const payload = { data: 'x'.repeat(64) };
  const serialized = JSON.stringify(payload);
  const limit = Buffer.byteLength(serialized);

  const atLimit = createFakeBodyRequest({
    'content-type': 'application/json',
    'content-length': String(limit),
  });
  const atLimitResult = readJsonBody(atLimit, limit);
  atLimit.emit('data', Buffer.from(serialized));
  atLimit.emit('end');
  assert.deepEqual(await atLimitResult, { ok: true, value: payload });
  assert.equal(atLimit.resumed, undefined);

  const overDeclared = createFakeBodyRequest({
    'content-type': 'application/json',
    'content-length': String(limit + 1),
  });
  assert.deepEqual(await readJsonBody(overDeclared, limit), {
    ok: false,
    status: 413,
    error: 'payload_too_large',
  });
  assert.equal(overDeclared.resumed, true);

  const overStreamed = createFakeBodyRequest({
    'content-type': 'application/json',
  });
  const overStreamedResult = readJsonBody(overStreamed, limit);
  overStreamed.emit('data', Buffer.from(serialized.slice(0, 16)));
  overStreamed.emit('data', Buffer.from('x'.repeat(limit)));
  overStreamed.emit('end');
  assert.deepEqual(await overStreamedResult, {
    ok: false,
    status: 413,
    error: 'payload_too_large',
  });
  assert.equal(overStreamed.resumed, true);

  assert.deepEqual(
    await readJsonBody(
      createFakeBodyRequest({ 'content-type': 'text/plain' }),
      limit,
    ),
    { ok: false, status: 415, error: 'unsupported_media_type' },
  );
});

test('JSON media type parsing accepts only valid application/json values', () => {
  for (const valid of [
    'application/json',
    'Application/JSON; charset=utf-8',
    'application/json; charset="utf-8"',
    'application/json; charset=utf-8; profile="v1"',
  ]) {
    assert.equal(isJsonContentType(valid), true, valid);
  }

  for (const invalid of [
    'application/jsonp',
    'application/json; charset=',
    'application/json; charset="unterminated',
    'application/json; charset=utf-8; garbage',
    'application/json, text/plain',
    'application / json',
    'text/plain',
  ]) {
    assert.equal(isJsonContentType(invalid), false, invalid);
  }
});

test('JSON body reader strictly validates length and transfer metadata', async () => {
  for (const contentLength of ['', '+1', '-1', '1.0', '1e2', ' 1', '1 ']) {
    const request = createFakeBodyRequest({
      'content-type': 'application/json',
      'content-length': contentLength,
    });
    assert.deepEqual(await readJsonBody(request), {
      ok: false,
      status: 400,
      error: 'bad_request',
    });
    assert.equal(request.resumed, true);
  }

  const oversized = createFakeBodyRequest({
    'content-type': 'application/json',
    'content-length': '9'.repeat(100),
  });
  assert.deepEqual(await readJsonBody(oversized), {
    ok: false,
    status: 413,
    error: 'payload_too_large',
  });

  const duplicateFraming = createFakeBodyRequest({
    'content-type': 'application/json',
    'content-length': '0',
    'transfer-encoding': 'chunked',
  });
  assert.deepEqual(await readJsonBody(duplicateFraming), {
    ok: false,
    status: 400,
    error: 'bad_request',
  });

  const unsupportedTransferEncoding = createFakeBodyRequest({
    'content-type': 'application/json',
    'transfer-encoding': 'gzip, chunked',
  });
  assert.deepEqual(await readJsonBody(unsupportedTransferEncoding), {
    ok: false,
    status: 400,
    error: 'bad_request',
  });

  const chunked = createFakeBodyRequest({
    'content-type': 'application/json',
    'transfer-encoding': 'chunked',
  });
  const chunkedResult = readJsonBody(chunked, 2);
  chunked.emit('data', Buffer.from('{'));
  chunked.emit('data', Buffer.from('}'));
  chunked.emit('end');
  assert.deepEqual(await chunkedResult, { ok: true, value: {} });
});

test('body reader settles on premature close and its bounded deadline', async () => {
  assert.equal(BODY_RECEIVE_TIMEOUT_MS, 10_000);
  assert.equal(MAX_BODY_RECEIVE_TIMEOUT_MS, 30_000);

  const prematurelyClosed = createFakeBodyRequest({
    'content-type': 'application/json',
  });
  prematurelyClosed.complete = false;
  const closeResult = readJsonBody(prematurelyClosed);
  prematurelyClosed.emit('close');
  assert.deepEqual(await closeResult, {
    ok: false,
    status: 400,
    error: 'bad_request',
  });

  const stalled = createFakeBodyRequest({ 'content-type': 'application/json' });
  assert.deepEqual(await readJsonBody(stalled, MAX_REQUEST_BODY_BYTES, 5), {
    ok: false,
    status: 408,
    error: 'request_timeout',
  });
  assert.equal(stalled.resumed, true);

  assert.throws(
    () => readJsonBody(createFakeBodyRequest({}), MAX_REQUEST_BODY_BYTES, 0),
    RangeError,
  );
  assert.throws(
    () =>
      readJsonBody(
        createFakeBodyRequest({}),
        MAX_REQUEST_BODY_BYTES,
        MAX_BODY_RECEIVE_TIMEOUT_MS + 1,
      ),
    RangeError,
  );
});

test('API server publishes bounded HTTP request deadlines', () => {
  const server = createApiServer({ STELLAR_NETWORK: 'TESTNET' });
  assert.equal(server.requestTimeout, SERVER_REQUEST_TIMEOUT_MS);
  assert.equal(server.headersTimeout, SERVER_HEADERS_TIMEOUT_MS);
  assert.equal(server.keepAliveTimeout, SERVER_KEEP_ALIVE_TIMEOUT_MS);
  assert.ok(server.headersTimeout <= server.requestTimeout);
  assert.ok(server.keepAliveTimeout < server.requestTimeout);
});

test('exported JSON body reader rejects invalid byte limits before buffering', () => {
  const invalidLimits = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    0,
    -1,
    -MAX_REQUEST_BODY_BYTES,
    1.5,
    64.5,
  ];

  for (const invalidLimit of invalidLimits) {
    const request = createFakeBodyRequest({
      'content-type': 'application/json',
    });

    // A direct caller passing an unusable limit must fail closed instead of
    // silently accepting an unbounded body.
    assert.throws(
      () => readJsonBody(request, invalidLimit),
      RangeError,
      `expected readJsonBody to reject the limit ${String(invalidLimit)}`,
    );

    // No request data is read or buffered when the limit is rejected.
    assert.equal(request.resumed, undefined);
    assert.equal(request.listenerCount('data'), 0);
    assert.equal(request.listenerCount('end'), 0);
    assert.equal(request.listenerCount('error'), 0);
    assert.equal(request.listenerCount('aborted'), 0);
  }
});

test('exported JSON body reader keeps the documented default limit and honors custom limits', async () => {
  const wrapperOverhead = Buffer.byteLength(JSON.stringify({ data: '' }));
  const atLimitPayload = {
    data: 'x'.repeat(MAX_REQUEST_BODY_BYTES - wrapperOverhead),
  };
  const atLimitSerialized = JSON.stringify(atLimitPayload);
  assert.equal(Buffer.byteLength(atLimitSerialized), MAX_REQUEST_BODY_BYTES);

  // Omitting the limit keeps the documented 64 KiB default in force.
  const atDefaultLimit = createFakeBodyRequest({
    'content-type': 'application/json',
    'content-length': String(MAX_REQUEST_BODY_BYTES),
  });
  const atDefaultLimitResult = readJsonBody(atDefaultLimit);
  atDefaultLimit.emit('data', Buffer.from(atLimitSerialized));
  atDefaultLimit.emit('end');
  assert.deepEqual(await atDefaultLimitResult, {
    ok: true,
    value: atLimitPayload,
  });

  const overDefaultLimit = createFakeBodyRequest({
    'content-type': 'application/json',
  });
  const overDefaultLimitResult = readJsonBody(overDefaultLimit);
  overDefaultLimit.emit('data', Buffer.alloc(MAX_REQUEST_BODY_BYTES + 1, 0x78));
  overDefaultLimit.emit('end');
  assert.deepEqual(await overDefaultLimitResult, {
    ok: false,
    status: 413,
    error: 'payload_too_large',
  });
  assert.equal(overDefaultLimit.resumed, true);

  // A valid custom positive integer limit is honored at its exact boundary.
  const customPayload = { a: 'b' };
  const customSerialized = JSON.stringify(customPayload);
  const customLimit = Buffer.byteLength(customSerialized);

  const atCustomLimit = createFakeBodyRequest({
    'content-type': 'application/json',
    'content-length': String(customLimit),
  });
  const atCustomLimitResult = readJsonBody(atCustomLimit, customLimit);
  atCustomLimit.emit('data', Buffer.from(customSerialized));
  atCustomLimit.emit('end');
  assert.deepEqual(await atCustomLimitResult, {
    ok: true,
    value: customPayload,
  });

  const overCustomLimit = createFakeBodyRequest({
    'content-type': 'application/json',
  });
  const overCustomLimitResult = readJsonBody(overCustomLimit, customLimit);
  overCustomLimit.emit('data', Buffer.from('x'.repeat(customLimit + 1)));
  overCustomLimit.emit('end');
  assert.deepEqual(await overCustomLimitResult, {
    ok: false,
    status: 413,
    error: 'payload_too_large',
  });
  assert.equal(overCustomLimit.resumed, true);
});

test('graceful shutdown stops accepting work, drains once, and is idempotent', async () => {
  assert.equal(SHUTDOWN_GRACE_MS, 10_000);

  const server = createFakeHttpServer();
  const signals = new EventEmitter();
  const exits = [];
  const stop = registerGracefulShutdown(server, {
    signalSource: signals,
    platform: 'linux',
    graceMs: 20,
    exit: (code) => exits.push(code),
    logger: { info() {} },
  });

  assert.equal(signals.listenerCount('SIGBREAK'), 0);

  signals.emit('SIGINT');
  signals.emit('SIGTERM');
  stop();

  assert.equal(server.calls.close, 1);
  assert.equal(server.calls.idle, 1);
  assert.equal(server.calls.all, 0);
  assert.equal(signals.listenerCount('SIGINT'), 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
  assert.deepEqual(exits, []);

  server.closeCallback();
  assert.deepEqual(exits, [0]);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(server.calls.all, 0);
  assert.deepEqual(exits, [0]);
});

test('Windows SIGBREAK uses the idempotent drain path and removes all signal listeners', () => {
  const server = createFakeHttpServer();
  const signals = new EventEmitter();
  const exits = [];
  const stop = registerGracefulShutdown(server, {
    signalSource: signals,
    platform: 'win32',
    graceMs: 1000,
    exit: (code) => exits.push(code),
    logger: { info() {} },
  });

  assert.equal(signals.listenerCount('SIGBREAK'), 1);
  signals.emit('SIGBREAK');
  signals.emit('SIGTERM');
  stop();

  assert.equal(server.calls.close, 1);
  assert.equal(server.calls.idle, 1);
  assert.equal(server.calls.all, 0);
  assert.equal(signals.listenerCount('SIGINT'), 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
  assert.equal(signals.listenerCount('SIGBREAK'), 0);

  server.closeCallback();
  assert.deepEqual(exits, [0]);
});

test('graceful shutdown clears the force timer after synchronous close completion', async () => {
  const server = createFakeHttpServer();
  const signals = new EventEmitter();
  const exits = [];
  server.close = (callback) => {
    server.calls.close += 1;
    callback();
  };

  registerGracefulShutdown(server, {
    signalSource: signals,
    platform: 'linux',
    graceMs: 20,
    exit: (code) => exits.push(code),
    logger: { info() {} },
  });

  signals.emit('SIGTERM');
  assert.deepEqual(exits, [0]);

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(server.calls.all, 0);
  assert.deepEqual(exits, [0]);
});

test('stuck connections cannot keep graceful shutdown alive past the grace period', async () => {
  const server = createFakeHttpServer();
  const signals = new EventEmitter();
  const exits = [];
  const events = [];
  server.activeRequests = 1;
  server.closeAllConnections = () => {
    server.calls.all += 1;
    server.activeRequests = 0;
    events.push('force-close');
  };

  registerGracefulShutdown(server, {
    signalSource: signals,
    platform: 'linux',
    graceMs: 20,
    exit: (code) => {
      assert.equal(server.activeRequests, 0);
      events.push('exit');
      exits.push(code);
    },
    logger: { info() {} },
  });

  signals.emit('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 80));

  assert.equal(server.calls.all, 1);
  assert.deepEqual(events, ['force-close', 'exit']);
  assert.equal(signals.listenerCount('SIGINT'), 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
  assert.deepEqual(exits, [0]);

  server.closeCallback();
  assert.deepEqual(exits, [0]);
  assert.deepEqual(events, ['force-close', 'exit']);
});

test('in-flight local requests drain during shutdown and new connections are refused', async () => {
  const server = http.createServer((_request, response) => {
    response.setHeader('connection', 'close');
    setTimeout(() => {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('done');
    }, 40);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const { port } = server.address();
  const closed = once(server, 'close');
  const signals = new EventEmitter();
  let exitCode;

  registerGracefulShutdown(server, {
    signalSource: signals,
    graceMs: 1000,
    exit: (code) => {
      exitCode = code;
    },
    logger: { info() {} },
  });

  const received = once(server, 'request');
  const inFlight = globalThis.fetch(`http://127.0.0.1:${port}/slow`);
  await received;
  signals.emit('SIGINT');
  await new Promise((resolve) => setImmediate(resolve));

  const response = await inFlight;
  assert.equal(await response.text(), 'done');
  await closed;
  assert.equal(exitCode, 0);
  assert.equal(server.listening, false);
});
