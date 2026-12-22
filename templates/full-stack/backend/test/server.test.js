import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { EventEmitter, once } from 'node:events';
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startBackend } from '../src/start.js';
import {
  BASELINE_SECURITY_HEADERS,
  BackendConfigurationError,
  createBackendServer,
  createHealthPayload,
  createHealthUnavailablePayload,
  HEALTH_CONTRACT_VERSION,
  getBackendConfig,
  getPublicBindWarning,
  MAX_REQUEST_BODY_BYTES,
  readJsonBody,
  validateBackendConfig,
} from '../src/server.js';

async function withTemporaryDirectory(callback) {
  const root = mkdtempSync(join(tmpdir(), 'stellarforge-static-test-'));
  try {
    return await callback(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function serveStaticPath(staticDir, pathname, method = 'GET', staticFs) {
  const options = { staticDir };
  if (staticFs) {
    options.staticFs = staticFs;
  }
  const server = createBackendServer({ STELLAR_NETWORK: 'TESTNET' }, options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    return await globalThis.fetch(
      `http://127.0.0.1:${address.port}${pathname}`,
      { method },
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function createSymlinkOrSkip(context, target, link, type) {
  try {
    symlinkSync(target, link, type);
    return true;
  } catch (error) {
    if (
      globalThis.process.platform === 'win32' &&
      ['EACCES', 'EPERM', 'UNKNOWN'].includes(error?.code)
    ) {
      context.skip('Windows symlink privileges are unavailable.');
      return false;
    }
    throw error;
  }
}

test('uses safe Testnet defaults without secrets', () => {
  const config = getBackendConfig({});

  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.network, 'TESTNET');
  assert.equal(config.horizonUrl, 'https://horizon-testnet.stellar.org');
  assert.equal(config.rpcUrl, 'https://soroban-testnet.stellar.org');
  assert.equal(config.allowCustomTestnetEndpoints, false);
  assert.equal(config.port, 3000);
});

test('returns the documented minimal versioned health payload', () => {
  assert.equal(HEALTH_CONTRACT_VERSION, 1);
  assert.deepEqual(createHealthPayload(), {
    status: 'ok',
    version: 1,
  });
  assert.deepEqual(createHealthUnavailablePayload(), {
    status: 'unavailable',
    version: 1,
  });
});

test('health route answers GET and HEAD with status 200', async () => {
  const server = createBackendServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const getRes = await globalThis.fetch(`${baseUrl}/health`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('content-type'), 'application/json');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    const getPayload = await getRes.json();
    assert.deepEqual(getPayload, {
      status: 'ok',
      version: HEALTH_CONTRACT_VERSION,
    });

    const headRes = await globalThis.fetch(`${baseUrl}/health`, {
      method: 'HEAD',
    });
    assert.equal(headRes.status, 200);
    for (const header of [
      'content-type',
      'content-length',
      'cache-control',
      'etag',
      'last-modified',
      ...Object.keys(BASELINE_SECURITY_HEADERS),
    ]) {
      assert.equal(
        headRes.headers.get(header),
        getRes.headers.get(header),
        `expected HEAD to preserve ${header}`,
      );
    }
    const headText = await headRes.text();
    assert.equal(headText, '');
  } finally {
    server.close();
  }
});

test('HEAD dispatches custom GET routes with the same status and representation headers', async () => {
  const body = JSON.stringify({ status: 'ok', source: 'custom' });
  let handlerCalls = 0;
  const server = createBackendServer(
    {},
    {
      routes: {
        '/custom': {
          methods: ['GET'],
          handler(_request, response) {
            handlerCalls += 1;
            response.writeHead(201, {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(body)),
              'cache-control': 'public, max-age=60',
              etag: '"custom-representation"',
            });
            response.end(body);
          },
        },
      },
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/custom`;

    const getResponse = await globalThis.fetch(url);
    assert.equal(getResponse.status, 201);
    assert.equal(await getResponse.text(), body);

    const headResponse = await globalThis.fetch(url, { method: 'HEAD' });
    assert.equal(headResponse.status, getResponse.status);
    for (const header of [
      'content-type',
      'content-length',
      'cache-control',
      'etag',
    ]) {
      assert.equal(
        headResponse.headers.get(header),
        getResponse.headers.get(header),
        `expected HEAD to preserve ${header}`,
      );
    }
    assert.equal(await headResponse.text(), '');
    assert.equal(handlerCalls, 2, 'each request must execute the handler once');
  } finally {
    server.close();
  }
});

test('health handler failures return a minimal unavailable response', async () => {
  const server = createBackendServer(
    {},
    {
      routes: {
        '/health': {
          methods: ['GET', 'HEAD'],
          handler() {
            throw new Error(
              'private connection string and stack details must not escape',
            );
          },
        },
      },
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/health`;
    const response = await globalThis.fetch(url);

    assert.equal(response.status, 503);
    const body = await response.text();
    assert.deepEqual(JSON.parse(body), {
      status: 'unavailable',
      version: HEALTH_CONTRACT_VERSION,
    });
    assert.doesNotMatch(body, /private connection|string|stack details/i);

    const headResponse = await globalThis.fetch(url, { method: 'HEAD' });
    assert.equal(headResponse.status, response.status);
    assert.equal(
      headResponse.headers.get('content-type'),
      response.headers.get('content-type'),
    );
    assert.equal(await headResponse.text(), '');
  } finally {
    server.close();
  }
});

test('unexpected route failures return a generic response without internals', async () => {
  const server = createBackendServer(
    {},
    {
      routes: {
        '/failure': {
          methods: ['GET'],
          handler() {
            throw new Error('secret-token /srv/private/app.js:123');
          },
        },
      },
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/failure`;
    const response = await globalThis.fetch(url);

    assert.equal(response.status, 500);
    const body = await response.text();
    assert.deepEqual(JSON.parse(body), { error: 'internal_error' });
    assert.doesNotMatch(body, /secret-token|private|app\.js|123/);

    const headResponse = await globalThis.fetch(url, { method: 'HEAD' });
    assert.equal(headResponse.status, response.status);
    assert.equal(
      headResponse.headers.get('content-type'),
      response.headers.get('content-type'),
    );
    for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
      assert.equal(headResponse.headers.get(header), value);
    }
    assert.equal(await headResponse.text(), '');
  } finally {
    server.close();
  }
});

test('HEAD preserves documented unsupported-method and unknown-route responses without a body', async () => {
  const server = createBackendServer(
    {},
    {
      routes: {
        '/custom-post': {
          methods: ['POST'],
          handler(_request, response) {
            response.end('created');
          },
        },
      },
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const unsupportedGet = await globalThis.fetch(`${baseUrl}/api/echo`);
    const unsupportedHead = await globalThis.fetch(`${baseUrl}/api/echo`, {
      method: 'HEAD',
    });
    assert.equal(unsupportedHead.status, 405);
    assert.equal(unsupportedHead.status, unsupportedGet.status);
    assert.equal(unsupportedHead.headers.get('allow'), 'POST');
    assert.equal(
      unsupportedHead.headers.get('content-type'),
      unsupportedGet.headers.get('content-type'),
    );
    assert.equal(await unsupportedHead.text(), '');

    const customUnsupportedHead = await globalThis.fetch(
      `${baseUrl}/custom-post`,
      { method: 'HEAD' },
    );
    assert.equal(customUnsupportedHead.status, 405);
    assert.equal(customUnsupportedHead.headers.get('allow'), 'POST');
    assert.equal(await customUnsupportedHead.text(), '');

    const unknownGet = await globalThis.fetch(`${baseUrl}/not-found`);
    const unknownHead = await globalThis.fetch(`${baseUrl}/not-found`, {
      method: 'HEAD',
    });
    assert.equal(unknownGet.status, 404);
    assert.equal(unknownHead.status, unknownGet.status);
    assert.equal(
      unknownHead.headers.get('content-type'),
      unknownGet.headers.get('content-type'),
    );
    assert.equal(await unknownHead.text(), '');
  } finally {
    server.close();
  }
});

test('health route returns deterministic 405 with Allow header for unsupported methods', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const res = await globalThis.fetch(`${baseUrl}/health`, { method });
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('allow'), 'GET, HEAD');
      assert.equal(res.headers.get('content-type'), 'application/json');
      for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
        assert.equal(res.headers.get(header), value);
      }
      const payload = await res.json();
      assert.deepEqual(payload, { error: 'method_not_allowed' });
    }
  } finally {
    server.close();
  }
});

test('unknown routes return safe 404 response without information leakage', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const path of ['/', '/unknown', '/health/nested', '/api/not-found']) {
      const getRes = await globalThis.fetch(`${baseUrl}${path}`);
      assert.equal(getRes.status, 404);
      assert.equal(getRes.headers.get('content-type'), 'application/json');
      for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
        assert.equal(getRes.headers.get(header), value);
      }
      assert.deepEqual(await getRes.json(), { error: 'not_found' });

      const postRes = await globalThis.fetch(`${baseUrl}${path}`, {
        method: 'POST',
      });
      assert.equal(postRes.status, 404);
      assert.deepEqual(await postRes.json(), { error: 'not_found' });
    }
  } finally {
    server.close();
  }
});

test('does not dispatch inherited Object.prototype names as routes', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const path of [
      '/constructor',
      '/toString',
      '/__proto__',
      '/hasOwnProperty',
      '/valueOf',
      '/ordinary-unknown',
    ]) {
      const getRes = await globalThis.fetch(`${baseUrl}${path}`);
      assert.equal(getRes.status, 404, `GET ${path} must return 404`);
      assert.equal(getRes.headers.get('content-type'), 'application/json');
      for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
        assert.equal(getRes.headers.get(header), value);
      }
      assert.deepEqual(await getRes.json(), { error: 'not_found' });

      const postRes = await globalThis.fetch(`${baseUrl}${path}`, {
        method: 'POST',
      });
      assert.equal(postRes.status, 404, `POST ${path} must return 404`);
      assert.deepEqual(await postRes.json(), { error: 'not_found' });
    }
  } finally {
    server.close();
  }
});

test('still dispatches a prototype-named path when explicitly registered', async () => {
  const server = createBackendServer(
    {},
    {
      routes: {
        '/constructor': {
          methods: ['GET'],
          handler: (_request, response) => {
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(
              JSON.stringify({ status: 'ok', route: 'constructor' }),
            );
          },
        },
      },
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const res = await globalThis.fetch(`${baseUrl}/constructor`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', route: 'constructor' });
  } finally {
    server.close();
  }
});

test('malformed request targets return 400 instead of an unhandled rejection', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');

    const result = await new Promise((resolve) => {
      const request = http.request(
        {
          hostname: '127.0.0.1',
          port: address.port,
          path: '/health',
          method: 'GET',
          headers: { host: 'invalid host header' },
        },
        (response) => {
          let raw = '';
          response.on('data', (chunk) => (raw += chunk));
          response.on('end', () =>
            resolve({ statusCode: response.statusCode, body: raw }),
          );
        },
      );
      request.on('error', (error) => resolve({ error }));
      request.end();
    });

    assert.equal(result.statusCode, 400);
    assert.deepEqual(JSON.parse(result.body), { error: 'bad_request' });

    // The server stays healthy for well-formed requests afterwards.
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const health = await globalThis.fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
  } finally {
    server.close();
  }
});

test('request target and Host authority matrix rejects malformed combinations', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');

    for (const host of [
      'invalid host header',
      'example..com',
      '127.0.0.999',
      '[::1',
      'example.com:0',
      'example.com:65536',
    ]) {
      const result = await new Promise((resolve) => {
        const request = http.request(
          {
            hostname: '127.0.0.1',
            port: address.port,
            path: '/health',
            method: 'GET',
            headers: { host },
          },
          (response) => {
            let raw = '';
            response.on('data', (chunk) => (raw += chunk));
            response.on('end', () =>
              resolve({ statusCode: response.statusCode, body: raw }),
            );
          },
        );
        request.on('error', (error) => resolve({ error }));
        request.end();
      });

      assert.equal(result.statusCode, 400, `Host ${host} should be rejected`);
    }

    for (const requestTarget of [
      '//evil.example/health',
      '/health\\x',
      '/%zz',
    ]) {
      const result = await new Promise((resolve, reject) => {
        const socket = net.createConnection(address.port, '127.0.0.1');
        let raw = '';
        socket.setEncoding('utf8');
        socket.on('connect', () => {
          socket.write(
            `${requestTarget} HTTP/1.1\r\nHost: 127.0.0.1:${address.port}\r\nConnection: close\r\n\r\n`,
          );
        });
        socket.on('data', (chunk) => (raw += chunk));
        socket.on('end', () => resolve(raw));
        socket.on('error', reject);
      });

      assert.match(
        result,
        /^HTTP\/1\.1 400/u,
        `${requestTarget} should be rejected`,
      );
      assert.doesNotMatch(result, /(?:at |node_modules|stack)/iu);
    }
  } finally {
    server.close();
  }
});

test('request routing accepts IPv4, IPv6, and hostname Host authorities', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');

    for (const host of [
      `127.0.0.1:${address.port}`,
      `[::1]:${address.port}`,
      `localhost:${address.port}`,
      `stellarforge.example:${address.port}`,
    ]) {
      const result = await new Promise((resolve) => {
        const request = http.request(
          {
            hostname: '127.0.0.1',
            port: address.port,
            path: '/health',
            method: 'GET',
            headers: { host },
          },
          (response) => {
            let raw = '';
            response.on('data', (chunk) => (raw += chunk));
            response.on('end', () =>
              resolve({ statusCode: response.statusCode, body: raw }),
            );
          },
        );
        request.on('error', (error) => resolve({ error }));
        request.end();
      });

      assert.equal(result.statusCode, 200, `Host ${host} should route`);
      assert.deepEqual(JSON.parse(result.body), {
        status: 'ok',
        version: HEALTH_CONTRACT_VERSION,
      });
    }
  } finally {
    server.close();
  }
});

test('POST /api/echo accepts valid JSON and enforces method boundary', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Valid POST
    const postRes = await globalThis.fetch(`${baseUrl}/api/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hello stellar' }),
    });
    assert.equal(postRes.status, 200);
    for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
      assert.equal(postRes.headers.get(header), value);
    }
    const postPayload = await postRes.json();
    assert.deepEqual(postPayload, {
      status: 'ok',
      data: { message: 'hello stellar' },
    });

    // Unsupported GET on /api/echo returns 405 with Allow: POST
    const getRes = await globalThis.fetch(`${baseUrl}/api/echo`);
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('allow'), 'POST');
    assert.deepEqual(await getRes.json(), { error: 'method_not_allowed' });
  } finally {
    server.close();
  }
});

test('rejects unsupported content types with 415 on JSON routes', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const contentType of ['text/plain', 'application/xml', 'text/html']) {
      const res = await globalThis.fetch(`${baseUrl}/api/echo`, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: 'raw content',
      });
      assert.equal(res.status, 415);
      const payload = await res.json();
      assert.deepEqual(payload, { error: 'unsupported_media_type' });
    }

    // Missing content-type header
    const missingRes = await globalThis.fetch(`${baseUrl}/api/echo`, {
      method: 'POST',
      body: '{"foo":"bar"}',
    });
    assert.equal(missingRes.status, 415);
  } finally {
    server.close();
  }
});

