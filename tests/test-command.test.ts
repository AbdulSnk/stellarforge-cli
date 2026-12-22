import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createTestCommand } from '../src/commands/test.js';
import type { ManagedChildProcess } from '../src/dev/orchestrator.js';
import { SubprocessCliError } from '../src/errors/errors.js';
import {
  createCapturedTerminalOutput,
  withTempDirectory,
} from './helpers/index.js';

class TestChild implements ManagedChildProcess {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  #exitListener:
    ((code: number | null, signal: NodeJS.Signals | null) => void) | undefined;

  once(event: 'error', listener: (error: Error) => void): this;
  once(
    event: 'exit',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): this;
  once(
    event: 'error' | 'exit',
    listener:
      | ((error: Error) => void)
      | ((code: number | null, signal: NodeJS.Signals | null) => void),
  ): this {
    if (event === 'exit') {
      this.#exitListener = listener as (
        code: number | null,
        signal: NodeJS.Signals | null,
      ) => void;
    }
    return this;
  }

  kill(): boolean {
    return true;
  }

  exit(code: number): void {
    // End both stdio streams so the supervisor observes the full lifecycle.
    this.stdout.end();
    this.stderr.end();
    this.#exitListener?.(code, null);
  }
}

describe('test command', () => {
  it('rejects an empty workflow plan without starting a child process', async () => {
    const spawnProcess = vi.fn();
    const captured = createCapturedTerminalOutput();
    const command = createTestCommand({
      cwd: () => '/workspace',
      output: captured.output,
      resolvePlan: () => [],
      spawnProcess: spawnProcess as never,
    });

    await expect(command.parseAsync(['node', 'test'])).rejects.toThrow(
      'No test workflows are configured.',
    );
    expect(captured.stdoutText()).toBe('');
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('streams project test output and completes on a successful child result', async () => {
    const child = new TestChild();
    const captured = createCapturedTerminalOutput();
    const command = createTestCommand({
      cwd: () => '/workspace',
      output: captured.output,
      resolvePlan: () => [
        {
          label: 'demo:test',
          command: 'npm',
          args: ['run', 'test'],
          cwd: '/workspace',
        },
      ],
      spawnProcess: () => child,
    });

    const running = command.parseAsync(['node', 'test']);
    child.stdout.write('all tests passed\n');
    child.exit(0);
    await running;

    expect(captured.stdoutText()).toContain('Running 1 project test workflow.');
    expect(captured.stdoutText()).toContain('[demo:test] all tests passed');
  });

  it('preserves failing project tests as a non-zero subprocess failure', async () => {
    const child = new TestChild();
    const command = createTestCommand({
      cwd: () => '/workspace',
      resolvePlan: () => [
        {
          label: 'demo:test',
          command: 'npm',
          args: ['run', 'test'],
          cwd: '/workspace',
        },
      ],
      spawnProcess: () => child,
    });

    const running = command.parseAsync(['node', 'test']);
    child.exit(9);

    await expect(running).rejects.toBeInstanceOf(SubprocessCliError);
  });

  it('runs hybrid workflows sequentially and fails when Cargo tests fail', async () => {
    await withTempDirectory(async (root) => {
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'hybrid-app', scripts: { test: 'vitest run' } }),
      );
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const spawnedLabels: string[] = [];
      let nodeChild: TestChild | undefined;

      const command = createTestCommand({
        cwd: () => root,
        spawnProcess(spec) {
          spawnedLabels.push(spec.label);
          if (spec.label === 'cargo:test') {
            expect(nodeChild?.stdout.writableEnded).toBe(true);
          }

          const child = new TestChild();
          if (spec.label === 'hybrid-app:test') {
            nodeChild = child;
          }
          queueMicrotask(() => child.exit(spec.label === 'cargo:test' ? 5 : 0));
          return child;
        },
        terminationGraceMs: 1,
      });

      await expect(command.parseAsync(['node', 'test'])).rejects.toThrow(
        "Development process 'cargo:test' exited unexpectedly with code 5.",
      );
      expect(spawnedLabels).toEqual(['hybrid-app:test', 'cargo:test']);
    });
  });
});
