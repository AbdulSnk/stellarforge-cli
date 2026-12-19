/**
 * Local project validation contract (issue SW-201).
 *
 * Defines the findings surface the `stellarforge validate` command exposes:
 * a stable set of checks over the documented local project requirements,
 * each finding carrying a stable id, category, and `required` marker, and an
 * exit-code contract in which only *required*-check failures make the command
 * exit non-zero (`EXIT_CODES.diagnostic`, the same documented semantic the
 * doctor uses for "a diagnostic completed but required checks failed").
 *
 * Scope is deliberately narrow. Checks cover only requirements the repository
 * documents for a generated/supported local project:
 *
 *   1. at least one recognized manifest is present (`package.json` or
 *      `Cargo.toml`);
 *   2. an existing `package.json` is valid JSON with an object `scripts`
 *      field; its `scripts.test` entry is reported for visibility but is a
 *      warning only;
 *   3. an existing `Cargo.toml` is valid UTF-8 declaring `[package]` or
 *      `[workspace]`;
 *   4. an existing `stellarforge.config.json` passes the loader's own
 *      validation rules;
 *   5. no secret values or unnecessary absolute paths may appear in any
 *      finding: every value rendered into a message or remediation is
 *      sanitized, and file contents and values are never echoed.
 *
 * Paths are reported relative to the project root or as the bare manifest
 * name; the absolute root directory is never printed. Each message and
 * remediation is bounded (200 characters) like every other CLI diagnostic.
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadProjectConfig } from './config/project.js';
import { findSupportedDevelopmentScript } from './dev/project.js';
import { assertNoDuplicatePackageJsonKeys } from './dev/package-json-duplicate-keys.js';
import { CliError, ValidationCliError } from './errors/errors.js';
import { boundDiagnosticText } from './diagnostics/bounds.js';
import type { DiagnosticStatus } from './diagnostics/types.js';
import {
  readManifestSnapshot,
  type ManifestSnapshot,
  type ManifestSnapshotFileSystem,
} from './manifest-snapshot.js';

/** Stable categories for project validation findings. */
export type ProjectValidationCategory =
  'project' | 'package-manifest' | 'cargo-manifest' | 'configuration';

/** Stable ids for project validation findings. */
export const PROJECT_VALIDATION_CHECK_IDS = {
  manifestPresent: 'project.manifest-present',
  packageJsonParseable: 'project.package-json.parseable',
  packageJsonScriptsTest: 'project.package-json.scripts-test',
  packageJsonScriptsDev: 'project.package-json.scripts-dev',
  cargoTomlParseable: 'project.cargo-toml.parseable',
  configurationWellFormed: 'project.configuration.well-formed',
} as const;

export type ProjectValidationCheckId =
  (typeof PROJECT_VALIDATION_CHECK_IDS)[keyof typeof PROJECT_VALIDATION_CHECK_IDS];

export interface ProjectValidationFinding {
  readonly id: ProjectValidationCheckId;
  readonly category: ProjectValidationCategory;
  readonly required: boolean;
  readonly status: DiagnosticStatus;
  readonly label: string;
  readonly message: string;
  readonly remediation?: string;
}

export interface ProjectValidationSummary {
  readonly pass: number;
  readonly warn: number;
  readonly fail: number;
  readonly total: number;
  /** Number of failed findings whose check is required. */
  readonly requiredFailures: number;
}

export interface ProjectValidationReport {
  readonly results: readonly ProjectValidationFinding[];
  readonly summary: ProjectValidationSummary;
}

const MAX_FINDING_TEXT_LENGTH = 200;

function sanitize(value: string): string {
  return boundDiagnosticText(
    value
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    MAX_FINDING_TEXT_LENGTH,
  );
}