test('rejects malformed JSON with 400 Bad Request', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const res = await globalThis.fetch(`${baseUrl}/api/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{ invalid json payload, missing quotes ',
    });
    assert.equal(res.status, 400);
    const payload = await res.json();
    assert.deepEqual(payload, { error: 'malformed_json' });
  } finally {
    server.close();
  }
});

test('settles aborted JSON body reads without sending a response', async () => {
  class AbortableRequest extends EventEmitter {
    constructor() {
      super();
      this.headers = { 'content-type': 'application/json' };
      this.complete = false;
      this.destroyed = false;
    }

    destroy() {
      this.destroyed = true;
    }
  }

  const request = new AbortableRequest();
  let responseWrites = 0;
  const response = {
    destroyed: true,
    writeHead() {
      responseWrites += 1;
    },
    end() {
      responseWrites += 1;
    },
  };

  const bodyPromise = readJsonBody(request, response);
  request.emit('data', Buffer.from('{"partial":'));
  request.emit('aborted');
  request.emit('aborted');
  request.emit('end');

  assert.equal(await bodyPromise, null);
  assert.equal(responseWrites, 0);
  assert.equal(request.listenerCount('data'), 0);
  assert.equal(request.listenerCount('end'), 0);
  assert.equal(request.listenerCount('error'), 0);
  assert.equal(request.listenerCount('aborted'), 0);
});

test('rejects malformed UTF-8 JSON byte sequences with 400 Bad Request', async () => {
  const server = createBackendServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const fixtures = [
      Buffer.from([0xc0]),
      Buffer.from([0xe2, 0x28, 0xa1]),
      Buffer.from([0xe2, 0x82]),
    ];

    for (const invalidBytes of fixtures) {
      const result = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: address.port,
            path: '/api/echo',
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'content-length': String(
                Buffer.byteLength('{"value":"') +
                  invalidBytes.length +
                  Buffer.byteLength('" }'),
              ),
            },
          },
          (res) => {
            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
              resolve({
                status: res.statusCode,
                body: raw ? JSON.parse(raw) : null,
              });
            });
          },
        );
        req.on('error', reject);
        req.write(
          Buffer.concat([
            Buffer.from('{"value":"'),
            invalidBytes,
            Buffer.from('" }'),
          ]),
        );
        req.end();
      });

      assert.equal(result.status, 400);
      assert.deepEqual(result.body, { error: 'malformed_json' });
      assert.doesNotMatch(JSON.stringify(result.body), /raw|bytes|decoder/i);
    }
  } finally {
    server.close();
  }
});

test('rejects oversized request bodies before unbounded buffering', async () => {
  // Test with a small maxBodyBytes boundary of 128 bytes
  const limit = 128;
  const server = createBackendServer({}, { maxBodyBytes: limit });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Payload exceeding limit by declared Content-Length
    const oversizedBody = JSON.stringify({
      data: 'x'.repeat(limit + 50),
    });

    const res = await globalThis.fetch(`${baseUrl}/api/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: oversizedBody,
    });
    assert.equal(res.status, 413);
    const payload = await res.json();
    assert.deepEqual(payload, { error: 'payload_too_large' });

    // Payload within limit succeeds
    const acceptableBody = JSON.stringify({ ok: true });
    assert.ok(Buffer.byteLength(acceptableBody) <= limit);

    const okRes = await globalThis.fetch(`${baseUrl}/api/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: acceptableBody,
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), {
      status: 'ok',
      data: { ok: true },
    });
  } finally {
    server.close();
  }
});

test('rejects chunked streamed body exceeding maxBodyBytes during transfer', async () => {
  const limit = 256;
  const server = createBackendServer({}, { maxBodyBytes: limit });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');

    // Make low-level request using node:http to stream chunks without Content-Length
    const statusPromise = new Promise((resolve) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: address.port,
          path: '/api/echo',
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'transfer-encoding': 'chunked',
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode,
              body: raw ? JSON.parse(raw) : null,
            });
          });
        },
      );

      req.on('error', (err) => {
        // Connection may be reset when server destroys stream; handle gracefully
        resolve({ error: err });
      });

      // Stream small chunk then an oversized chunk
      req.write('{"chunk": "');
      req.write('a'.repeat(limit + 100));
      req.write('"}');
      req.end();
    });

    const result = await statusPromise;
    if (result.statusCode) {
      assert.equal(result.statusCode, 413);
      assert.deepEqual(result.body, { error: 'payload_too_large' });
    }
  } finally {
    server.close();
  }
});

test('default MAX_REQUEST_BODY_BYTES bound is 64 KiB', () => {
  assert.equal(MAX_REQUEST_BODY_BYTES, 65536);
});

test('HTTP server exposes health and serves static frontend assets with baseline security headers', async () => {
  const server = createBackendServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Test API route: /health
    const health = await globalThis.fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('content-type'), 'application/json');

    for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
      assert.equal(
        health.headers.get(header),
        value,
        `expected baseline header ${header}: ${value}`,
      );
    }
    assert.equal(
      health.headers.get('strict-transport-security'),
      null,
      'HSTS must not be enabled for plain HTTP loopback development',
    );
    assert.equal(
      health.headers.get('content-security-policy'),
      null,
      'header policy must not create an invalid CSP for the starter UI',
    );

    const healthPayload = await health.json();
    assert.deepEqual(healthPayload, {
      status: 'ok',
      version: HEALTH_CONTRACT_VERSION,
    });

    // Test static asset route: /app.js
    const asset = await globalThis.fetch(`${baseUrl}/app.js`);
    assert.equal(asset.status, 200);
    assert.equal(
      asset.headers.get('content-type'),
      'application/javascript; charset=utf-8',
    );
    assert.equal(asset.headers.get('cache-control'), 'no-cache');

    for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
      assert.equal(
        asset.headers.get(header),
        value,
        `expected baseline header ${header}: ${value} on static asset`,
      );
    }
    assert.equal(
      asset.headers.get('strict-transport-security'),
      null,
      'HSTS must not be enabled on static asset responses in loopback',
    );

    const assetBody = await asset.text();
    assert.match(assetBody, /createAppModel/);
  } finally {
    server.close();
  }
});

test('serves regular files from a configured static root and preserves HEAD behavior', async () => {
  await withTemporaryDirectory(async (root) => {
    const staticDir = join(root, 'static');
    mkdirSync(staticDir);
    writeFileSync(join(staticDir, 'app.js'), 'inside static root');

    const getResponse = await serveStaticPath(staticDir, '/app.js');
    assert.equal(getResponse.status, 200);
    assert.equal(await getResponse.text(), 'inside static root');

    const headResponse = await serveStaticPath(staticDir, '/app.js', 'HEAD');
    assert.equal(headResponse.status, 200);
    for (const header of [
      'content-type',
      'content-length',
      'cache-control',
      ...Object.keys(BASELINE_SECURITY_HEADERS),
    ]) {
      assert.equal(
        headResponse.headers.get(header),
        getResponse.headers.get(header),
        `expected static HEAD to preserve ${header}`,
      );
    }
    assert.equal(await headResponse.text(), '');
  });
});

test('rejects file symlinks and dangling symlinks in the static root', async (t) => {
  await withTemporaryDirectory(async (root) => {
    const staticDir = join(root, 'static');
    const outsidePath = join(root, 'outside.js');
    mkdirSync(staticDir);
    writeFileSync(outsidePath, 'outside canary');

    if (
      !createSymlinkOrSkip(t, outsidePath, join(staticDir, 'escape.js'), 'file')
    ) {
      return;
    }

    const escapeResponse = await serveStaticPath(staticDir, '/escape.js');
    assert.equal(escapeResponse.status, 404);
    assert.doesNotMatch(await escapeResponse.text(), /outside canary/);

    const danglingPath = join(staticDir, 'dangling.js');
    if (
      !createSymlinkOrSkip(t, join(root, 'missing.js'), danglingPath, 'file')
    ) {
      return;
    }
    const danglingResponse = await serveStaticPath(staticDir, '/dangling.js');
    assert.equal(danglingResponse.status, 404);
  });
});

test('rejects directory symlinks and a symlinked static root', async (t) => {
  await withTemporaryDirectory(async (root) => {
    const staticDir = join(root, 'static');
    const outsideDir = join(root, 'outside');
    mkdirSync(staticDir);
    mkdirSync(outsideDir);
    writeFileSync(join(staticDir, 'app.js'), 'inside static root');
    writeFileSync(join(outsideDir, 'secret.js'), 'outside canary');

    const directoryLinkType =
      globalThis.process.platform === 'win32' ? 'junction' : 'dir';
    if (
      !createSymlinkOrSkip(
        t,
        outsideDir,
        join(staticDir, 'assets'),
        directoryLinkType,
      )
    ) {
      return;
    }
    const directoryResponse = await serveStaticPath(
      staticDir,
      '/assets/secret.js',
    );
    assert.equal(directoryResponse.status, 404);
    assert.doesNotMatch(await directoryResponse.text(), /outside canary/);

    const linkedRoot = join(root, 'linked-static');
    if (!createSymlinkOrSkip(t, staticDir, linkedRoot, directoryLinkType)) {
      return;
    }
    const rootResponse = await serveStaticPath(linkedRoot, '/app.js');
    assert.equal(rootResponse.status, 404);
  });
});

test('rejects an asset redirected through a symlinked directory between inspection and open', async (t) => {
  await withTemporaryDirectory(async (root) => {
    const staticDir = join(root, 'static');
    const assetsDir = join(staticDir, 'assets');
    const outsideDir = join(root, 'outside');
    const probeLink = join(root, 'probe-dir');
    const outsidePath = join(outsideDir, 'app.js');
    mkdirSync(staticDir);
    mkdirSync(assetsDir);
    mkdirSync(outsideDir);
    writeFileSync(join(assetsDir, 'app.js'), 'inside static root');
    writeFileSync(outsidePath, 'outside canary');
    const directoryLinkType =
      globalThis.process.platform === 'win32' ? 'junction' : 'dir';
    if (!createSymlinkOrSkip(t, outsideDir, probeLink, directoryLinkType)) {
      return;
    }
    rmSync(probeLink, { recursive: true, force: true });

    let replaced = false;
    const staticFs = {
      close: closeSync,
      fstat: fstatSync,
      lstat: lstatSync,
      open(path, flags) {
        if (!replaced) {
          replaced = true;
          rmSync(assetsDir, { recursive: true, force: true });
          symlinkSync(outsideDir, assetsDir, directoryLinkType);
        }
        return openSync(path, flags);
      },
      read: readFileSync,
      realpath: realpathSync,
    };
    const response = await serveStaticPath(
      staticDir,
      '/assets/app.js',
      'GET',
      staticFs,
    );
    assert.equal(replaced, true);
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /outside canary/);
  });
});

test('HTTP server applies baseline security headers on error and traversal responses', async () => {
  const server = createBackendServer({ STELLAR_NETWORK: 'TESTNET' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.notEqual(address, null);
    assert.equal(typeof address, 'object');

    const baseUrl = `http://127.0.0.1:${address.port}`;

    for (const target of ['/unknown', '/../package.json', '/app.js/outside']) {
      const response = await globalThis.fetch(`${baseUrl}${target}`);
      assert.equal(response.status, 404);
      for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
        assert.equal(
          response.headers.get(header),
          value,
          `expected baseline header ${header} on 404 response to ${target}`,
        );
      }
      assert.equal(response.headers.get('strict-transport-security'), null);
      const json = await response.json();
      assert.deepEqual(json, { error: 'not_found' });
    }

    // Method not allowed / unsupported method
    const postResponse = await globalThis.fetch(`${baseUrl}/health`, {
      method: 'POST',
    });
    assert.equal(postResponse.status, 405);
    for (const [header, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
      assert.equal(postResponse.headers.get(header), value);
    }
    assert.equal(postResponse.headers.get('allow'), 'GET, HEAD');
  } finally {
    server.close();
  }
});

