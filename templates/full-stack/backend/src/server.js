import { Buffer } from 'node:buffer';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { URL } from 'node:url';
import { TextDecoder } from 'node:util';

/**
 * Maximum request body size accepted by the backend (64 KiB).
 * Requests exceeding this bound are rejected before unbounded memory buffering.
 */
export const MAX_REQUEST_BODY_BYTES = 64 * 1024;

export const BASELINE_SECURITY_HEADERS = Object.freeze({
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
});

export const STATIC_MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
});

export const BACKEND_DEFAULTS = Object.freeze({
  host: '127.0.0.1',
  network: 'TESTNET',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  port: 3000,
});

const SUPPORTED_NETWORK = 'TESTNET';
const TESTNET_ENDPOINT_HOSTS = Object.freeze({
  STELLAR_HORIZON_URL: 'horizon-testnet.stellar.org',
  STELLAR_RPC_URL: 'soroban-testnet.stellar.org',
});
const MAINNET_ENDPOINT_HOSTS = new Set([
  'horizon.stellar.org',
  'soroban.stellar.org',
  'horizon-mainnet.stellar.org',
  'soroban-mainnet.stellar.org',
]);
const NON_TESTNET_ENDPOINT_HOST_PATTERN =
  /(?:^|[.-])(mainnet|pubnet|public|futurenet)(?:[.-]|$)/i;
