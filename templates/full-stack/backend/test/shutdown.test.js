import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { installGracefulShutdown, BACKEND_SHUTDOWN_TIMEOUT_MS } from '../src/start.js';

test('default shutdown timeout is five seconds', () => {
  assert.equal(BACKEND_SHUTDOWN_TIMEOUT_MS, 5000);
});

test('first SIGTERM drains active requests and repeated signals are idempotent', async () => {
  let releaseResponse;
  const requestReceived = new Promise((resolve) => {
    releaseResponse = resolve;
  });
  let finishResponse;

  const server = http.createServer((_req, res) => {
    requestReceived; // keep reference
    finishResponse = () => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('done');
    };
    releaseResponse();
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const signalSource = new EventEmitter();
  const signalsSeen = [];
  signalSource.on('SIGTERM', () => signalsSeen.push('SIGTERM'));

  const controller = installGracefulShutdown(server, { signalSource, timeoutMs: 1000 });

  const responsePromise = new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/slow`, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
  });

  await requestReceived;

  signalSource.emit('SIGTERM');
  signalSource.emit('SIGTERM'); // should not start a second shutdown

  // Server should stop accepting new connections while draining.
  assert.equal(server.listening, false);

  finishResponse();
  const response = await responsePromise;
  assert.equal(response.status, 200);
  assert.equal(response.body, 'done');

  await controller.shutdown('SIGTERM');
  assert.equal(controller.isShuttingDown(), true);

  // Listeners cleaned up (emitting again should not throw / no-op)
  signalSource.emit('SIGINT');
  signalSource.emit('SIGTERM');
});

test('shutdown force-closes idle connections after the grace period', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const signalSource = new EventEmitter();

  // Hold an idle keep-alive socket open.
  const agent = new http.Agent({ keepAlive: true });
  const res = await new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: '/', agent }, resolve).on('error', reject);
  });
  res.resume();
  await once(res, 'end');

  const controller = installGracefulShutdown(server, { signalSource, timeoutMs: 50 });
  const shutdownPromise = controller.shutdown('SIGINT');

  await shutdownPromise;
  agent.destroy();
  assert.equal(server.listening, false);
});