import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createBackendServer,
  getBackendConfig,
  getPublicBindWarning,
  validateBackendConfig,
} from './server.js';

export const BACKEND_SHUTDOWN_TIMEOUT_MS = 5000;

export function installGracefulShutdown(server, options = {}) {
  const signalSource = options.signalSource ?? process;
  const timeoutMs = options.timeoutMs ?? BACKEND_SHUTDOWN_TIMEOUT_MS;
  const onShutdown = options.onShutdown;
  let shuttingDown = false;
  let forceTimer;

  const removeListeners = () => {
    signalSource.removeListener?.('SIGINT', handleSigint);
    signalSource.removeListener?.('SIGTERM', handleSigterm);
  };

  const closeServer = () =>
    new Promise((resolveClose) => {
      server.close(() => resolveClose());
    });

  const shutdown = async (signal) => {
    if (shuttingDown) {
      return shuttingDown;
    }

    const inProgress = (async () => {
      onShutdown?.(signal);
      try {
        forceTimer = setTimeout(() => {
          server.closeIdleConnections?.();
          server.closeAllConnections?.();
        }, timeoutMs);
        forceTimer.unref?.();

        await closeServer();
      } finally {
        if (forceTimer) {
          clearTimeout(forceTimer);
          forceTimer = undefined;
        }
        removeListeners();
      }
    })();

    shuttingDown = inProgress;
    return inProgress;
  };

  const handleSigint = () => {
    void shutdown('SIGINT');
  };
  const handleSigterm = () => {
    void shutdown('SIGTERM');
  };

  signalSource.on?.('SIGINT', handleSigint);
  signalSource.on?.('SIGTERM', handleSigterm);

  return {
    shutdown,
    cleanup: removeListeners,
    isShuttingDown: () => shuttingDown !== false,
  };
}

export function startBackend(
  env = globalThis.process.env,
  listen = (server, port, host) => server.listen(port, host),
  options = {},
) {
  const config = getBackendConfig(env);
  validateBackendConfig(config);
  const server = createBackendServer(env);
  const shutdown = installGracefulShutdown(server, options.shutdown);
  const warning = getPublicBindWarning(config);

  if (warning) {
    (options.warn ?? globalThis.console.warn)(warning);
  }

  // Listen failures (EADDRINUSE, invalid bind address, ...) are emitted as
  // asynchronously as an `error` event, after this function returns. Handle
  // them here so they produce a controlled, curated failure instead of an
  // unhandled EventEmitter error and a stack trace that the surrounding
  // try/catch cannot observe.
  server.on('error', (error) => {
    if (error && error.code === 'EADDRINUSE') {
      globalThis.console.error(
        `Unable to start backend: port ${config.port} is already in use.`,
      );
    } else if (
      error &&
      (error.code === 'EACCES' || error.code === 'EADDRNOTAVAIL')
    ) {
      globalThis.console.error(
        `Unable to start backend: cannot bind to ${config.host ?? '127.0.0.1'}:${config.port}.`,
      );
    } else {
      globalThis.console.error('Unable to start the backend.');
    }
    process.exitCode = 1;
  });

  const listener = listen(server, config.port, config.host);

  return { config, listener, server, shutdown };
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    startBackend();
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Backend startup failed.',
    );
    process.exitCode = 1;
  }
}
