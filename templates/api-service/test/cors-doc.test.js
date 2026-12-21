import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ALLOWED_CORS_HEADERS,
  ALLOWED_CORS_METHODS,
} from '../src/server.js';

test('README documents the implemented CORS contract', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

  assert.match(readme, /## CORS policy/);
  assert.match(readme, /closed by default/i);
  assert.match(readme, /API_CORS_ALLOWED_ORIGINS/);
  assert.match(readme, /comma-separated absolute origins/i);

  for (const method of ALLOWED_CORS_METHODS) {
    assert.match(readme, new RegExp(`\\b${method}\\b`));
  }
  for (const header of ALLOWED_CORS_HEADERS) {
    assert.match(readme, new RegExp(header.replace(/-/g, '[-_]'), 'i'));
  }

  assert.match(readme, /POST \/api\/echo/);
  assert.match(readme, /not\*\* cross-origin accessible|not cross-origin accessible/i);
  assert.match(readme, /not\*\* authentication or authorization|not authentication or authorization/i);
  assert.match(readme, /Access-Control-Allow-Methods/);
  assert.match(readme, /Access-Control-Allow-Headers/);
  assert.match(readme, /Origin: null|opaque `?Origin: null`?/i);
  assert.match(readme, /Vary: Origin/i);
  assert.match(readme, /trimmed, lowercased, and de-duplicated/i);
});