function finding(
  id: ProjectValidationCheckId,
  category: ProjectValidationCategory,
  required: boolean,
  status: DiagnosticStatus,
  label: string,
  message: string,
  remediation?: string,
): ProjectValidationFinding {
  const safeMessage = sanitize(message);
  const base: Omit<ProjectValidationFinding, 'remediation'> = {
    id,
    category,
    required,
    status,
    label: sanitize(label),
    message: safeMessage,
  };

  if (remediation === undefined) {
    return base;
  }

  return { ...base, remediation: sanitize(remediation) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface ProjectValidationContext {
  readonly root: string;
  readonly packageManifest: ManifestSnapshot;
  readonly packageJson: unknown;
  readonly packageJsonMalformed: boolean;
  readonly packageJsonErrorMessage: string | undefined;
  readonly cargoManifest: ManifestSnapshot;
}

function createValidationContext(
  root: string,
  fileSystem?: ManifestSnapshotFileSystem,
): ProjectValidationContext {
  const packageManifest = readManifestSnapshot(
    join(root, 'package.json'),
    fileSystem,
  );
  const cargoManifest = readManifestSnapshot(
    join(root, 'Cargo.toml'),
    fileSystem,
  );
  let packageJson: unknown;
  let packageJsonMalformed = false;
  let packageJsonErrorMessage: string | undefined;

  if (packageManifest.status === 'readable') {
    try {
      assertNoDuplicatePackageJsonKeys(packageManifest.content);
      packageJson = JSON.parse(packageManifest.content) as unknown;
    } catch (error) {
      packageJsonMalformed = true;
      packageJsonErrorMessage =
        error instanceof ValidationCliError
          ? error.userMessage
          : 'package.json is not valid JSON';
    }
  }

  return {
    root,
    packageManifest,
    packageJson,
    packageJsonMalformed,
    packageJsonErrorMessage,
    cargoManifest,
  };
}

function checkManifestPresent(
  context: ProjectValidationContext,
): ProjectValidationFinding {
  const hasNode =
    context.packageManifest.status !== 'missing' &&
    context.packageManifest.status !== 'unknown';
  const hasCargo =
    context.cargoManifest.status !== 'missing' &&
    context.cargoManifest.status !== 'unknown';

  if (hasNode || hasCargo) {
    const found = [
      hasNode ? 'package.json' : undefined,
      hasCargo ? 'Cargo.toml' : undefined,
    ]
      .filter((entry) => entry !== undefined)
      .join(' and ');
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.manifestPresent,
      'project',
      true,
      'pass',
      'project manifest present',
      `found ${found}`,
    );
  }

  if (
    context.packageManifest.status === 'unknown' ||
    context.cargoManifest.status === 'unknown'
  ) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.manifestPresent,
      'project',
      true,
      'fail',
      'project manifest present',
      'supported manifests could not be inspected safely',
      'check directory permissions and retry',
    );
  }

  return finding(
    PROJECT_VALIDATION_CHECK_IDS.manifestPresent,
    'project',
    true,
    'fail',
    'project manifest present',
    'no supported manifest was found in this directory; a StellarForge project requires a package.json or a Cargo.toml',
    'create or select the project you actually mean to work on, or generate one with `stellarforge new`',
  );
}

function checkPackageJsonParseable(
  context: ProjectValidationContext,
): ProjectValidationFinding {
  const snapshot = context.packageManifest;

  if (snapshot.status === 'missing') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'pass',
      'package.json parseable',
      'package.json not present; check not applicable',
    );
  }

  if (snapshot.status === 'unknown') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'fail',
      'package.json parseable',
      'package.json could not be inspected',
      'check the file permissions or restore a valid package.json, then retry',
    );
  }

  if (
    snapshot.status === 'unreadable' ||
    snapshot.status === 'not-regular' ||
    snapshot.status === 'too-large'
  ) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'fail',
      'package.json parseable',
      'package.json could not be read',
      'fix the file permissions or restore a valid package.json, then retry',
    );
  }

  if (snapshot.status === 'invalid-utf8') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'fail',
      'package.json parseable',
      'package.json is not valid UTF-8',
      'save package.json as UTF-8, then retry',
    );
  }

  const parsed = context.packageJson;
  if (context.packageJsonMalformed) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'fail',
      'package.json parseable',
      context.packageJsonErrorMessage ?? 'package.json is not valid JSON',
      context.packageJsonErrorMessage?.includes('duplicate key')
        ? 'remove duplicate keys from package.json, then retry'
        : 'fix the JSON syntax in package.json, then retry',
    );
  }

  if (!isRecord(parsed)) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'fail',
      'package.json parseable',
      'package.json must contain a JSON object',
      'make package.json a single JSON object, then retry',
    );
  }

  if (!isRecord(parsed.scripts)) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
      'package-manifest',
      true,
      'fail',
      'package.json parseable',
      'package.json does not declare an object "scripts" field',
      'add a "scripts" object to package.json, then retry',
    );
  }

  return finding(
    PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
    'package-manifest',
    true,
    'pass',
    'package.json parseable',
    'package.json is a valid JSON object with a "scripts" object',
  );
}

