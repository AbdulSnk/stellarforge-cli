import { describe, expect, it } from 'vitest';
import {
  classifyCommandResult,
  MAX_DIAGNOSTIC_STREAM_BYTES,
  runCommand,
} from '../src/diagnostics/process.js';

describe('diagnostic process output bounds', () => {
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
