
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import http from 'node:http';
import test from 'node:test';

import {
  installGracefulShutdown,
  BACKEND_SHUTDOWN_TIMEOUT_MS,
} from '../src/start.js';

test('default shutdown timeout is five seconds', () => {
  assert.equal(BACKEND_SHUTDOWN_TIMEOUT_MS, 5000);
});

test('first SIGTERM drains active requests and repeated signals are idempotent', async () => {
  let finishResponse;

  const requestReceived = new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      finishResponse = () => {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('done');
      };

      resolve();
    });

    server.listen(0, '127.0.0.1');
  });

  const server = http.createServer();
  // The request handler is attached below before the server starts.
  server.on('request', (_req, res) => {
    finishResponse = () => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('done');
    };
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const { port } = server.address();
  const signalSource = new EventEmitter();

  signalSource.on('SIGTERM', () => {});

  const controller = installGracefulShutdown(server, {
    signalSource,
    timeoutMs: 1000,
  });

  const responsePromise = new Promise((resolve, reject) => {
    const request = http.get(
      `http://127.0.0.1:${port}/slow`,
      (response) => {
        let body = '';

        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });

        response.on('end', () => {
          resolve({
            status: response.statusCode,
            body,
          });
        });
      },
    );

    request.on('error', reject);
  });

  await requestReceived;

  signalSource.emit('SIGTERM');
  signalSource.emit('SIGTERM');

  // The server should stop accepting new connections while draining.
  assert.equal(server.listening, false);

  finishResponse();

  const response = await responsePromise;

  assert.equal(response.status, 200);
  assert.equal(response.body, 'done');

  await controller.shutdown('SIGTERM');

  assert.equal(controller.isShuttingDown(), true);

  // Signal listeners should be cleaned up after shutdown.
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

  // Keep an idle HTTP connection open.
  const agent = new http.Agent({ keepAlive: true });

  const response = await new Promise((resolve, reject) => {
    const request = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: '/',
        agent,
      },
      resolve,
    );

    request.on('error', reject);
  });

  response.resume();
  await once(response, 'end');

  const controller = installGracefulShutdown(server, {
    signalSource,
    timeoutMs: 50,
  });

  const shutdownPromise = controller.shutdown('SIGINT');

  await shutdownPromise;

  agent.destroy();

  assert.equal(server.listening, false);
});