function checkPackageJsonScriptsTest(
  context: ProjectValidationContext,
): ProjectValidationFinding {
  const snapshot = context.packageManifest;

  if (snapshot.status === 'missing') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsTest,
      'package-manifest',
      false,
      'pass',
      'scripts.test present',
      'package.json not present; check not applicable',
    );
  }

  if (snapshot.status !== 'readable' || context.packageJsonMalformed) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsTest,
      'package-manifest',
      false,
      'warn',
      'scripts.test present',
      'package.json could not be inspected for a test script; fix the file first',
    );
  }

  if (isRecord(context.packageJson) && isRecord(context.packageJson.scripts)) {
    const script = context.packageJson.scripts.test;
    if (typeof script === 'string' && script.trim().length > 0) {
      return finding(
        PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsTest,
        'package-manifest',
        false,
        'pass',
        'scripts.test present',
        'package.json declares a non-empty test script',
      );
    }
  }

  return finding(
    PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsTest,
    'package-manifest',
    false,
    'warn',
    'scripts.test present',
    'package.json does not declare a non-empty test script',
    'add a "scripts"."test" command to package.json so `stellarforge test` can run',
  );
}

function checkPackageJsonScriptsDev(
  context: ProjectValidationContext,
): ProjectValidationFinding {
  const snapshot = context.packageManifest;

  if (snapshot.status === 'missing') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsDev,
      'package-manifest',
      false,
      'pass',
      'supported dev script present',
      'package.json not present; check not applicable',
    );
  }

  if (snapshot.status !== 'readable' || context.packageJsonMalformed) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsDev,
      'package-manifest',
      false,
      'warn',
      'supported dev script present',
      'package.json could not be inspected for a development script; fix the file first',
    );
  }

  if (isRecord(context.packageJson) && isRecord(context.packageJson.scripts)) {
    const selected = findSupportedDevelopmentScript(
      context.packageJson.scripts as Record<string, unknown>,
    );
    if (selected !== undefined) {
      return finding(
        PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsDev,
        'package-manifest',
        false,
        'pass',
        'supported dev script present',
        `package.json declares a supported development script: ${selected}`,
      );
    }
  }

  return finding(
    PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsDev,
    'package-manifest',
    false,
    'warn',
    'supported dev script present',
    'package.json does not declare a supported development script',
    'add a non-empty "scripts"."dev", "scripts"."start", or "scripts"."start:backend" command to package.json so `stellarforge dev` can run',
  );
}
function checkCargoTomlParseable(
  context: ProjectValidationContext,
): ProjectValidationFinding {
  const snapshot = context.cargoManifest;

  if (snapshot.status === 'missing') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
      'cargo-manifest',
      true,
      'pass',
      'Cargo.toml manifest valid',
      'Cargo.toml not present; check not applicable',
    );
  }

  if (snapshot.status === 'unknown') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
      'cargo-manifest',
      true,
      'fail',
      'Cargo.toml manifest valid',
      'Cargo.toml could not be inspected',
      'check the file permissions or restore a valid Cargo.toml, then retry',
    );
  }

  if (
    snapshot.status === 'unreadable' ||
    snapshot.status === 'not-regular' ||
    snapshot.status === 'too-large'
  ) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
      'cargo-manifest',
      true,
      'fail',
      'Cargo.toml manifest valid',
      'Cargo.toml could not be read',
      'fix the file permissions or restore a valid Cargo.toml, then retry',
    );
  }

  if (snapshot.status === 'invalid-utf8') {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
      'cargo-manifest',
      true,
      'fail',
      'Cargo.toml manifest valid',
      'Cargo.toml is not valid UTF-8',
      'save Cargo.toml as UTF-8, then retry',
    );
  }

  // Offline, deterministic structural check (no TOML parser dependency):
  // require a real [package] or [workspace] table header on its own line.
  // This avoids false positives from markers inside comments/strings.
  const hasSectionHeader = /^\s*\[(?:package|workspace)\]\s*(?:#.*)?$/m.test(
    snapshot.content,
  );
  if (!hasSectionHeader) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
      'cargo-manifest',
      true,
      'fail',
      'Cargo.toml manifest valid',
      'Cargo.toml does not declare a [package] or [workspace] section header',
      'declare a [package] or [workspace] section in Cargo.toml, then retry',
    );
  }

  // Reject obvious malformed TOML lines outside comments/strings to avoid
  // accepting broken manifests based only on a marker.
  const lines = snapshot.content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      // table header: [name] or [a.b] or [[array]]
      if (!/^\[\[?[A-Za-z0-9_."'-]+\]\]?(?:\s*#.*)?$/.test(line)) {
        return finding(
          PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
          'cargo-manifest',
          true,
          'fail',
          'Cargo.toml manifest valid',
          'Cargo.toml contains a malformed table header',
          'fix the malformed TOML section header in Cargo.toml, then retry',
        );
      }
      continue;
    }
    // key/value or dotted key assignment (minimal structural validation)
    if (
      !/^[A-Za-z0-9_."'-]+\s*=/.test(line) &&
      !/^[A-Za-z0-9_."'-]+\s*=/.test(line)
    ) {
      // allow multiline continuation lines that are part of strings/arrays/tables by being permissive
      // but reject lines that clearly are not assignments, headers, or comments.
      if (/^[A-Za-z0-9_."'-]+\s*$/.test(line)) {
        return finding(
          PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
          'cargo-manifest',
          true,
          'fail',
          'Cargo.toml manifest valid',
          'Cargo.toml contains a malformed entry',
          'fix the malformed TOML syntax in Cargo.toml, then retry',
        );
      }
    }
  }

  return finding(
    PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
    'cargo-manifest',
    true,
    'pass',
    'Cargo.toml manifest valid',
    'Cargo.toml declares a [package] or [workspace] section header',
  );
}

function checkConfigurationWellFormed(root: string): ProjectValidationFinding {
  const path = join(root, 'stellarforge.config.json');

  if (!existsSync(path)) {
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.configurationWellFormed,
      'configuration',
      true,
      'pass',
      'stellarforge.config.json well-formed',
      'stellarforge.config.json not present; check not applicable',
    );
  }

  try {
    loadProjectConfig(root);
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.configurationWellFormed,
      'configuration',
      true,
      'pass',
      'stellarforge.config.json well-formed',
      'stellarforge.config.json passes validation',
    );
  } catch (error) {
    const message =
      error instanceof CliError
        ? error.userMessage
        : 'stellarforge.config.json could not be validated';
    return finding(
      PROJECT_VALIDATION_CHECK_IDS.configurationWellFormed,
      'configuration',
      true,
      'fail',
      'stellarforge.config.json well-formed',
      message,
      'fix stellarforge.config.json, then retry',
    );
  }
}

interface ProjectValidationCheck {
  readonly id: ProjectValidationCheckId;
  readonly category: ProjectValidationCategory;
  readonly run: (context: ProjectValidationContext) => ProjectValidationFinding;
}

const CHECKS: readonly ProjectValidationCheck[] = [
  {
    id: PROJECT_VALIDATION_CHECK_IDS.manifestPresent,
    category: 'project',
    run: checkManifestPresent,
  },
  {
    id: PROJECT_VALIDATION_CHECK_IDS.packageJsonParseable,
    category: 'package-manifest',
    run: checkPackageJsonParseable,
  },
  {
    id: PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsTest,
    category: 'package-manifest',
    run: checkPackageJsonScriptsTest,
  },
  {
    id: PROJECT_VALIDATION_CHECK_IDS.packageJsonScriptsDev,
    category: 'package-manifest',
    run: checkPackageJsonScriptsDev,
  },
  {
    id: PROJECT_VALIDATION_CHECK_IDS.cargoTomlParseable,
    category: 'cargo-manifest',
    run: checkCargoTomlParseable,
  },
  {
    id: PROJECT_VALIDATION_CHECK_IDS.configurationWellFormed,
    category: 'configuration',
    run: ({ root }) => checkConfigurationWellFormed(root),
  },
];

export function runProjectValidationChecks(
  root: string,
  fileSystem?: ManifestSnapshotFileSystem,
): ProjectValidationReport {
  const resolvedRoot = resolve(root);
  const context = createValidationContext(resolvedRoot, fileSystem);
  const results = CHECKS.map((check) => {
    try {
      return check.run(context);
    } catch {
      return finding(
        check.id,
        check.category,
        true,
        'fail',
        'project validation internal error',
        'project validation could not inspect the directory safely',
      );
    }
  });

  const pass = results.filter((entry) => entry.status === 'pass').length;
  const warn = results.filter((entry) => entry.status === 'warn').length;
  const fail = results.filter((entry) => entry.status === 'fail').length;
  const requiredFailures = results.filter(
    (entry) => entry.required && entry.status === 'fail',
  ).length;

  return {
    results,
    summary: {
      pass,
      warn,
      fail,
      total: results.length,
      requiredFailures,
    },
  };
}

export function renderProjectValidationReport(
  report: ProjectValidationReport,
  output: { info(message: string): void },
): void {
  if (report.results.length === 0) {
    output.info('No project validation checks are registered yet.');
    return;
  }

  for (const result of report.results) {
    output.info(
      `[${result.status.toUpperCase()}] ${result.label}: ${result.message}`,
    );

    if (result.remediation) {
      output.info(`  Remediation: ${result.remediation}`);
    }
  }

  output.info(
    `Summary: ${report.summary.pass} passed, ${report.summary.warn} warnings, ${report.summary.fail} failed.`,
  );
  output.info(
    report.summary.requiredFailures > 0
      ? 'Result: required project checks failed.'
      : 'Result: project passes documented requirements.',
  );
}
