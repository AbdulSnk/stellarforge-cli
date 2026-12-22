import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { startApp } from '../src/index.js';

const indexPath = fileURLToPath(new URL('../src/index.js', import.meta.url));
const projectName = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).name;
const READY_TIMEOUT_MS = 15_000;

function createBackpressuredWritable() {
  const chunks = [];
  const pendingWrites = [];
  const stream = new Writable({
    highWaterMark: 1,
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      pendingWrites.push(callback);
    },
  });

  return {
    stream,
    get output() {
      return chunks.join('');
    },
    async drain() {
      while (pendingWrites.length > 0) {
        const completeWrite = pendingWrites.shift();
        completeWrite();
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
  };
}

async function waitForReady(child, getOutput) {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for ready status.\n${getOutput()}`));
    }, READY_TIMEOUT_MS);

    const onData = () => {
      const output = getOutput();
      if (
        output.includes('status: ready') &&
        output.includes(`app: ${projectName}`)
      ) {
        clearTimeout(timeout);
        child.stdout.off('data', onData);
        resolve();
      }
    };

    child.stdout.on('data', onData);
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timeout);
      reject(
        new Error(
          `Process exited before ready (code=${String(code)} signal=${String(signal)}).\n${getOutput()}`,
        ),
      );
    });
  });
}

async function ensureChildExited(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  try {
    await exited;
  } catch {
    // The process already exited or could not be signalled; nothing else to clean.
  }
}

test('drains shutdown output and handles injected signals idempotently', async () => {
  const output = createBackpressuredWritable();
  const signalSource = new EventEmitter();
  const processState = { exitCode: undefined };
  const heartbeat = {};
  let clearCount = 0;

  startApp({
    stdout: output.stream,
    stderr: new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
    signalSource,
    platform: 'win32',
    processState,
    getNetworkConfig: () => ({
      network: 'testnet',
      networkPassphrase: 'Test SDF Network ; September 2015',
      horizonUrl: 'https://horizon-testnet.stellar.org',
      rpcUrl: 'https://soroban-testnet.stellar.org',
    }),
    setInterval: () => heartbeat,
    clearInterval: (timer) => {
      assert.equal(timer, heartbeat);
      clearCount += 1;
    },
    logger: { log() {} },
  });

  assert.equal(output.stream.writableNeedDrain, true);
  signalSource.emit('SIGBREAK');
  signalSource.emit('SIGTERM');
  assert.equal(clearCount, 1);
  assert.equal(output.stream.writableNeedDrain, true);

  await output.drain();

  assert.match(output.output, /^status: stopping signal=SIGBREAK$/m);
  assert.equal((output.output.match(/^status: stopping /gm) ?? []).length, 1);
  assert.equal(processState.exitCode, undefined);
});

test('drains startup failure output before natural non-zero exit', async () => {
  const output = createBackpressuredWritable();
  const processState = { exitCode: undefined };

  startApp({
    stdout: new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
    stderr: output.stream,
    signalSource: new EventEmitter(),
    platform: 'linux',
    processState,
    getNetworkConfig: () => {
      throw new Error('Invalid test configuration.');
    },
    logger: { log() {} },
  });

  assert.equal(processState.exitCode, 1);
  assert.equal(output.stream.writableNeedDrain, true);
  await output.drain();

  assert.match(output.output, /^status: failed$/m);
  assert.match(output.output, /^error: Invalid test configuration\.$/m);
});

test('emits deterministic startup status and shuts down gracefully on SIGTERM', async () => {
  const child = spawn(process.execPath, [indexPath], {
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const getOutput = () => `stdout:\n${stdout}\nstderr:\n${stderr}`;

  try {
    await waitForReady(child, getOutput);

    child.kill('SIGTERM');
    const [code, signal] = await once(child, 'exit');

    // Windows Node versions differ on whether a signaled child is terminated
    // directly or reaches the JS signal handler, so accept either observable
    // outcome while still requiring the graceful status line when it applies.
    const gracefulTermination = signal === null && code === 0;
    const signalTermination = code === null && signal === 'SIGTERM';
    assert.ok(
      gracefulTermination || signalTermination,
      `unexpected exit: code=${String(code)} signal=${String(signal)}\n${getOutput()}`,
    );
    if (gracefulTermination) {
      assert.match(stdout, /^status: stopping signal=SIGTERM$/m);
    }
    assert.match(stdout, /^status: starting$/m);
    assert.match(stdout, /^status: ready$/m);
    assert.match(stdout, new RegExp(`^app: ${projectName}$`, 'm'));
    assert.equal(stderr, '');
  } finally {
    await ensureChildExited(child);
  }
});

test('shuts down gracefully on SIGINT', async () => {
  const child = spawn(process.execPath, [indexPath], {
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const getOutput = () => `stdout:\n${stdout}\nstderr:\n${stderr}`;

  try {
    await waitForReady(child, getOutput);

    child.kill('SIGINT');
    const [code, signal] = await once(child, 'exit');

    const gracefulTermination = signal === null && code === 0;
    const signalTermination = code === null && signal === 'SIGINT';
    assert.ok(
      gracefulTermination || signalTermination,
      `unexpected exit: code=${String(code)} signal=${String(signal)}\n${getOutput()}`,
    );
    if (gracefulTermination) {
      assert.match(stdout, /^status: stopping signal=SIGINT$/m);
    }
    assert.equal(stderr, '');
  } finally {
    await ensureChildExited(child);
  }
});

test('reports actionable startup failure and exits non-zero for invalid configuration', async () => {
  const child = spawn(process.execPath, [indexPath], {
    env: { ...process.env, STELLAR_HORIZON_URL: 'not-a-url' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  try {
    const [code, signal] = await once(child, 'exit');

    assert.equal(signal, null);
    assert.notEqual(code, 0);
    assert.match(stderr, /^status: failed$/m);
    assert.match(stderr, /Invalid STELLAR_HORIZON_URL URL\./);
  } finally {
    await ensureChildExited(child);
  }
});
