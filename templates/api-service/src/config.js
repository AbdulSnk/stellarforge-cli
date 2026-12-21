import { URL } from 'node:url';

const DEFAULTS = Object.freeze({
  host: '127.0.0.1',
  port: 3000,
  network: 'TESTNET',
});

const SUPPORTED_NETWORKS = Object.freeze({
  TESTNET: Object.freeze({
    horizonUrl: 'https://horizon-testnet.stellar.org',
    rpcUrl: 'https://soroban-testnet.stellar.org',
  }),
  LOCAL: Object.freeze({
    horizonUrl: 'http://127.0.0.1:8000',
    rpcUrl: 'http://127.0.0.1:8000/rpc',
  }),
});

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const MAINNET_ENDPOINT_HOSTS = new Set([
  'horizon.stellar.org',
  'soroban.stellar.org',
  'horizon-mainnet.stellar.org',
  'soroban-mainnet.stellar.org',
]);
const NON_TESTNET_HOST_PATTERN =
  /(?:^|[.-])(mainnet|pubnet|public|futurenet)(?:[.-]|$)/i;

export function isLoopbackHost(value) {
  if (typeof value !== 'string') {
    return false;
  }

  return LOOPBACK_HOSTS.has(value.trim().toLowerCase());
}

function isLoopbackHostname(hostname) {
  return LOOPBACK_HOSTNAMES.has(hostname);
}

function parseHost(value) {
  const host = (value ?? DEFAULTS.host).trim();

  if (host.length === 0) {
    throw new Error('API_HOST must not be empty.');
  }

  return host;
}

function parsePort(value) {
  if (value === undefined || value === null || value === '') {
    return DEFAULTS.port;
  }

  const trimmed = String(value).trim();
  const port = Number.parseInt(trimmed, 10);

  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    String(port) !== trimmed
  ) {
    throw new Error('API_PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function parseUrl(name, value) {
  if (typeof value !== 'string') {
    throw new Error(`${name} must be a string URL.`);
  }

  if (value.trim() !== value) {
    throw new Error(`${name} must not contain surrounding whitespace.`);
  }

  if (/\s/.test(value)) {
    throw new Error(`${name} must not contain whitespace.`);
  }

  if (value.includes('\\')) {
    throw new Error(`${name} must not contain backslashes.`);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL.`);
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${name} must use HTTPS or HTTP protocol.`);
  }

  if (!/^https?:\/\//i.test(value)) {
    throw new Error(
      `${name} must be an absolute URL using HTTPS or HTTP protocol.`,
    );
  }

  if (!url.hostname) {
    throw new Error(`${name} must include a hostname.`);
  }

  if (url.protocol !== 'https:' && !isLoopbackHostname(url.hostname)) {
    throw new Error(`${name} must use HTTPS unless it targets localhost.`);
  }

  const authority = value.slice(value.indexOf('//') + 2).split(/[/?#]/, 1)[0];
  if (authority.includes('@') || url.username || url.password) {
    throw new Error(`${name} must not contain embedded user credentials.`);
  }

  if (url.hash) {
    throw new Error(`${name} must not contain a fragment.`);
  }

  if (url.search) {
    throw new Error(`${name} must not contain a query string.`);
  }

  if (url.port && !/^\d+$/.test(url.port)) {
    throw new Error(`${name} must contain a valid port.`);
  }

  return url.toString().replace(/\/$/, '');
}

function parseNetwork(value) {
  const raw = value ?? DEFAULTS.network;
  const network = String(raw).trim().toUpperCase();

  if (network.length === 0) {
    throw new Error('STELLAR_NETWORK must not be empty.');
  }

  if (!Object.prototype.hasOwnProperty.call(SUPPORTED_NETWORKS, network)) {
    throw new Error(
      `STELLAR_NETWORK must be one of: ${Object.keys(SUPPORTED_NETWORKS).join(', ')}.`,
    );
  }

  return network;
}

function assertNetworkEndpointConsistency(network, name, urlValue) {
  const hostname = new URL(urlValue).hostname.toLowerCase().replace(/\.$/, '');

  if (
    network === 'TESTNET' &&
    (MAINNET_ENDPOINT_HOSTS.has(hostname) ||
      NON_TESTNET_HOST_PATTERN.test(hostname))
  ) {
    throw new Error(
      `${name} points to a non-Testnet Stellar endpoint; STELLAR_NETWORK=TESTNET requires Testnet endpoints.`,
    );
  }

  if (network === 'LOCAL' && !isLoopbackHostname(hostname)) {
    throw new Error(
      `${name} must target a loopback host when STELLAR_NETWORK=LOCAL.`,
    );
  }
}

function parseAllowedOrigins(value) {
  const raw = value === undefined || value === null ? '' : String(value).trim();

  if (raw.length === 0) {
    return Object.freeze([]);
  }

  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const origins = entries.map((entry, index) => {
    const label = `API_CORS_ALLOWED_ORIGINS entry ${index + 1}`;

    if (entry.includes('*')) {
      throw new Error(`${label} must be an explicit origin without wildcards.`);
    }

    let url;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`${label} must be a valid absolute origin.`);
    }

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error(`${label} must use HTTPS or HTTP protocol.`);
    }

    if (url.protocol !== 'https:' && !isLoopbackHostname(url.hostname)) {
      throw new Error(
        `${label} must use HTTPS unless it targets a loopback host (localhost, 127.0.0.1, or [::1]).`,
      );
    }

    if (
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        `${label} must be an origin without credentials, path, query, or fragment.`,
      );
    }

    if (url.origin === 'null') {
      throw new Error(`${label} must be a concrete origin, not null.`);
    }

    return url.origin;
  });

  return Object.freeze([...new Set(origins)]);
}

export function getConfig(env = globalThis.process.env) {
  const network = parseNetwork(env.STELLAR_NETWORK);
  const networkDefaults = SUPPORTED_NETWORKS[network];
  const horizonUrl = parseUrl(
    'STELLAR_HORIZON_URL',
    env.STELLAR_HORIZON_URL ?? networkDefaults.horizonUrl,
  );
  const rpcUrl = parseUrl(
    'STELLAR_RPC_URL',
    env.STELLAR_RPC_URL ?? networkDefaults.rpcUrl,
  );

  assertNetworkEndpointConsistency(network, 'STELLAR_HORIZON_URL', horizonUrl);
  assertNetworkEndpointConsistency(network, 'STELLAR_RPC_URL', rpcUrl);

  return {
    host: parseHost(env.API_HOST),
    port: parsePort(env.API_PORT),
    network,
    horizonUrl,
    rpcUrl,
    corsAllowedOrigins: parseAllowedOrigins(env.API_CORS_ALLOWED_ORIGINS),
  };
}
