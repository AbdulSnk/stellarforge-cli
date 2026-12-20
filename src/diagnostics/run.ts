import {
  boundDiagnosticText,
  MAX_DIAGNOSTIC_MESSAGE_LENGTH,
  MAX_DIAGNOSTIC_REMEDIATION_LENGTH,
} from './bounds.js';

import type {
  DiagnosticCheck,
  DiagnosticReport,
  DiagnosticResult,
  DiagnosticSummary,
} from './types.js';
import { DIAGNOSTIC_TOTAL_TIMEOUT_MS } from './process.js';

export interface DiagnosticRunOptions {
  readonly totalTimeoutMs?: number;
  readonly totalBudgetMs?: number;
  readonly budgetMs?: number;
  readonly wallClockBudgetMs?: number;
  readonly maxDurationMs?: number;
  readonly now?: () => number;
}

type DiagnosticRunConfiguration = DiagnosticRunOptions | number;

function normalizeBudget(options: DiagnosticRunConfiguration): {
  budgetMs: number;
  now: () => number;
} {
  if (typeof options === 'number') {
    return {
      budgetMs: Number.isFinite(options)
        ? Math.max(0, Math.ceil(options))
        : DIAGNOSTIC_TOTAL_TIMEOUT_MS,
      now: Date.now,
    };
  }

  const configured =
    options.totalTimeoutMs ??
    options.totalBudgetMs ??
    options.budgetMs ??
    options.wallClockBudgetMs ??
    options.maxDurationMs ??
    DIAGNOSTIC_TOTAL_TIMEOUT_MS;
  return {
    budgetMs: Number.isFinite(configured)
      ? Math.max(0, Math.ceil(configured))
      : DIAGNOSTIC_TOTAL_TIMEOUT_MS,
    now: options.now ?? Date.now,
  };
}

function timedOutCheckResult(check: DiagnosticCheck): DiagnosticResult {
  return {
    id: check.id,
    label: check.label,
    status: 'fail',
    message: 'Diagnostic timed out before it could complete.',
    remediation:
      'Retry the doctor diagnostic with a responsive command environment.',
  };
}

/**
 * Creates a safe fallback result when a diagnostic check fails unexpectedly.
 *
 * Internal exception details are intentionally excluded to prevent sensitive
 * information from being exposed in terminal output.
 */
function failedCheckResult(check: DiagnosticCheck): DiagnosticResult {
  return {
    id: check.id,
    label: check.label,
    status: 'fail',
    message: 'Diagnostic check could not complete.',
    remediation:
      'Retry the command or inspect the relevant tool configuration.',
  };
}

/**
 * Calculates diagnostic totals from the completed results.
 *
 * @param results - Diagnostic results to summarize.
 * @returns Counts of passed, warned, and failed checks.
 */
function summarize(results: readonly DiagnosticResult[]): DiagnosticSummary {
  let pass = 0;
  let warn = 0;
  let fail = 0;

  for (const result of results) {
    if (result.status === 'pass') {
      pass += 1;
    } else if (result.status === 'warn') {
      warn += 1;
    } else {
      fail += 1;
    }
  }

  return { pass, warn, fail, total: pass + warn + fail };
}

/**
 * Normalizes a diagnostic result by bounding its message and remediation text.
 *
 * Result identifiers and labels are preserved because they originate from
 * registered diagnostic checks rather than external tool output.
 *
 * @param result - Diagnostic result to normalize.
 * @returns A normalized diagnostic result.
 */
function boundResult(result: DiagnosticResult): DiagnosticResult {
  return {
    ...result,
    message: boundDiagnosticText(result.message, MAX_DIAGNOSTIC_MESSAGE_LENGTH),
    ...(result.remediation === undefined
      ? {}
      : {
          remediation: boundDiagnosticText(
            result.remediation,
            MAX_DIAGNOSTIC_REMEDIATION_LENGTH,
          ),
        }),
  };
}

/**
 * Runs registered diagnostic checks sequentially.
 *
 * Results preserve registration order regardless of execution time or status.
 * If a check throws, a safe failure result is generated in its original
 * position without preventing subsequent checks from executing.
 *
 * @param checks - Registered diagnostic checks to execute.
 * @returns Diagnostic results and their aggregate summary.
 */
export function runDiagnostics(
  checks: readonly DiagnosticCheck[],
  configuration: DiagnosticRunConfiguration = {},
): DiagnosticReport {
  // Snapshot registration order to prevent external array mutations from
  // affecting the execution sequence.
  const registeredChecks = [...checks];

  const results: DiagnosticResult[] = [];
  const { budgetMs, now } = normalizeBudget(configuration);
  const startedAt = now();
  const deadline = startedAt + budgetMs;

  for (const check of registeredChecks) {
    let result: DiagnosticResult;
    const remainingMs = deadline - now();

    if (remainingMs <= 0) {
      results.push(boundResult(timedOutCheckResult(check)));
      continue;
    }

    try {
      result = check.run(remainingMs);
    } catch {
      result = failedCheckResult(check);
    }

    if (now() >= deadline) {
      result = timedOutCheckResult(check);
    }

    results.push(boundResult(result));
  }

  return {
    results,
    summary: summarize(results),
  };
}
