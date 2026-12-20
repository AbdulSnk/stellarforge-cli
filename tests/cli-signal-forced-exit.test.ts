/**
 * Second-signal forced exit (#534 / SW-278).
 *
 * `cli.ts` documents that a second interrupt removes the CLI handler and
 * re-raises the signal so the OS default action terminates the process.
 * `commands/new.ts` registers a command-local SIGINT listener for the duration
 * of scaffolding, and the `dev`/`test`/`deploy` commands run through the
 * development supervisor which registers its own process-level SIGINT/SIGTERM
 * listeners. The forced-exit path only removed its own listener, so the
 * re-raised signal could be delivered to one of those leftover listeners
 * instead of the default action, and the documented forced exit never happened.
 *
 * These tests drive the real built CLI (`dist/cli.js`) as a child process and
 * deliver real signals. Long-running commands use a child process that ignores
 * termination signals so the graceful shutdown window stays open while both
 * signals are delivered, and that exits on its own after a bounded time so a
 * forced exit never leaks an orphaned child.
 *
 * Signal delivery is POSIX-only: on Windows `process.kill(pid, 'SIGINT')`
 * terminates the target unconditionally without invoking JavaScript listeners,
 * so first-signal cleanup cannot be observed through a programmatic signal.
 * The listener-leak check below runs on every platform.
 */

import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createNewCommand } from '../src/commands/new.js';
import { EXIT_CODES } from '../src/errors/index.js';
import {
  buildCli,
  builtCliPath,
  createCapturedTerminalOutput,
  createTempDirectoryFixture,
  withTempDirectory,
  writeGeneratedWasmArtifact,
} from './helpers/index.js';

const SCAFFOLD_PAUSE_ENV = 'STELLARFORGE_TEST_SCAFFOLD_PAUSE_MS';
const SCAFFOLD_PAUSE_MS = 2_000;
const BOOT_DELAY_MS = 800;
const SIGNAL_GAP_MS = 150;
// `describe.skipIf` bodies below run on POSIX only; keep the per-test budget
// above the longest wait so a slow `npm run <script>` start cannot be reported
// as a vitest timeout before the assertion.
const SIGNAL_TEST_TIMEOUT_MS = 30_000;

interface CliRun {
  readonly child: ChildProcess;
  readonly stdoutText: () => string;
  readonly stderrText: () => string;
  readonly outputText: () => string;
  readonly exit: Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>;
}

interface CliExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
}

const activeRuns: CliRun[] = [];

beforeAll(() => {
  // The default `npm test` run happens before `npm run build`, so the compiled
  // artifact is only guaranteed to exist once a suite builds it.
  if (!existsSync(builtCliPath)) {
    buildCli();
  }
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function startCli(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = {},
): CliRun {
  const child = spawn(process.execPath, [builtCliPath, ...args], {
    cwd,
    env: { ...process.env, ...env },
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const exit = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });

  const run: CliRun = {
    child,
    stdoutText: () => stdout,
    stderrText: () => stderr,
    outputText: () => stdout + stderr,
    exit,
  };
  activeRuns.push(run);
  return run;
}

function hasExited(run: CliRun): boolean {
  return run.child.exitCode !== null || run.child.signalCode !== null;
}

async function waitForOutput(
  run: CliRun,
  needle: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (run.outputText().includes(needle)) {
      return;
    }
    if (hasExited(run)) {
      throw new Error(
        `CLI exited before producing ${JSON.stringify(needle)}: ${run.outputText()}`,
      );
    }
    await delay(25);
  }
  throw new Error(
    `CLI never produced ${JSON.stringify(needle)}: ${run.outputText()}`,
  );
}

async function waitForExit(run: CliRun, timeoutMs: number): Promise<CliExit> {
  const outcome = await Promise.race([
    run.exit,
    delay(timeoutMs).then(() => 'timeout' as const),
  ]);

  if (outcome === 'timeout') {
    return { code: null, signal: null, timedOut: true };
  }

  return { code: outcome.code, signal: outcome.signal, timedOut: false };
}

/**
 * Writes a long-running Node child that ignores termination signals and prints
 * a ready marker. Ignoring signals keeps the parent's graceful-shutdown window
 * open so a second interrupt can be delivered. It exits on its own after
 * `ORPHAN_LIFETIME_MS` so a forced exit cannot leave an orphaned process behind.
 */
function writeLongRunningChild(
  directory: string,
  fileName: string,
  marker: string,
): void {
  writeFileSync(
    join(directory, fileName),
    [
      "process.on('SIGTERM', function () {});",
      "process.on('SIGINT', function () {});",
      `process.stdout.write('${marker}\\n');`,
      'setInterval(function () {}, 1000);',
      'setTimeout(function () { process.exit(0); }, 15000);',
      '',
    ].join('\n'),
  );
}

function writePackageJson(
  directory: string,
  name: string,
  scripts: Record<string, string>,
): void {
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name, private: true, scripts }),
  );
}

