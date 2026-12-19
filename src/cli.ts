#!/usr/bin/env node

import {
  CANCELLATION_EXIT_CODE,
  CANCELLATION_MESSAGE,
  FORCED_EXIT_MESSAGE,
  isDebugEnabled,
  runWithCliErrorBoundary,
} from './errors/index.js';
import { EXIT_CODES } from './errors/errors.js';
import { runCli } from './main.js';

/**
 * Documented cancellation exit code for user interrupts (SIGINT/SIGTERM).
 * This is the conventional 130 exit code for signal-terminated processes.
 */

/**
 * Tracks whether a cancellation signal has already been observed.
 * The first signal triggers graceful cleanup and a documented non-zero exit.
 * A second signal follows the documented forced-exit behavior (immediate termination).
 */
let cancellationRequested = false;

function handleSignal(signal: NodeJS.Signals): void {
  if (cancellationRequested) {
    // Second signal: forced exit. Commands may have registered their own
    // process-level listeners (for example the scaffolding listener in `new`),
    // and Node would deliver a re-raised signal to those listeners instead of
    // taking the OS default action. Drop every listener for the handled signals
    // first so the re-raise cannot be intercepted and reliably forces exit.
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('SIGTERM');

    // Best-effort notice on stderr: the forced-exit path must never look like a
    // successful run, but the process is about to terminate so this is not
    // guaranteed to flush on every platform.
    if (!process.stderr.destroyed) {
      process.stderr.write(`\n${FORCED_EXIT_MESSAGE}\n`);
    }

    process.kill(process.pid, signal);
    return;
  }

  cancellationRequested = true;

  // Report cancellation on stderr so it is not confused with success output.
  if (!process.stderr.destroyed) {
    process.stderr.write(`\n${CANCELLATION_MESSAGE}\n`);
  }

  // Signal the running command to stop and allow cleanup to complete.
  // The error boundary will propagate the cancellation exit code.
  process.exitCode = CANCELLATION_EXIT_CODE;
  if (typeof process.emit === 'function') {
    // Notify any listeners (e.g. cleanup coordinators) without swallowing the signal.
    (process.emit as unknown as (event: string) => boolean)(
      'cancellationRequested',
    );
  }
}

process.on('SIGINT', handleSignal);
process.on('SIGTERM', handleSignal);

const boundaryExitCode = await runWithCliErrorBoundary(
  () => runCli(),
  undefined,
  { debug: isDebugEnabled(process.env.DEBUG) },
);

if (cancellationRequested) {
  // Cancellation takes precedence over command results: no success output after cancellation.
  process.exitCode = CANCELLATION_EXIT_CODE;
} else if (boundaryExitCode !== EXIT_CODES.success) {
  process.exitCode = boundaryExitCode;
}
