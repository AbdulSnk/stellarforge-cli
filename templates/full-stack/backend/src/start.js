import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createBackendServer,
  getBackendConfig,
  getPublicBindWarning,
  validateBackendConfig,
} from './server.js';

export const BACKEND_SHUTDOWN_TIMEOUT_MS = 5000;
export const BACKEND_MAX_SHUTDOWN_TIMEOUT_MS = 2_147_483_647;
export const MAX_BACKEND_SHUTDOWN_TIMEOUT_MS = BACKEND_MAX_SHUTDOWN_TIMEOUT_MS;
export const BACKEND_SHUTDOWN_TIMEOUT_MAX_MS = BACKEND_MAX_SHUTDOWN_TIMEOUT_MS;

export function resolveShutdownTimeoutMs(requested) {
  if (
    typeof requested === 'number' &&
    Number.isFinite(requested) &&
    Number.isInteger(requested) &&
    requested > 0
  ) {
    return Math.min(requested, BACKEND_MAX_SHUTDOWN_TIMEOUT_MS);
  }

  return BACKEND_SHUTDOWN_TIMEOUT_MS;
}

export function installGracefulShutdown(server, options = {}) {
  const signalSource = options.signalSource ?? process;
  const timeoutMs = resolveShutdownTimeoutMs(options.timeoutMs);
  const onShutdown = options.onShutdown;
  let shuttingDown = false;
  let forceTimer;

  const clearForceTimer = () => {
    if (forceTimer) {
      clearTimeout(forceTimer);
      forceTimer = undefined;
    }
  };

  const removeListeners = () => {
    clearForceTimer();
    signalSource.removeListener?.('SIGINT', handleSigint);
    signalSource.removeListener?.('SIGTERM', handleSigterm);
    signalSource.removeListener?.('SIGBREAK', handleSigbreak);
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
  const handleSigbreak = () => {
    void shutdown('SIGBREAK');
  };

  signalSource.on?.('SIGINT', handleSigint);
  signalSource.on?.('SIGTERM', handleSigterm);
  const platform = options.platform ?? globalThis.process?.platform;
  if (platform === 'win32' || signalSource !== globalThis.process) {
    signalSource.on?.('SIGBREAK', handleSigbreak);
  }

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

  const startup = { status: 'starting' };

  // Listen failures (EADDRINUSE, invalid bind address, ...) are emitted as
  // asynchronously as an `error` event, after this function returns. Handle
  // them here so they produce a controlled, curated failure instead of an
  // unhandled EventEmitter error and a stack trace that the surrounding
  // try/catch cannot observe.
  const markStartupFailed = () => {
    if (startup.status === 'failed') {
      return;
    }
    startup.status = 'failed';
    server.startupStatus = 'failed';
    shutdown.cleanup();
  };

  server.once?.('listening', () => {
    startup.status = 'running';
    server.startupStatus = 'running';
  });

  server.on('error', (error) => {
    markStartupFailed();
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

  let listener;
  try {
    listener = listen(server, config.port, config.host);
    if (listener && typeof listener.then === 'function') {
      Promise.resolve(listener).then(() => {
        if (startup.status === 'starting') {
          startup.status = 'running';
          server.startupStatus = 'running';
        }
      }).catch(() => {
        markStartupFailed();
        globalThis.console.error('Unable to start the backend.');
        globalThis.process.exitCode = 1;
      });
    }
  } catch (error) {
    markStartupFailed();
    globalThis.process.exitCode = 1;
    throw error;
  }

  return {
    config,
    listener,
    server,
    shutdown,
    get status() {
      return startup.status;
    },
    get startupStatus() {
      return startup.status;
    },
  };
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
