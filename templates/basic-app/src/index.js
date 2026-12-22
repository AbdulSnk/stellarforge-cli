import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getNetworkConfig } from './network.js';

function writeLine(stream, message) {
  stream.write(`${message}\n`);
}

export function startApp(options = {}) {
  const processState = options.processState ?? globalThis.process;
  const stdout = options.stdout ?? processState.stdout;
  const stderr = options.stderr ?? processState.stderr;
  const signalSource = options.signalSource ?? processState;
  const platform = options.platform ?? processState.platform;
  const readNetworkConfig = options.getNetworkConfig ?? getNetworkConfig;
  const setIntervalFn = options.setInterval ?? globalThis.setInterval;
  const clearIntervalFn = options.clearInterval ?? globalThis.clearInterval;
  const logger = options.logger ?? globalThis.console;
  let heartbeat;
  let stopping = false;

  function shutdown(signal) {
    if (stopping) {
      return;
    }

    stopping = true;
    if (heartbeat !== undefined) {
      clearIntervalFn(heartbeat);
    }
    writeLine(stdout, `status: stopping signal=${signal}`);
  }

  signalSource.once('SIGINT', () => shutdown('SIGINT'));
  signalSource.once('SIGTERM', () => shutdown('SIGTERM'));
  if (platform === 'win32') {
    signalSource.once('SIGBREAK', () => shutdown('SIGBREAK'));
  }

  try {
    writeLine(stdout, 'status: starting');
    const network = readNetworkConfig();

    if (
      typeof network.networkPassphrase !== 'string' ||
      network.networkPassphrase.trim().length === 0
    ) {
      throw new Error('STELLAR_NETWORK_PASSPHRASE must not be empty.');
    }

    const horizonUrl = assertConfiguredUrl(
      'STELLAR_HORIZON_URL',
      network.horizonUrl,
    );
    const rpcUrl = assertConfiguredUrl('STELLAR_RPC_URL', network.rpcUrl);

    heartbeat = setIntervalFn(() => {}, 60_000);

    writeLine(stdout, 'status: ready');
    writeLine(stdout, 'app: {{projectName}}');
    writeLine(
      stdout,
      'info: Configured for Stellar Testnet. No listening socket is opened.',
    );
    writeLine(stdout, `horizonUrl: ${horizonUrl}`);
    writeLine(stdout, `rpcUrl: ${rpcUrl}`);

    logger.log(
      `{{projectName}} is configured for the ${network.network} Stellar network.`,
    );
    logger.log(`Horizon: ${network.horizonUrl}`);
    logger.log(`RPC: ${network.rpcUrl}`);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown startup failure.';
    writeLine(stderr, 'status: failed');
    writeLine(stderr, `error: ${message}`);
    processState.exitCode = 1;
  }
}

function assertConfiguredUrl(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL.`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must use HTTP or HTTPS.`);
  }

  return url.toString().replace(/\/$/, '');
}

const entryPoint = globalThis.process.argv[1]
  ? resolve(globalThis.process.argv[1])
  : undefined;

if (entryPoint && fileURLToPath(import.meta.url) === entryPoint) {
  startApp();
}
