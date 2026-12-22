const DEFAULT_HORIZON_URL = 'https://horizon-testnet.stellar.org';
const DEFAULT_RPC_URL = 'https://soroban-testnet.stellar.org';
const DEFAULT_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
const LOCAL_NETWORK_PASSPHRASE = 'Standalone Network ; February 2017';

export const SUPPORTED_NETWORKS = Object.freeze({
  testnet: Object.freeze({
    horizonUrl: DEFAULT_HORIZON_URL,
    rpcUrl: DEFAULT_RPC_URL,
    networkPassphrase: DEFAULT_NETWORK_PASSPHRASE,
  }),
  local: Object.freeze({
    horizonUrl: 'http://127.0.0.1:8000',
    rpcUrl: 'http://127.0.0.1:8000/rpc',
    networkPassphrase: LOCAL_NETWORK_PASSPHRASE,
  }),
});

export const DEFAULT_NETWORK = 'testnet';

// Accept ordinary objects and null-prototype records only. Arrays, Date, Map,
// and custom-prototype objects are rejected.
function isPlainObject(value) {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readEnv(env) {
  if (env === undefined) {
    return {};
  }
  if (env !== globalThis.process?.env && !isPlainObject(env)) {
    throw new TypeError('Network configuration must be provided as a plain object.');
  }
  return env;
}

function resolveNetworkIdentifier(env) {
  const raw = env.STELLAR_NETWORK;
  if (raw === undefined || raw === null) {
    return DEFAULT_NETWORK;
  }
  if (typeof raw !== 'string') {
    throw new TypeError('STELLAR_NETWORK must be a string.');
  }
  const identifier = raw.trim().toLowerCase();
  if (identifier === '') {
    throw new TypeError('STELLAR_NETWORK must not be empty.');
  }
  if (!Object.prototype.hasOwnProperty.call(SUPPORTED_NETWORKS, identifier)) {
    throw new TypeError(
      `Unsupported network "${identifier}". Supported STELLAR_NETWORK values: ${Object.keys(SUPPORTED_NETWORKS).join(', ')}.`,
    );
  }
  return identifier;
}

function validateEndpoint(label, value) {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} must be a string URL.`);
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    throw new TypeError(`${label} must not be empty.`);
  }

  let parsed;
  try {
    parsed = new globalThis.URL(trimmed);
  } catch {
    // Do not echo the input: URLs may contain credentials.
    if (/^[a-z][a-z0-9+.-]*:\/\/$/i.test(trimmed)) {
      throw new TypeError(`${label} must include a hostname.`);
    }
    throw new TypeError(`Invalid ${label} URL.`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' ) {
    throw new TypeError(
      `${label} must use the https: or http: protocol.`,
    );
  }

  if (parsed.hostname === '') {
    throw new TypeError(`${label} must include a hostname.`);
  }

  const hostname = parsed.hostname.toLowerCase();
  const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (parsed.protocol === 'http:' && !loopbackHosts.has(hostname)) {
    throw new TypeError(
      `${label} must use HTTPS unless it targets a loopback host (localhost, 127.0.0.1, or [::1]).`,
    );
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new TypeError(
      `${label} must not embed credentials; provide authentication out of band.`,
    );
  }

  if (parsed.search !== '' || parsed.hash !== '') {
    throw new TypeError(`${label} must not include a query string or fragment.`);
  }

  return parsed.toString().replace(/\/$/, '');
}

function resolveEndpoint(label, override, defaultValue) {
  if (override === undefined || override === null) {
    return defaultValue;
  }
  return validateEndpoint(label, override);
}

function resolvePassphrase(override, defaultValue) {
  if (override === undefined || override === null) {
    return defaultValue;
  }
  if (typeof override !== 'string') {
    throw new TypeError('STELLAR_NETWORK_PASSPHRASE must be a string.');
  }
  const trimmed = override.trim();
  if (trimmed === '') {
    throw new TypeError('STELLAR_NETWORK_PASSPHRASE must not be empty.');
  }
  return trimmed;
}

function assertNetworkConsistency(network, config) {
  const endpointChecks = [
    ['STELLAR_HORIZON_URL', config.horizonUrl],
    ['STELLAR_RPC_URL', config.rpcUrl],
  ];
  for (const [name, value] of endpointChecks) {
    const host = new globalThis.URL(value).hostname.toLowerCase();
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
    if (network === 'local' && !isLocalHost) {
      throw new TypeError(`${name} must target a local endpoint when STELLAR_NETWORK=local.`);
    }
    if (network === 'testnet' && isLocalHost) {
      throw new TypeError(`${name} must not target a local endpoint when STELLAR_NETWORK=testnet.`);
    }
  }
}

export function getNetworkConfig(source = globalThis.process.env) {
  const env = readEnv(source);
  const network = resolveNetworkIdentifier(env);
  const defaults = SUPPORTED_NETWORKS[network];

  const config = {
    network,
    horizonUrl: resolveEndpoint(
      'STELLAR_HORIZON_URL',
      env.STELLAR_HORIZON_URL,
      defaults.horizonUrl,
    ),
    rpcUrl: resolveEndpoint(
      'STELLAR_RPC_URL',
      env.STELLAR_RPC_URL,
      defaults.rpcUrl,
    ),
    networkPassphrase: resolvePassphrase(
      env.STELLAR_NETWORK_PASSPHRASE,
      defaults.networkPassphrase,
    ),
  };
  assertNetworkConsistency(network, config);
  return config;
}