test('validates the documented Testnet defaults', () => {
  const config = getBackendConfig({});

  assert.deepEqual(validateBackendConfig(config), config);
});

test('rejects missing or malformed port values before startup', () => {
  for (const value of ['', ' ', 'abc', '3000abc', '0', '-1', '65536', '3.5']) {
    const config = getBackendConfig({ BACKEND_PORT: value });
    assert.throws(
      () => validateBackendConfig(config),
      (error) =>
        error instanceof BackendConfigurationError &&
        /BACKEND_PORT/.test(error.message),
    );
  }

  assert.equal(getBackendConfig({ BACKEND_PORT: '3100' }).port, 3100);
});

const assertBackendConfigurationError = (
  callback,
  patterns = [],
  excludedPatterns = [],
) => {
  assert.throws(callback, (error) => {
    assert.ok(error instanceof BackendConfigurationError);

    for (const pattern of patterns) {
      assert.match(error.message, pattern);
    }

    for (const pattern of excludedPatterns) {
      assert.doesNotMatch(error.message, pattern);
    }

    return true;
  });
};

test('rejects invalid configuration without exposing sensitive values', () => {
  const config = getBackendConfig({
    STELLAR_HORIZON_URL: 'https://user:token@example.test/health',
    STELLAR_RPC_URL: 'not-a-url',
  });

  assertBackendConfigurationError(
    () => validateBackendConfig(config),
    [/STELLAR_HORIZON_URL/, /STELLAR_RPC_URL/],
    [/token|user|example\.test|not-a-url/],
  );
});

