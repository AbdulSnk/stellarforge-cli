export const REDACTED_PLACEHOLDER = '[REDACTED]';

const STELLAR_SECRET_STRKEY = /\bS[A-Z2-7]{55}\b/g;
// GitHub personal access tokens (classic ghp_... and fine-grained github_pat_...).
const GITHUB_TOKEN = /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82,})\b/g;
// Slack tokens (bot/xoxo- and legacy xoxp-/xoxb- prefixes).
const SLACK_TOKEN = /\b(?:xox[bap]-[A-Za-z0-9-]+\b)/g;
// JWT access/ID tokens (three base64url segments separated by dots).
const JWT_TOKEN = /\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
// Common cloud/API secret prefixes (bounded by length and prefix to avoid
// over-redacting ordinary identifiers).
const CLOUD_API_KEY =
  /\b(?:AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{24,}|sk_test_[0-9a-zA-Z]{24,}|AIza[0-9A-Za-z_-]{35})\b/g;
const MAX_REDACTION_INPUT_LENGTH = 8192;
// Assignment keys cover underscore, hyphen, whitespace, and camel-case forms
// (for example, API_KEY, api-key, api key, and apiKey).
const SENSITIVE_ASSIGNMENT =
  /(^|[^A-Za-z0-9_-])((?:secret(?:[ _-]?key)?|private[ _-]?key|seed(?:[ _-]?phrase)?|mnemonic|password|passphrase|api[ _-]?key|authorization|auth(?:[ _-]?token)?|(?:access|refresh|id)[ _-]?token|client[ _-]?secret|signing[ _-]?key|jwt|signature|sig|token)["']?\s*[:=]\s*)\S.*$/gi;
const BEARER_CREDENTIAL = /\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi;
const TOKEN_LITERAL = /\btok_[A-Za-z0-9_-]+\b/gi;
const TOKEN_QUERY_KEY =
  /^(?:token|access_token|id_token|refresh_token|api[_-]?key|apikey|auth|authorization|signature|sig|jwt|password|passphrase|secret)$/i;
const URL_WITH_CREDENTIALS =
  /\b([a-z][a-z0-9+.-]*:\/\/)([^\s"'<>@]*):([^\s"'<>@]*)@/gi;
const URL_WITH_QUERY = /\b([a-z][a-z0-9+.-]*:\/\/[^\s"'<>?]*\?)([^\s"'<>]*)/gi;

// Temporary separator used while redacting URL query values. It prevents the
// sensitive-assignment rule from treating an already-redacted query parameter
// as a whole-line secret and dropping the remaining query parameters.
const REDACTED_ASSIGNMENT_MARKER = '\ue000';

/**
 * Redacts sensitive values in a URL query while preserving the original key
 * spelling, the query separator, and every unrelated parameter.
 */
function redactUrlQuery(query: string): string {
  return query.replace(/([^?&#=]+)=([^&#]*)/g, (match, key) => {

    let decodedKey = key;
    try {
      decodedKey = decodeURIComponent(String(key));
    } catch {
      // If decoding fails, use the original key; malformed encoding won't match TOKEN_QUERY_KEY
    }

    if (!TOKEN_QUERY_KEY.test(decodedKey)) {

    if (!TOKEN_QUERY_KEY.test(String(key))) {

      return match;
    }

    return `${String(key)}${REDACTED_ASSIGNMENT_MARKER}${REDACTED_PLACEHOLDER}`;
  });
}

function redactUrls(text: string): string {
  return text
    .replace(URL_WITH_CREDENTIALS, '$1' + REDACTED_PLACEHOLDER + '@')
    .replace(URL_WITH_QUERY, (_match, prefix, query) => {
      return `${prefix}${redactUrlQuery(query)}`;
    });
}

/**
 * Replaces secret-like material in a single line of untrusted text.
 *
 * Redaction is intentionally conservative: once a sensitive label such as
 * `secret:` or `mnemonic=` is seen, the remainder of the line is withheld,
 * because multi-word values such as seed phrases cannot be bounded reliably.
 * URL userinfo is redacted only when an actual `user:password@` pair is
 * present; token-bearing query parameters are redacted individually so other
 * query parameters survive.
 */
export function redactSecretLikeText(line: string): string {
  const bounded =
    line.length > MAX_REDACTION_INPUT_LENGTH
      ? line.slice(0, MAX_REDACTION_INPUT_LENGTH)
      : line;

  return redactUrls(bounded)
    .replace(STELLAR_SECRET_STRKEY, REDACTED_PLACEHOLDER)
    .replace(BEARER_CREDENTIAL, `$1${REDACTED_PLACEHOLDER}`)
    .replace(SENSITIVE_ASSIGNMENT, `$1$2${REDACTED_PLACEHOLDER}`)
    .replace(TOKEN_LITERAL, REDACTED_PLACEHOLDER)
    .replace(GITHUB_TOKEN, REDACTED_PLACEHOLDER)
    .replace(SLACK_TOKEN, REDACTED_PLACEHOLDER)
    .replace(JWT_TOKEN, REDACTED_PLACEHOLDER)
    .replace(CLOUD_API_KEY, REDACTED_PLACEHOLDER)
    .split(REDACTED_ASSIGNMENT_MARKER)
    .join('=');
}