const STATIC_ASSET_OPEN_FLAGS =
  constants.O_RDONLY |
  (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
const STATIC_ASSET_FS = {
  close: closeSync,
  fstat: fstatSync,
  lstat: lstatSync,
  open: openSync,
  read: readFileSync,
  realpath: realpathSync,
};

function isPathContained(rootPath, targetPath) {
  const relativePath = relative(rootPath, targetPath);
  return (
    relativePath === '' ||
    (relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`) &&
      !isAbsolute(relativePath))
  );
}

function isSamePath(leftPath, rightPath) {
  return (
    relative(leftPath, rightPath) === '' && relative(rightPath, leftPath) === ''
  );
}

function hasSameFileIdentity(left, right) {
  // Node's Windows lstat/fstat file IDs are not consistently comparable.
  return (
    globalThis.process.platform === 'win32' ||
    (left.dev === right.dev && left.ino === right.ino)
  );
}

function readStaticAsset(staticDir, relativeAssetPath, fileSystem) {
  let descriptor;
  try {
    const rootEntry = fileSystem.lstat(staticDir);
    if (rootEntry.isSymbolicLink() || !rootEntry.isDirectory()) {
      return undefined;
    }

    const rootPath = fileSystem.realpath(staticDir);
    const canonicalRootEntry = fileSystem.lstat(rootPath);
    if (
      canonicalRootEntry.isSymbolicLink() ||
      !canonicalRootEntry.isDirectory() ||
      !hasSameFileIdentity(rootEntry, canonicalRootEntry)
    ) {
      return undefined;
    }

    const targetPath = resolve(rootPath, relativeAssetPath);
    if (
      !isPathContained(rootPath, targetPath) ||
      isSamePath(rootPath, targetPath)
    ) {
      return undefined;
    }

    const inspectedEntries = [{ path: rootPath, metadata: canonicalRootEntry }];
    const targetParts = relative(rootPath, targetPath).split(sep);
    let currentPath = rootPath;
    for (let index = 0; index < targetParts.length; index += 1) {
      currentPath = resolve(currentPath, targetParts[index]);
      const metadata = fileSystem.lstat(currentPath);
      const isFile = index === targetParts.length - 1;
      if (
        metadata.isSymbolicLink() ||
        (isFile ? !metadata.isFile() : !metadata.isDirectory())
      ) {
        return undefined;
      }
      inspectedEntries.push({ path: currentPath, metadata });
    }

    const canonicalTarget = fileSystem.realpath(targetPath);
    if (!isPathContained(rootPath, canonicalTarget)) {
      return undefined;
    }

    descriptor = fileSystem.open(canonicalTarget, STATIC_ASSET_OPEN_FLAGS);
    const openedFile = fileSystem.fstat(descriptor);
    if (
      !openedFile.isFile() ||
      !hasSameFileIdentity(
        inspectedEntries[inspectedEntries.length - 1].metadata,
        openedFile,
      )
    ) {
      return undefined;
    }

    const currentRoot = fileSystem.lstat(staticDir);
    if (
      currentRoot.isSymbolicLink() ||
      !currentRoot.isDirectory() ||
      !hasSameFileIdentity(rootEntry, currentRoot) ||
      !isSamePath(fileSystem.realpath(staticDir), rootPath)
    ) {
      return undefined;
    }

    for (let index = 0; index < inspectedEntries.length; index += 1) {
      const entry = inspectedEntries[index];
      const currentEntry = fileSystem.lstat(entry.path);
      const isFile = index === inspectedEntries.length - 1;
      if (
        currentEntry.isSymbolicLink() ||
        (isFile ? !currentEntry.isFile() : !currentEntry.isDirectory()) ||
        !hasSameFileIdentity(entry.metadata, currentEntry)
      ) {
        return undefined;
      }
    }

    const currentTarget = fileSystem.realpath(targetPath);
    const currentFile = fileSystem.lstat(canonicalTarget);
    if (
      !isPathContained(rootPath, currentTarget) ||
      !isSamePath(canonicalTarget, currentTarget) ||
      currentFile.isSymbolicLink() ||
      !currentFile.isFile() ||
      !hasSameFileIdentity(openedFile, currentFile)
    ) {
      return undefined;
    }

    return fileSystem.read(descriptor);
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) {
      fileSystem.close(descriptor);
    }
  }
}

export class BackendConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackendConfigurationError';
  }
}

function parseHost(value) {
  if (value === undefined || value === null) {
    return BACKEND_DEFAULTS.host;
  }

  return typeof value === 'string' ? value.trim() : '';
}

function parsePort(value) {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return Number.NaN;
  }

  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    return Number.NaN;
  }

  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : Number.NaN;
}

function parseEndpoint(name, value, errors) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    errors.push(`${name} must be an absolute http(s) URL.`);
    return undefined;
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    errors.push(`${name} must be an absolute http(s) URL.`);
    return undefined;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    errors.push(`${name} must use http or https.`);
  }
  if (
    parsed.protocol === 'http:' &&
    !isLocalDevelopmentHostname(parsed.hostname)
  ) {
    errors.push(`${name} must use HTTPS unless it targets a loopback host.`);
    return undefined;
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    errors.push(`${name} must not contain embedded credentials.`);
  }
  if (parsed.hostname.length === 0) {
    errors.push(`${name} must include a host.`);
  }

  return parsed;
}

function isLocalDevelopmentHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === 'localhost' || normalized.endsWith('.localhost')) {
    return true;
  }
  if (isIP(normalized) === 4) {
    return normalized.startsWith('127.');
  }
  return normalized === '::1';
}

export function validateBackendConfig(config) {
  const errors = [];
  const network =
    typeof config?.network === 'string'
      ? config.network.trim().toUpperCase()
      : '';

  if (typeof config?.host !== 'string' || config.host.trim().length === 0) {
    errors.push('BACKEND_HOST must not be empty.');
  }
  if (
    !Number.isInteger(config?.port) ||
    config.port < 1 ||
    config.port > 65535
  ) {
    errors.push('BACKEND_PORT must be a decimal integer from 1 to 65535.');
  }
  if (network !== SUPPORTED_NETWORK) {
    errors.push('STELLAR_NETWORK must be TESTNET for this starter.');
  }

  const endpoints = [
    ['STELLAR_HORIZON_URL', config?.horizonUrl],
    ['STELLAR_RPC_URL', config?.rpcUrl],
  ];

  for (const [name, value] of endpoints) {
    const parsed = parseEndpoint(name, value, errors);
    if (!parsed || network !== SUPPORTED_NETWORK) {
      continue;
    }

    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    const isKnownNonTestnetEndpoint =
      MAINNET_ENDPOINT_HOSTS.has(hostname) ||
      NON_TESTNET_ENDPOINT_HOST_PATTERN.test(hostname);
    const isCanonicalTestnetEndpoint =
      TESTNET_ENDPOINT_HOSTS[name] === hostname;
    const isApprovedCustomEndpoint =
      config?.allowCustomTestnetEndpoints === true;

    if (
      isKnownNonTestnetEndpoint ||
      (!isCanonicalTestnetEndpoint &&
        !isLocalDevelopmentHostname(hostname) &&
        !isApprovedCustomEndpoint)
    ) {
      errors.push(
        `${name} points to a non-Testnet Stellar endpoint; this starter supports TESTNET only.`,
      );
    }
  }

  if (errors.length > 0) {
    throw new BackendConfigurationError(
      `Invalid Full Stack backend configuration:\n- ${errors.join('\n- ')}`,
    );
  }

  return config;
}

function isLoopbackHost(value) {
  if (typeof value !== 'string') {
    return false;
  }

  return new Set(['localhost', '127.0.0.1', '::1', '[::1]']).has(
    value.trim().toLowerCase(),
  );
}

function parseRequestHost(hostHeader) {
  if (typeof hostHeader !== 'string') {
    return null;
  }

  const host = hostHeader.trim();
  if (
    host.length === 0 ||
    host !== hostHeader ||
    /[\u0000-\u0020\u007f,/?#@]/u.test(host)
  ) {
    return null;
  }

  let hostname;
  let port;
  if (host.startsWith('[')) {
    const match = host.match(/^\[([^\]]+)\](?::(\d+))?$/u);
    if (!match || isIP(match[1]) !== 6) {
      return null;
    }
    hostname = match[1].toLowerCase();
    port = match[2];
  } else {
    if (host.includes(':')) {
      if (host.indexOf(':') !== host.lastIndexOf(':')) {
        return null;
      }
      const separator = host.lastIndexOf(':');
      hostname = host.slice(0, separator);
      port = host.slice(separator + 1);
      if (!/^\d+$/.test(port)) {
        return null;
      }
    } else {
      hostname = host;
    }

    if (/^[0-9.]+$/u.test(hostname) && isIP(hostname) !== 4) {
      return null;
    }
    if (isIP(hostname) !== 4) {
      const dnsName = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
      if (
        dnsName.length === 0 ||
        dnsName.length > 253 ||
        dnsName
          .split('.')
          .some(
            (label) =>
              label.length === 0 ||
              label.length > 63 ||
              !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
          )
      ) {
        return null;
      }
    }
  }

  if (port !== undefined) {
    const numericPort = Number(port);
    if (!/^\d+$/.test(port) || numericPort < 1 || numericPort > 65535) {
      return null;
    }
  }

  return { hostname, port };
}

function normalizeAuthorityHostname(hostname) {
  const unwrapped =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;
  return unwrapped.toLowerCase().replace(/\.$/u, '');
}

function validateRequestTarget(requestUrl, hostHeader) {
  if (
    typeof requestUrl !== 'string' ||
    requestUrl.length === 0 ||
    /[\u0000-\u0020\u007f#\\]/u.test(requestUrl) ||
    /%(?![0-9A-Fa-f]{2})/u.test(requestUrl)
  ) {
    return null;
  }

  const authority = parseRequestHost(hostHeader);
  if (!authority) {
    return null;
  }

  if (requestUrl.startsWith('/')) {
    if (requestUrl.startsWith('//')) {
      return null;
    }
    try {
      const parsed = new URL(requestUrl, 'http://request.invalid');
      if (
        parsed.hostname !== 'request.invalid' &&
        parsed.host !== 'request.invalid'
      ) {
        return null;
      }
      return parsed.pathname;
    } catch {
      return null;
    }
  }

  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return null;
  }

  const targetHostname = normalizeAuthorityHostname(parsed.hostname);
  const hostHostname = normalizeAuthorityHostname(authority.hostname);
  const defaultPort = parsed.protocol === 'http:' ? '80' : '443';
  const targetPort = parsed.port || defaultPort;
  const hostPort = authority.port || defaultPort;
  if (targetHostname !== hostHostname || targetPort !== hostPort) {
    return null;
  }

  return parsed.pathname;
}

export function getPublicBindWarning(config) {
  if (isLoopbackHost(config?.host)) {
    return null;
  }

  return (
    'Warning: binding the Full Stack backend beyond loopback exposes unauthenticated starter endpoints. ' +
    'CORS is not authentication or authorization and does not protect direct API clients. ' +
    'Before public deployment, add authentication, rate limiting, TLS termination, and a logging review.'
  );
}

export function getBackendConfig(env = globalThis.process.env) {
  return {
    host: parseHost(env.BACKEND_HOST),
    network: env.STELLAR_NETWORK ?? BACKEND_DEFAULTS.network,
    horizonUrl: env.STELLAR_HORIZON_URL ?? BACKEND_DEFAULTS.horizonUrl,
    rpcUrl: env.STELLAR_RPC_URL ?? BACKEND_DEFAULTS.rpcUrl,
    allowCustomTestnetEndpoints:
      env.STELLAR_ALLOW_CUSTOM_TESTNET_ENDPOINTS === 'true',
    port: parsePort(env.BACKEND_PORT ?? BACKEND_DEFAULTS.port),
  };
}

/**
 * Versioned public health contract.
 *
 * Keep this payload independent of runtime configuration and implementation
 * details so generated frontends can rely on a stable, minimal response.
 */
export const HEALTH_CONTRACT_VERSION = 1;

export function createHealthPayload() {
  return {
    status: 'ok',
    version: HEALTH_CONTRACT_VERSION,
  };
}

export function createHealthUnavailablePayload() {
  return {
    status: 'unavailable',
    version: HEALTH_CONTRACT_VERSION,
  };
}

export function sendResponse(response, statusCode, headers = {}, body) {
  response.writeHead(statusCode, {
    ...BASELINE_SECURITY_HEADERS,
    ...headers,
  });
  response.end(body);
}

export function sendJson(response, statusCode, payload, extraHeaders = {}) {
  sendResponse(
    response,
    statusCode,
    { 'content-type': 'application/json', ...extraHeaders },
    JSON.stringify(payload),
  );
}

/**
 * Reads and validates a JSON request body with a strict size boundary.
 * Returns the parsed JSON payload, or null if the request was rejected.
 */
export async function readJsonBody(
  request,
  response,
  maxBytes = MAX_REQUEST_BODY_BYTES,
) {
  const contentType = request.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    sendJson(response, 415, { error: 'unsupported_media_type' });
    return null;
  }

  const contentLengthHeader = request.headers['content-length'];
  if (contentLengthHeader !== undefined) {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      sendJson(response, 413, { error: 'payload_too_large' });
      request.destroy();
      return null;
    }
  }

  return new Promise((resolveBody) => {
    let receivedBytes = 0;
    const chunks = [];
    let exceeded = false;
    let settled = false;

    const cleanup = () => {
      chunks.length = 0;
      request.off?.('data', onData);
      request.off?.('end', onEnd);
      request.off?.('error', onError);
      request.off?.('aborted', onAborted);
    };

    const settle = (value) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolveBody(value);
    };

    const onData = (chunk) => {
      if (settled || exceeded) return;
      receivedBytes += chunk.length;
      if (receivedBytes > maxBytes) {
        exceeded = true;
        request.destroy();
        if (!response.destroyed) {
          sendJson(response, 413, { error: 'payload_too_large' });
        }
        settle(null);
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled || exceeded) return;
      try {
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(
          Buffer.concat(chunks),
        );
        if (raw.trim().length === 0) {
          settle({});
          return;
        }
        const parsed = JSON.parse(raw);
        settle(parsed);
      } catch {
        if (!response.destroyed) {
          sendJson(response, 400, { error: 'malformed_json' });
        }
        settle(null);
      }
    };

    const onError = () => {
      if (!settled && !exceeded) {
        if (!response.destroyed) {
          sendJson(response, 400, { error: 'bad_request' });
        }
        settle(null);
      }
    };

    const onAborted = () => {
      settle(null);
    };

    request.on('data', onData);
    request.on('end', onEnd);
    request.on('error', onError);
    request.on('aborted', onAborted);
  });
}

export function createRequestHandler(
  env = globalThis.process.env,
  options = {},
) {
  const maxBodyBytes =
    Number.isInteger(options.maxBodyBytes) && options.maxBodyBytes > 0
      ? options.maxBodyBytes
      : MAX_REQUEST_BODY_BYTES;

  const staticDir = resolve(
    options.staticDir ??
      resolve(import.meta.dirname, '..', '..', 'frontend', 'src'),
  );
  const staticFileSystem = options.staticFs ?? STATIC_ASSET_FS;

  // Build the route table on a null prototype so route lookup can never
  // resolve inherited Object.prototype members (e.g. `/constructor`,
  // `/toString`) as if they were registered routes. Object.assign copies the
  // caller-supplied options.routes own properties, preserving extension.
  const routes = Object.assign(
    Object.create(null),
    {
      '/health': {
        methods: ['GET', 'HEAD'],
        handler: (_request, response) => {
          sendJson(response, 200, createHealthPayload(env));
        },
      },
      '/api/echo': {
        methods: ['POST'],
        handler: async (request, response) => {
          const body = await readJsonBody(request, response, maxBodyBytes);
          if (body !== null) {
            sendJson(response, 200, { status: 'ok', data: body });
          }
        },
      },
    },
    options.routes,
  );

  return async (request, response) => {
    const method = request.method ?? 'GET';
    const pathname = validateRequestTarget(
      request.url ?? '/',
      request.headers.host,
    );
    if (pathname === null) {
      sendJson(response, 400, { error: 'bad_request' });
      return;
    }

    // Reject early if declared Content-Length exceeds max limit
    const contentLengthHeader = request.headers['content-length'];
    if (contentLengthHeader !== undefined) {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
        sendJson(response, 413, { error: 'payload_too_large' });
        request.destroy();
        return;
      }
    }

    const route = Object.hasOwn(routes, pathname)
      ? routes[pathname]
      : undefined;
    if (route) {
      const routeMethod =
        method === 'HEAD' && route.methods.includes('GET') ? 'GET' : method;
      if (!route.methods.includes(routeMethod)) {
        sendJson(
          response,
          405,
          { error: 'method_not_allowed' },
          { allow: route.methods.join(', ') },
        );
        return;
      }

      try {
        await route.handler(request, response);
      } catch {
        // Avoid exposing internal errors or sensitive information.
        if (response.destroyed || response.writableEnded) {
          return;
        }

        if (response.headersSent) {
          response.destroy();
          return;
        }

        if (pathname === '/health') {
          sendJson(response, 503, createHealthUnavailablePayload());
          return;
        }

        sendJson(response, 500, { error: 'internal_error' });
      }

      return;
    }

    // Serve static assets for GET and HEAD requests.
    const isStaticRequest = method === 'GET' || method === 'HEAD';

    if (isStaticRequest) {
      const relativeAssetPath = pathname.replace(/^\/+/, '');

      if (!relativeAssetPath) {
        // Continue to the existing 404 handling.
      } else {
        const targetPath = resolve(staticDir, relativeAssetPath);
        const extension = extname(targetPath).toLowerCase();
        const contentType = STATIC_MIME_TYPES[extension];

        if (contentType) {
          try {
            const content = readStaticAsset(
              staticDir,
              relativeAssetPath,
              staticFileSystem,
            );

            if (content !== undefined) {
              sendResponse(
                response,
                200,
                {
                  'content-type': contentType,
                  'cache-control': 'no-cache',
                },
                method === 'HEAD' ? undefined : content,
              );

              return;
            }
          } catch {
            // Missing or inaccessible assets fall through to 404.
          }
        }
      }
    }

    // No matching route or static asset was found.
    sendJson(response, 404, { error: 'not_found' });
  };
}

export function createBackendServer(
  env = globalThis.process.env,
  options = {},
) {
  const requestHandler = createRequestHandler(env, options);

  return createServer(requestHandler);
}
