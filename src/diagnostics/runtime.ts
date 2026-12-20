import { createNpmInvocation } from '../process/npm.js';
import type { DiagnosticCheck, DiagnosticResult } from './types.js';
import {
  classifyCommandResult,
  runCommand,
  type RunCommand,
} from './process.js';
import {
  compareVersions,
  isAtLeast,
  parseNumericVersion,
  type NumericVersion,
} from './version.js';

const MINIMUM_NODE: NumericVersion = { major: 22, minor: 13, patch: 0 };
const MINIMUM_NPM: NumericVersion = { major: 10, minor: 9, patch: 0 };
const NODE_REMEDIATION =
  'Install a supported Node.js LTS release (>=22.13.0 <23 or >=24.0.0 <25).';
const NPM_UNAVAILABLE_REMEDIATION =
  'Install npm >=10.9.0 and ensure it is available on PATH.';
const NPM_VERSION_REMEDIATION =
  'Install npm >=10.9.0 and verify `npm --version` returns a numeric version.';

function failure(
  id: string,
  label: string,
  message: string,
  remediation: string,
): DiagnosticResult {
  return { id, label, status: 'fail', message, remediation };
}

export function createNodeDiagnostic(
  nodeVersion = process.versions.node,
): DiagnosticCheck {
  return {
    id: 'node',
    label: 'Node.js',
    run(): DiagnosticResult {
      const parsed = parseNumericVersion(nodeVersion);

      if (!parsed) {
        return failure(
          'node',
          'Node.js',
          'Could not determine a valid Node.js version.',
          NODE_REMEDIATION,
        );
      }

      const supportedNodeMajor =
        (parsed.major === 22 && isAtLeast(parsed, MINIMUM_NODE)) ||
        parsed.major === 24;

      if (!supportedNodeMajor) {
        return failure(
          'node',
          'Node.js',
          `Unsupported Node.js version ${nodeVersion}.`,
          NODE_REMEDIATION,
        );
      }

      return {
        id: 'node',
        label: 'Node.js',
        status: 'pass',
        message: `Supported version ${nodeVersion} detected.`,
      };
    },
  };
}

export function createNpmDiagnostic(
  execute: RunCommand = runCommand,
): DiagnosticCheck {
  return {
    id: 'npm',
    label: 'npm',
    run(remainingBudgetMs?: number): DiagnosticResult {
      const npm = createNpmInvocation(['--version']);
      const result = execute(npm.command, npm.args, remainingBudgetMs);

      if (classifyCommandResult(result) !== 'ok') {
        return failure(
          'npm',
          'npm',
          'npm is unavailable or could not be executed.',
          NPM_UNAVAILABLE_REMEDIATION,
        );
      }

      const version = result.stdout.trim();
      const parsed = parseNumericVersion(version);

      if (!parsed) {
        return failure(
          'npm',
          'npm',
          'npm returned an unrecognized version.',
          NPM_VERSION_REMEDIATION,
        );
      }

      if (compareVersions(parsed, MINIMUM_NPM) < 0) {
        return failure(
          'npm',
          'npm',
          `Unsupported npm version ${version}.`,
          NPM_VERSION_REMEDIATION,
        );
      }

      return {
        id: 'npm',
        label: 'npm',
        status: 'pass',
        message: `Supported version ${version} detected.`,
      };
    },
  };
}

export function createRuntimeDiagnostics(): readonly DiagnosticCheck[] {
  return [createNodeDiagnostic(), createNpmDiagnostic()];
}