test('rejects conflicting network mode and endpoint values', () => {
  assertBackendConfigurationError(
    () =>
      validateBackendConfig(getBackendConfig({ STELLAR_NETWORK: 'MAINNET' })),
    [/STELLAR_NETWORK must be TESTNET/],
  );

  assertBackendConfigurationError(
    () =>
      validateBackendConfig(
        getBackendConfig({
          STELLAR_HORIZON_URL: 'https://horizon-mainnet.stellar.org',
        }),
      ),
    [/non-Testnet Stellar endpoint/],
  );
});

test('rejects known Mainnet and Futurenet endpoints even when custom Testnet endpoints are enabled', () => {
  const endpoints = [
    [
      'STELLAR_HORIZON_URL',
      'https://horizon.stellar.org/accounts/private-path',
    ],
    ['STELLAR_RPC_URL', 'https://soroban.stellar.org/rpc/private-path'],
    ['STELLAR_HORIZON_URL', 'https://horizon-futurenet.stellar.org'],
    ['STELLAR_RPC_URL', 'https://soroban-futurenet.stellar.org'],
  ];

  for (const [name, endpoint] of endpoints) {
    for (const allowCustom of [false, true]) {
      const config = getBackendConfig({
        [name]: endpoint,
        ...(allowCustom
          ? { STELLAR_ALLOW_CUSTOM_TESTNET_ENDPOINTS: 'true' }
          : {}),
      });

      assertBackendConfigurationError(
        () => validateBackendConfig(config),
        [new RegExp(name)],
        [/private-path|stellar\.org/],
      );
    }
  }
});

