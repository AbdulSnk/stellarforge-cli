import { resolve } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { getConfig, isLoopbackHost } from './config.js';
import { createApiServer } from './server.js';

export const SHUTDOWN_GRACE_MS = 10_000;

// Node.js treats timer delays above 2^31 - 1 ms as out of range and schedules
// them as near-immediate timers, which would force-close active requests
// almost immediately instead of honoring a long drain window.
export const MAX_SHUTDOWN_GRACE_MS = 2_147_483_647;

function resolveGraceMs(options) {
  const requested = options.graceMs;
  if (
    typeof requested === 'number' &&
    Number.isFinite(requested) &&
    requested > 0
  ) {
    return Math.min(requested, MAX_SHUTDOWN_GRACE_MS);
  }
  // Zero, negative, non-finite, and non-number values fall back to the
  // documented default; an over-maximum value is clamped so it cannot
  // trigger an immediate forced shutdown.
  return SHUTDOWN_GRACE_MS;
}

export function registerGracefulShutdown(server, options = {}) {
  const graceMs = resolveGraceMs(options);
  const signalSource = options.signalSource ?? globalThis.process;
  const platform = options.platform ?? globalThis.process.platform;
  const defaultSignals =
    platform === 'win32'
      ? ['SIGINT', 'SIGTERM', 'SIGBREAK']
      : ['SIGINT', 'SIGTERM'];
  const signals = (options.signals ?? defaultSignals).filter(
    (signal) => signal !== 'SIGBREAK' || platform === 'win32',
  );
  const exit = options.exit ?? ((code) => globalThis.process.exit(code));
  const logger = options.logger ?? globalThis.console;

  let shuttingDown = false;
  let finished = false;
  let forceTimer;

  const finish = () => {
    if (finished) {
      return;
    }

    finished = true;
    clearTimeout(forceTimer);
    exit(0);
  };

  const shutdown = () => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    for (const signal of signals) {
      signalSource.removeListener(signal, shutdown);
    }

    logger.info?.(
      `Shutting down; draining requests for up to ${graceMs}ms.`,
    );

    forceTimer = setTimeout(() => {
      server.closeAllConnections?.();
      finish();
    }, graceMs);
    forceTimer.unref?.();

    server.close(finish);
    server.closeIdleConnections?.();
  };

  for (const signal of signals) {
    signalSource.on(signal, shutdown);
  }

  return shutdown;
}

export function getPublicBindWarning(config) {
  if (isLoopbackHost(config?.host)) {
    return null;
  }

  return (
    'Warning: binding the API Service beyond loopback exposes unauthenticated starter endpoints. ' +
    'CORS is not authentication or authorization and does not protect direct API clients. ' +
    'Before public deployment, add authentication, rate limiting, TLS termination, and logging review.'
  );
}

export function startServer(options = {}) {
  const config = options.config ?? getConfig();
  const server = options.server ?? createApiServer();
  const warning = getPublicBindWarning(config);

  if (warning) {
    (options.warn ?? globalThis.console.warn)(warning);
  }

  // Listen failures (EADDRINUSE, invalid bind address, ...) are emitted as
  // asynchronously as an `error` event, after this function returns. Handle
  // them here so they produce a controlled, curated failure instead of an
  // unhandled EventEmitter error and a stack trace.
  server.on('error', (error) => {
    if (error && error.code === 'EADDRINUSE') {
      globalThis.console.error(
        `Unable to start {{projectName}}: port ${config.port} is already in use.`,
      );
    } else if (
      error &&
      (error.code === 'EACCES' || error.code === 'EADDRNOTAVAIL')
    ) {
      globalThis.console.error(
        `Unable to start {{projectName}}: cannot bind to ${config.host}:${config.port}.`,
      );
    } else {
      globalThis.console.error('Unable to start {{projectName}}.');
    }
    process.exitCode = 1;
  });

  server.listen(config.port, config.host, () => {
    globalThis.console.log(
      `{{projectName}} listening on http://${config.host}:${config.port}`,
    );

    registerGracefulShutdown(server, {
      signalSource: options.signalSource,
      logger: options.logger,
      graceMs: options.graceMs,
      exit: options.exit,
    });
  });

  return { config, server };
}

const entryPoint = globalThis.process.argv[1]
  ? resolve(globalThis.process.argv[1])
  : undefined;

if (entryPoint && fileURLToPath(import.meta.url) === entryPoint) {
  startServer();
}
