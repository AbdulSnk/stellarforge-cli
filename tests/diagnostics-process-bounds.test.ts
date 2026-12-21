import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyCommandResult,
  MAX_DIAGNOSTIC_STREAM_BYTES,
  runCommand,
} from '../src/diagnostics/process.js';

describe('diagnostic process output bounds', () => {
  it('keeps executable and argv separate for paths and arguments with spaces', () => {
    const script =
      "process.stdout.write(JSON.stringify(process.argv.slice(1)))";
    const result = runCommand(process.execPath, [
      '-e',
      script,
      'value with spaces',
      'left&right',
    ]);

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([
      'value with spaces',
      'left&right',
    ]);
  });

  it.skipIf(process.platform !== 'win32')(
    'runs Windows command wrappers with spaces and inert argv',
    () => {
      const directory = mkdtempSync(
        join(tmpdir(), 'stellarforge wrapper space-'),
      );
      const executable = join(directory, 'wrapper with spaces.cmd');

      try {
        writeFileSync(
          executable,
          '@echo off\r\nnode -e "process.stdout.write(JSON.stringify(process.argv.slice(1)))" "%~1" "%~2"\r\n',
        );
        const result = runCommand(executable, [
          'value with spaces',
          'left&right',
        ]);

        expect(result.status).toBe(0);
        expect(JSON.parse(result.stdout)).toEqual([
          'value with spaces',
          'left&right',
        ]);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it('distinguishes a missing executable from a failed invocation', () => {
    const missing = runCommand(
      join(tmpdir(), 'stellarforge-no-such-command.exe'),
      [],
    );
    const failed = runCommand(process.execPath, ['-e', 'process.exit(7)']);

    expect(classifyCommandResult(missing)).toBe('missing-executable');
    expect(classifyCommandResult(failed)).toBe('failed');
  });

  it('uses deterministic locale values in external command environments', () => {
    const result = runCommand(process.execPath, [
      '-e',
      "process.stdout.write(JSON.stringify([process.env.LANG, process.env.LC_ALL, process.env.LANGUAGE]))",
    ]);

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(['C.UTF-8', 'C.UTF-8', 'C']);
  });

  it('bounds stdout and stderr independently while draining the child', () => {
    const script = `
      process.stdout.write('a'.repeat(${MAX_DIAGNOSTIC_STREAM_BYTES + 4096}));
      process.stderr.write('b'.repeat(${MAX_DIAGNOSTIC_STREAM_BYTES + 4096}));
    `;
    const result = runCommand(process.execPath, ['-e', script]);

    expect(result.status).toBe(0);
    expect(result.error).toBeUndefined();
    expect(result.stdout).toBe('a'.repeat(MAX_DIAGNOSTIC_STREAM_BYTES));
    expect(result.stderr).toBe('b'.repeat(MAX_DIAGNOSTIC_STREAM_BYTES));
  });

  it('trims an incomplete UTF-8 sequence at the retained byte limit', () => {
    const script = `
      process.stdout.write(
        Buffer.concat([
          Buffer.alloc(${MAX_DIAGNOSTIC_STREAM_BYTES - 1}, 0x61),
          Buffer.from('é', 'utf8'),
          Buffer.from('tail', 'utf8'),
        ]),
      );
    `;
    const result = runCommand(process.execPath, ['-e', script]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('a'.repeat(MAX_DIAGNOSTIC_STREAM_BYTES - 1));
    expect(result.stderr).toBe('');
  });

  it('enforces the runner timeout while the child is still producing output', () => {
    const script = `
      setInterval(() => {
        process.stdout.write('x'.repeat(1024));
        process.stderr.write('y'.repeat(1024));
      }, 5);
    `;
    const result = runCommand(process.execPath, ['-e', script], 150);

    expect(classifyCommandResult(result)).toBe('timed-out');
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(
      MAX_DIAGNOSTIC_STREAM_BYTES,
    );
    expect(Buffer.byteLength(result.stderr)).toBeLessThanOrEqual(
      MAX_DIAGNOSTIC_STREAM_BYTES,
    );
  });
});