test('rejects endpoint lookalikes without custom endpoint opt-in', () => {
  const config = getBackendConfig({
    STELLAR_HORIZON_URL: 'https://horizon-testnet.stellar.org.attacker.test',
    STELLAR_RPC_URL: 'https://soroban.stellar.org.attacker.test/rpc',
  });

  assertBackendConfigurationError(
    () => validateBackendConfig(config),
    [/STELLAR_HORIZON_URL/, /STELLAR_RPC_URL/],
  );
});

test('rejects custom remote HTTP endpoints even when custom Testnet endpoints are enabled', () => {
  const config = getBackendConfig({
    STELLAR_ALLOW_CUSTOM_TESTNET_ENDPOINTS: 'true',
    STELLAR_HORIZON_URL: 'http://horizon.testnet.internal/api',
    STELLAR_RPC_URL: 'http://rpc.testnet.internal/soroban',
  });

  assertBackendConfigurationError(
    () => validateBackendConfig(config),
    [
      /STELLAR_HORIZON_URL must use HTTPS unless it targets a loopback host/,
      /STELLAR_RPC_URL must use HTTPS unless it targets a loopback host/,
    ],
    [/testnet\.internal|\/api|\/soroban/],
  );
});

test('rejects known Mainnet-labeled endpoints even when custom endpoints are enabled', () => {
  const config = getBackendConfig({
    STELLAR_ALLOW_CUSTOM_TESTNET_ENDPOINTS: 'true',
    STELLAR_HORIZON_URL: 'https://horizon-mainnet.stellar.org',
    STELLAR_RPC_URL: 'https://soroban-mainnet.stellar.org/rpc',
  });

  assertBackendConfigurationError(
    () => validateBackendConfig(config),
    [/STELLAR_HORIZON_URL/, /STELLAR_RPC_URL/],
  );
});

