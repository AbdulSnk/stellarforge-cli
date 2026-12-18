import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('.env.example keeps CORS closed by default and shows an opt-in example', () => {
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');

  assert.doesNotMatch(example, /^\s*API_CORS_ALLOWED_ORIGINS\s*=/m);
  assert.match(
    example,
    /^\s*#\s*API_CORS_ALLOWED_ORIGINS=http:\/\/localhost:5173\s*$/m,
  );
  assert.match(example, /closed by default/i);
});
