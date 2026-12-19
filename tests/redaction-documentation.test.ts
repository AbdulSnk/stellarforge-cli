import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

const securityGuidelines = readFileSync(
  join(root, 'docs', 'contributing', 'security-guidelines.md'),
  'utf8',
);
const troubleshooting = readFileSync(
  join(root, 'docs', 'reference', 'troubleshooting.md'),
  'utf8',
);
const architectureOverview = readFileSync(
  join(root, 'docs', 'architecture', 'overview.md'),
  'utf8',
);

describe('child-process redaction documentation boundary', () => {
  it('states that output redaction is defense-in-depth, not a guarantee', () => {
    expect(securityGuidelines).toMatch(/defense-in-depth, not a guarantee/i);
    expect(troubleshooting).toMatch(
      /best-effort defense-in-depth, not a guarantee/i,
    );
    expect(architectureOverview).toMatch(/not a guarantee/i);
  });

  it('distinguishes parent-environment values from child-loaded secrets', () => {
    expect(securityGuidelines).toMatch(
      /exact values collected from the parent process environment/i,
    );
    expect(securityGuidelines).toMatch(
      /does not\s+automatically parse arbitrary project files/i,
    );
    expect(troubleshooting).toMatch(
      /exact\s+values\s+from\s+its\s+parent\s+environment/i,
    );
    expect(troubleshooting).toMatch(/does not read arbitrary project/i);
  });

  it('tells generated applications not to log secrets or credential-bearing URLs', () => {
    expect(securityGuidelines).toMatch(
      /must never log secret values or credential-bearing URLs/i,
    );
    expect(securityGuidelines).toMatch(/structured logging/i);
    expect(troubleshooting).toMatch(/should not print/i);
    expect(troubleshooting).toMatch(/credential-bearing URLs/i);
    expect(architectureOverview).toMatch(/must therefore avoid logging/i);
  });
});