/**
 * Writes an executable named `stellar` on PATH that ignores termination signals
 * and stays alive (bounded, so a forced exit cannot leak it), letting
 * `stellarforge deploy` be interrupted while its supervisor is running.
 */
function writeFakeStellar(binDirectory: string): void {
  const executable = join(binDirectory, 'stellar');
  writeFileSync(
    executable,
    [
      '#!/bin/sh',
      "trap '' TERM INT",
      'echo deploy-ready',
      'i=0',
      'while [ $i -lt 15 ]; do',
      '  sleep 1',
      '  i=$((i+1))',
      'done',
      '',
    ].join('\n'),
  );
  chmodSync(executable, 0o755);
}

afterEach(() => {
  for (const run of activeRuns) {
    const pid = run.child.pid;
    if (pid === undefined || hasExited(run)) {
      continue;
    }
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /F /T /PID ${pid}`, { stdio: 'ignore' });
      } else {
        process.kill(pid, 'SIGKILL');
      }
    } catch {
      // Process already exited.
    }
  }
  activeRuns.length = 0;
});

describe.skipIf(process.platform === 'win32')(
  'CLI second-signal forced exit (#534)',
  () => {
    it(
      'new: forces termination on a second SIGINT without reporting success',
      async () => {
        const fixture = createTempDirectoryFixture('stellarforge-signal-new-');
        try {
          const run = startCli(['new', 'demo-app'], fixture.path, {
            [SCAFFOLD_PAUSE_ENV]: String(SCAFFOLD_PAUSE_MS),
          });

          // The controlled pause keeps the command running (and its
          // command-local SIGINT listener installed) while both signals are
          // delivered.
          await delay(BOOT_DELAY_MS);
          run.child.kill('SIGINT');
          await delay(SIGNAL_GAP_MS);
          run.child.kill('SIGINT');

          const result = await waitForExit(run, 10_000);

          expect(result.timedOut).toBe(false);
          expect(run.stdoutText()).not.toContain('Created');
          expect(existsSync(join(fixture.path, 'demo-app'))).toBe(false);
          // The forced exit restores the OS default action: the process is
          // terminated by the signal instead of exiting normally.
          expect(result.signal).toBe('SIGINT');
        } finally {
          fixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );

    it(
      'new: cancels gracefully on the first SIGINT with the documented exit code',
      async () => {
        const fixture = createTempDirectoryFixture('stellarforge-signal-new-');
        try {
          const run = startCli(['new', 'demo-app'], fixture.path, {
            [SCAFFOLD_PAUSE_ENV]: String(SCAFFOLD_PAUSE_MS),
          });

          await delay(BOOT_DELAY_MS);
          run.child.kill('SIGINT');

          const result = await waitForExit(run, 15_000);

          expect(result.timedOut).toBe(false);
          expect(result.code).toBe(EXIT_CODES.cancelled);
          expect(run.stderrText()).toContain('Cancelled.');
          expect(run.stdoutText()).not.toContain('Created');
          expect(existsSync(join(fixture.path, 'demo-app'))).toBe(false);
        } finally {
          fixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );

    it(
      'new: completes normally when no signal is delivered (control case)',
      async () => {
        const fixture = createTempDirectoryFixture('stellarforge-signal-new-');
        try {
          const run = startCli(['new', 'demo-app'], fixture.path);

          const result = await waitForExit(run, 15_000);

          expect(result.timedOut).toBe(false);
          expect(result.code).toBe(EXIT_CODES.success);
          expect(run.stdoutText()).toContain('Created demo-app');
          expect(
            existsSync(join(fixture.path, 'demo-app', 'package.json')),
          ).toBe(true);
        } finally {
          fixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );

    it(
      'dev: forces termination on a second SIGINT',
      async () => {
        const fixture = createTempDirectoryFixture('stellarforge-signal-dev-');
        try {
          writePackageJson(fixture.path, 'signal-dev-app', {
            dev: 'node dev.js',
          });
          writeLongRunningChild(fixture.path, 'dev.js', 'dev-ready');

          const run = startCli(['dev'], fixture.path);
          await waitForOutput(run, 'dev-ready', 20_000);

          run.child.kill('SIGINT');
          await delay(SIGNAL_GAP_MS);
          run.child.kill('SIGINT');

          const result = await waitForExit(run, 10_000);

          expect(result.timedOut).toBe(false);
          expect(result.signal).toBe('SIGINT');
        } finally {
          fixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );

    it(
      'dev: cancels gracefully on the first SIGINT (control case)',
      async () => {
        const fixture = createTempDirectoryFixture('stellarforge-signal-dev-');
        try {
          writePackageJson(fixture.path, 'signal-dev-app', {
            dev: 'node dev.js',
          });
          writeFileSync(
            join(fixture.path, 'dev.js'),
            [
              "process.stdout.write('dev-ready\\n');",
              'setInterval(function () {}, 1000);',
              '',
            ].join('\n'),
          );

          const run = startCli(['dev'], fixture.path);
          await waitForOutput(run, 'dev-ready', 20_000);
          await delay(200);
          run.child.kill('SIGINT');

          const result = await waitForExit(run, 15_000);

          expect(result.timedOut).toBe(false);
          expect(result.code).toBe(EXIT_CODES.cancelled);
          expect(run.stderrText()).toContain('Cancelled.');
        } finally {
          fixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );

    it(
      'test: forces termination on a second SIGINT',
      async () => {
        const fixture = createTempDirectoryFixture('stellarforge-signal-test-');
        try {
          writePackageJson(fixture.path, 'signal-test-app', {
            test: 'node test.js',
          });
          writeLongRunningChild(fixture.path, 'test.js', 'suite-ready');

          const run = startCli(['test'], fixture.path);
          await waitForOutput(run, 'suite-ready', 20_000);

          run.child.kill('SIGINT');
          await delay(SIGNAL_GAP_MS);
          run.child.kill('SIGINT');

          const result = await waitForExit(run, 10_000);

          expect(result.timedOut).toBe(false);
          expect(result.signal).toBe('SIGINT');
        } finally {
          fixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );

    it(
      'deploy: forces termination on a second SIGINT',
      async () => {
        const fixture = createTempDirectoryFixture(
          'stellarforge-signal-deploy-',
        );
        const binFixture = createTempDirectoryFixture(
          'stellarforge-signal-bin-',
        );
        try {
          writeFileSync(
            join(fixture.path, 'Cargo.toml'),
            '[workspace]\nmembers = []\n',
          );
          writeGeneratedWasmArtifact(fixture.path);
          writeFakeStellar(binFixture.path);

          const run = startCli(
            ['deploy', '--network', 'testnet', '--source', 'deployer'],
            fixture.path,
            {
              PATH: `${binFixture.path}${delimiter}${process.env.PATH ?? ''}`,
            },
          );
          await waitForOutput(run, 'deploy-ready', 20_000);

          run.child.kill('SIGINT');
          await delay(SIGNAL_GAP_MS);
          run.child.kill('SIGINT');

          const result = await waitForExit(run, 10_000);

          expect(result.timedOut).toBe(false);
          expect(result.signal).toBe('SIGINT');
        } finally {
          fixture.cleanup();
          binFixture.cleanup();
        }
      },
      SIGNAL_TEST_TIMEOUT_MS,
    );
  },
);

describe('CLI signal listener ownership (#534)', () => {
  it('leaves no signal listener installed after the new command completes', () =>
    withTempDirectory(async (cwd) => {
      const sigintBefore = process.listenerCount('SIGINT');
      const sigtermBefore = process.listenerCount('SIGTERM');
      const cancellationBefore = process.listenerCount('cancellationRequested');

      const captured = createCapturedTerminalOutput();
      const command = createNewCommand({
        output: captured.output,
        cwd: () => cwd,
      });

      await command.parseAsync([
        'node',
        'new',
        'demo-app',
        '--template',
        'basic-app',
      ]);

      expect(existsSync(join(cwd, 'demo-app', 'package.json'))).toBe(true);
      expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
      expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);
      expect(process.listenerCount('cancellationRequested')).toBe(
        cancellationBefore,
      );
    }));
});
