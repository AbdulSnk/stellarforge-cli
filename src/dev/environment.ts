export const SAFE_ENVIRONMENT_KEYS = [
  'PATH',
  'PATHEXT',
  'SystemRoot',
  'ComSpec',
  'HOME',
  'USERPROFILE',
  'TMPDIR',
  'TMP',
  'TEMP',
  'CARGO_HOME',
  'RUSTUP_HOME',
  'CARGO_TARGET_DIR',
  'TERM',
  'COLORTERM',
  'NO_COLOR',
  'FORCE_COLOR',
  'CI',
  'NODE_ENV',
  'PORT',
  'API_HOST',
  'API_PORT',
  'BACKEND_PORT',
  'STELLAR_NETWORK',
  'STELLAR_HORIZON_URL',
  'STELLAR_RPC_URL',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'NODE_EXTRA_CA_CERTS',
] as const;

export const DETERMINISTIC_LOCALE_ENVIRONMENT = {
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  LANGUAGE: 'C',
} as const;

const CREDENTIAL_KEY_PATTERN =
  /(?:SECRET|TOKEN|PASSWORD|PASSPHRASE|CREDENTIAL|PRIVATE[_-]?KEY|API[_-]?KEY|ACCESS[_-]?KEY|AUTH)/i;
// Query parameter names whose values are treated as sensitive URL credentials.
const SENSITIVE_URL_QUERY_KEY =
  /^(?:token|access_token|id_token|refresh_token|api[_-]?key|apikey|auth|authorization|signature|sig|jwt|password|passphrase|secret|client_secret)$/i;

function normalizeEnvironmentKey(key: string): string {
  return key.toLowerCase();
}

function copySafeValue(
  source: NodeJS.ProcessEnv,
  target: NodeJS.ProcessEnv,
  canonicalKey: string,
): void {
  const normalized = normalizeEnvironmentKey(canonicalKey);
  let match: string | undefined;

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || normalizeEnvironmentKey(key) !== normalized) {
      continue;
    }

    if (key === canonicalKey) {
      match = value;
      break;
    }

    if (match === undefined) {
      match = value;
    }
  }

  if (match !== undefined) {
    target[canonicalKey] = match;
  }
}

export function isSafeEnvironmentKey(key: string): boolean {
  const normalized = normalizeEnvironmentKey(key);
  return SAFE_ENVIRONMENT_KEYS.some(
    (safeKey) => normalizeEnvironmentKey(safeKey) === normalized,
  );
}

export function isCredentialEnvironmentKey(key: string): boolean {
  return CREDENTIAL_KEY_PATTERN.test(key);
}

export function buildSafeChildEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};

  for (const key of SAFE_ENVIRONMENT_KEYS) {
    copySafeValue(source, environment, key);
  }

  for (const [key, value] of Object.entries(DETERMINISTIC_LOCALE_ENVIRONMENT)) {
    environment[key] = value;
  }

  return environment;
}

// Explicit resource budget for parent-environment value redaction. Credential
// values and credential-bearing URL components are prioritized over generic
// long values. Exceeding either bound switches the redactor to fail-closed
// mode (whole-line placeholder), so no unbudgeted raw value is printed.
export const MAX_REDACTION_PATTERNS = 256;
export const MAX_REDACTION_PATTERN_TOTAL_BYTES = 64 * 1024;
export const MIN_GENERIC_REDACTION_VALUE_LENGTH = 8;

export interface EnvironmentRedactionPlan {
  readonly values: readonly string[];
  readonly totalBytes: number;
  readonly failClosed: boolean;
}

interface RedactionCandidate {
  readonly value: string;
  readonly credential: boolean;
  readonly bytes: number;
}

/**
 * Builds the bounded set of parent-environment values that must be redacted
 * from child output. Credential-named variables and credential-bearing URL
 * components take priority over generic long values. If the pattern budget is
 * exceeded, callers must withhold output rather than risk leaking a value.
 */
export function collectEnvironmentRedactionPlan(
  source: NodeJS.ProcessEnv = process.env,
): EnvironmentRedactionPlan {
  const byValue = new Map<string, RedactionCandidate>();

  const addCandidate = (value: string, credential: boolean): void => {
    if (value.length === 0) {
      return;
    }

    const existing = byValue.get(value);
    if (existing?.credential) {
      return;
    }

    byValue.set(value, {
      value,
      credential: credential || existing?.credential === true,
      bytes: Buffer.byteLength(value, 'utf8'),
    });
  };

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value.length === 0) {
      continue;
    }

    if (isSafeEnvironmentKey(key)) {
      // Safe values are forwarded, but embedded URL credentials must still
      // be redacted if a child process prints those components separately.
      for (const component of urlCredentialComponents(value)) {
        byValue.set(component, {
          value: component,
          credential: true,
          bytes: Buffer.byteLength(component, 'utf8'),
        });
      }
      continue;
    }

    const credential = isCredentialEnvironmentKey(key);
    if (!credential && value.length < MIN_GENERIC_REDACTION_VALUE_LENGTH) {
      continue;
    }
  }

  const candidates = [...byValue.values()].sort((left, right) => {
    if (left.credential !== right.credential) {
      return left.credential ? -1 : 1;
    }

    return right.value.length - left.value.length;
  });

  const values: string[] = [];
  let totalBytes = 0;
  let failClosed = false;

  for (const candidate of candidates) {
    const withinCount = values.length < MAX_REDACTION_PATTERNS;
    const withinBytes =
      totalBytes + candidate.bytes <= MAX_REDACTION_PATTERN_TOTAL_BYTES;

    if (!withinCount || !withinBytes) {
      failClosed = true;
      continue;
    }

    values.push(candidate.value);
    totalBytes += candidate.bytes;
  }

  return { values, totalBytes, failClosed };
}

/**
 * Returns the unique parent-environment values to redact, credential-key
 * values first and then longest-first, within the configured resource budget.
 */
export function collectRedactableEnvironmentValues(
  source: NodeJS.ProcessEnv = process.env,
): readonly string[] {
  return collectEnvironmentRedactionPlan(source).values;
}

/**
 * Extracts credential-bearing URL components so they can be redacted even
 * when a child process prints a password or token without the full URL.
 */
function urlCredentialComponents(value: string): string[] {
  const components: string[] = [];
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return components;
  }

  if (url.password) {
    components.push(url.password);
  }

  for (const [key, val] of url.searchParams) {
    if (val && SENSITIVE_URL_QUERY_KEY.test(key)) {
      components.push(val);
    }
  }

  return components;
}