test('allows approved custom Testnet endpoints and explicit local development endpoints', () => {
  const customConfig = getBackendConfig({
    STELLAR_ALLOW_CUSTOM_TESTNET_ENDPOINTS: 'true',
    STELLAR_HORIZON_URL: 'https://horizon.testnet.internal/api',
    STELLAR_RPC_URL: 'https://rpc.testnet.internal/soroban',
  });

  assert.equal(validateBackendConfig(customConfig), customConfig);

  const localConfig = getBackendConfig({
    STELLAR_HORIZON_URL: 'http://127.0.0.1:8000',
    STELLAR_RPC_URL: 'http://[::1]:8001',
  });

  assert.equal(localConfig.network, 'TESTNET');
  assert.equal(validateBackendConfig(localConfig), localConfig);
});

test('startup validation runs before any listener is opened', () => {
  const listened = [];

  const listen = (server, port, host) => {
    listened.push({ server, port, host });
    return 'listener';
  };

  assert.throws(
    () => startBackend({ BACKEND_PORT: 'not-a-port' }, listen),
    BackendConfigurationError,
  );

  assert.deepEqual(listened, []);

  const started = startBackend({ BACKEND_PORT: '3100' }, listen);

  assert.equal(started.config.port, 3100);
  assert.equal(started.listener, 'listener');

  assert.deepEqual(
    listened.map(({ port }) => port),
    [3100],
  );

  assert.deepEqual(
    listened.map(({ host }) => host),
    ['127.0.0.1'],
  );
});

test('validates BACKEND_HOST and defaults to loopback', () => {
  assert.equal(getBackendConfig({}).host, '127.0.0.1');
  assert.equal(getBackendConfig({ BACKEND_HOST: '0.0.0.0' }).host, '0.0.0.0');

  assertBackendConfigurationError(
    () => validateBackendConfig(getBackendConfig({ BACKEND_HOST: '   ' })),
    [/BACKEND_HOST must not be empty/],
  );
});

test('warns without echoing configured host when binding beyond loopback', () => {
  const loopbackHosts = ['127.0.0.1', 'localhost', '::1', '[::1]'];

  for (const host of loopbackHosts) {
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

  const warnings = [];

  const listen = (server, port, host) => ({ port, host });

  const started = startBackend(
    {
      BACKEND_HOST: sentinelHost,
      BACKEND_PORT: '3100',
    },
    listen,
    {
      warn: (message) => warnings.push(message),
    },
  );

  assert.deepEqual(started.listener, {
    port: 3100,
    host: sentinelHost,
  });

  assert.equal(warnings.length, 1);
  assert.equal(warnings[0], warning);
  assert.doesNotMatch(warnings[0], new RegExp(sentinelHost));
});
