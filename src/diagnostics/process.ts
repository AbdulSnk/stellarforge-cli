import { spawnSync } from 'node:child_process';
import { TextDecoder } from 'node:util';
import { buildSafeChildEnvironment } from '../dev/environment.js';
import { redactSecretLikeText } from '../output/redaction.js';
import { crossSpawnModulePath } from '../process/spawn.js';

export const DIAGNOSTIC_COMMAND_TIMEOUT_MS = 5_000;
export const DIAGNOSTIC_KILL_SIGNAL_GRACE_MS = 1_000;
export const DIAGNOSTIC_TOTAL_TIMEOUT_MS = 15_000;
export const DIAGNOSTIC_RUN_TIMEOUT_MS = DIAGNOSTIC_TOTAL_TIMEOUT_MS;
export const DIAGNOSTIC_TOTAL_BUDGET_MS = DIAGNOSTIC_TOTAL_TIMEOUT_MS;

/** Maximum UTF-8 bytes retained from each diagnostic child output stream. */
export const MAX_DIAGNOSTIC_STREAM_BYTES = 64 * 1024;
export const MAX_DIAGNOSTIC_OUTPUT_BYTES = MAX_DIAGNOSTIC_STREAM_BYTES;
export const MAX_DIAGNOSTIC_STDOUT_BYTES = MAX_DIAGNOSTIC_STREAM_BYTES;
export const MAX_DIAGNOSTIC_STDERR_BYTES = MAX_DIAGNOSTIC_STREAM_BYTES;

/**
 * Hard outer spawnSync buffer limit for the runner's encoded JSON payload.
 * Sized to fit the bounded streams even when every byte requires JSON
 * escaping, while still preventing unchecked output buffering.
 */
export const DIAGNOSTIC_RUNNER_MAX_BUFFER_BYTES = 1024 * 1024;

export interface CommandResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

export type RunCommand = (
  executable: string,
  args: readonly string[],
  timeoutMs?: number,
) => CommandResult;

const RUNNER_SCRIPT = `
const { spawnSync } = require('node:child_process');
const { TextDecoder } = require('node:util');

const [executable, argsJson, timeoutMsRaw, envJson, crossSpawnPath] = process.argv.slice(1);
const spawn = require(crossSpawnPath);
const args = JSON.parse(argsJson);
const timeoutMs = Number(timeoutMsRaw);
const env = JSON.parse(envJson);
const MAX_STREAM_BYTES = ${MAX_DIAGNOSTIC_STREAM_BYTES};
const decoder = new TextDecoder('utf-8');

const child = spawn(executable, args, {
  shell: false,
  stdio: ['ignore', 'pipe', 'pipe'],
  env,
});

const stdoutState = { chunks: [], bytes: 0, truncated: false };
const stderrState = { chunks: [], bytes: 0, truncated: false };
let spawnError;
let status = null;
let settled = false;
let exited = false;
let timedOut = false;
let timeoutTimer;
let fallbackTimer;

function appendBounded(state, chunk) {
  const buffer = Buffer.isBuffer(chunk)
    ? chunk
    : Buffer.from(String(chunk), 'utf8');
  if (state.bytes >= MAX_STREAM_BYTES) {
    if (buffer.length > 0) state.truncated = true;
    return;
  }

  const remaining = MAX_STREAM_BYTES - state.bytes;
  const slice = buffer.length > remaining ? buffer.subarray(0, remaining) : buffer;
  if (slice.length > 0) {
    state.chunks.push(slice);
    state.bytes += slice.length;
  }
  if (buffer.length > slice.length) state.truncated = true;
}

function trimIncompleteUtf8(buffer) {
  const length = buffer.length;
  if (length === 0) return buffer;

  let index = length - 1;
  let continuation = 0;
  while (index >= 0 && (buffer[index] & 0xc0) === 0x80 && continuation < 3) {
    index -= 1;
    continuation += 1;
  }
  if (index < 0) return buffer;

  const lead = buffer[index];
  let expected = 1;
  if ((lead & 0x80) === 0) expected = 1;
  else if ((lead & 0xe0) === 0xc0) expected = 2;
  else if ((lead & 0xf0) === 0xe0) expected = 3;
  else if ((lead & 0xf8) === 0xf0) expected = 4;
  else expected = 1;

  if (length - index < expected) {
    return buffer.subarray(0, index);
  }
  return buffer;
}

function decodeBounded(state) {
  const buffer = Buffer.concat(state.chunks, state.bytes);
  const safe = state.truncated ? trimIncompleteUtf8(buffer) : buffer;
  return decoder.decode(safe);
}

function clearTimeoutTimer() {
  if (timeoutTimer !== undefined) {
    clearTimeout(timeoutTimer);
    timeoutTimer = undefined;
  }
}

function clearTimers() {
  clearTimeoutTimer();
  if (fallbackTimer !== undefined) {
    clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
  }
}

child.stdout.on('data', (chunk) => appendBounded(stdoutState, chunk));
child.stderr.on('data', (chunk) => appendBounded(stderrState, chunk));

function finish() {
  if (settled) return;
  settled = true;
  clearTimers();

  const payload = {
    status,
    stdout: decodeBounded(stdoutState),
    stderr: decodeBounded(stderrState),
    stdoutTruncated: stdoutState.truncated,
    stderrTruncated: stderrState.truncated,
  };
  if (spawnError) {
    payload.error = {
      message: String(spawnError.message || spawnError),
      code: spawnError.code,
    };
  } else if (timedOut) {
    payload.error = {
      message: 'Command timed out after ' + timeoutMs + 'ms',
      code: 'ETIMEDOUT',
    };
  }

  process.stdout.write(JSON.stringify(payload));
}

function killNow() {
  if (settled || exited || !child.pid) return;

  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      shell: false,
    });
    return;
  }

  try { process.kill(child.pid, 'SIGKILL'); } catch {}
}

child.on('error', (error) => {
  spawnError = error;
  finish();
});

child.on('exit', (code) => {
  exited = true;
  status = code;
  clearTimeoutTimer();
});

child.on('close', (code) => {
  status = code;
  finish();
});

timeoutTimer = setTimeout(() => {
  if (settled || exited) return;
  timedOut = true;
  killNow();
  // Fallback in case close never arrives after termination.
  fallbackTimer = setTimeout(finish, 250);
  fallbackTimer.unref?.();
}, timeoutMs);

timeoutTimer.unref?.();
`;

const diagnosticDecoder = new TextDecoder('utf-8');

function trimIncompleteUtf8Buffer(buffer: Buffer): Buffer {
  const length = buffer.length;
  if (length === 0) return buffer;

  let index = length - 1;
  let continuation = 0;
  while (index >= 0 && (buffer[index]! & 0xc0) === 0x80 && continuation < 3) {
    index -= 1;
    continuation += 1;
  }
  if (index < 0) return buffer;

  const lead = buffer[index]!;
  let expected = 1;
  if ((lead & 0x80) === 0) expected = 1;
  else if ((lead & 0xe0) === 0xc0) expected = 2;
  else if ((lead & 0xf0) === 0xe0) expected = 3;
  else if ((lead & 0xf8) === 0xf0) expected = 4;
  else expected = 1;

  if (length - index < expected) {
    return buffer.subarray(0, index);
  }
  return buffer;
}

function boundDiagnosticStreamText(text: string): string {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= MAX_DIAGNOSTIC_STREAM_BYTES) {
    return text;
  }
  return diagnosticDecoder.decode(
    trimIncompleteUtf8Buffer(
      buffer.subarray(0, MAX_DIAGNOSTIC_STREAM_BYTES),
    ),
  );
}

function parseRunnerOutput(raw: string): CommandResult | undefined {
  const text = raw.trim();
  if (text.length === 0) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(text) as {
      status?: number | null;
      stdout?: string;
      stderr?: string;
      error?: { message?: string; code?: string };
    };

    const error =
      parsed.error === undefined
        ? undefined
        : Object.assign(
            new Error(parsed.error.message ?? 'Command failed'),
            parsed.error.code ? { code: parsed.error.code } : {},
          );

    return {
      status: parsed.status ?? null,
      stdout: boundDiagnosticStreamText(parsed.stdout ?? ''),
      stderr: boundDiagnosticStreamText(parsed.stderr ?? ''),
      ...(error ? { error } : {}),
    };
  } catch {
    return undefined;
  }
}

export const runCommand: RunCommand = (
  executable,
  args,
  timeoutMs = DIAGNOSTIC_COMMAND_TIMEOUT_MS,
) => {
  const boundedTimeoutMs = Math.max(
    1,
    Math.min(DIAGNOSTIC_COMMAND_TIMEOUT_MS, Math.ceil(timeoutMs)),
  );
  const safeEnvironment = buildSafeChildEnvironment(process.env);
  const runner = spawnSync(
    process.execPath,
    [
      '-e',
      RUNNER_SCRIPT,
      executable,
      JSON.stringify([...args]),
      String(boundedTimeoutMs),
      JSON.stringify(safeEnvironment),
      crossSpawnModulePath,
    ],
    {
      encoding: 'utf8',
      shell: false,
      timeout: boundedTimeoutMs + 1_500,
      maxBuffer: DIAGNOSTIC_RUNNER_MAX_BUFFER_BYTES,
      env: safeEnvironment,
    },
  );

  const parsed = parseRunnerOutput(runner.stdout ?? '');
  if (parsed !== undefined) {
    return parsed;
  }

  if (runner.error) {
    if ((runner.error as NodeJS.ErrnoException).code === 'ENOBUFS') {
      return {
        status: null,
        stdout: '',
        stderr: '',
        error: Object.assign(
          new Error(
            'Diagnostic command output exceeded the safe capture limit.',
          ),
          { code: 'ENOBUFS' },
        ),
      };
    }

    const stdout = boundDiagnosticStreamText(runner.stdout ?? '');
    const stderr = boundDiagnosticStreamText(runner.stderr ?? '');

    if ((runner.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
      return {
        status: null,
        stdout,
        stderr,
        error: Object.assign(
          new Error(`Command timed out after ${boundedTimeoutMs}ms`),
          { code: 'ETIMEDOUT' },
        ),
      };
    }

    return {
      status: runner.status,
      stdout,
      stderr,
      error: runner.error,
    };
  }

  return {
    status: runner.status,
    stdout: boundDiagnosticStreamText(runner.stdout ?? ''),
    stderr: boundDiagnosticStreamText(runner.stderr ?? ''),
    ...(runner.status === 0
      ? {}
      : {
          error: new Error(
            (runner.stderr ?? '').trim() || 'Command runner failed',
          ),
        }),
  };
};

export type CommandOutcome =
  'ok' | 'missing-executable' | 'timed-out' | 'failed';

export function redactDiagnosticCommandArgs(
  args: readonly string[],
): readonly string[] {
  return args.map((arg) => redactSecretLikeText(arg));
}

export function formatDiagnosticCommand(
  executable: string,
  args: readonly string[],
): string {
  return [
    redactSecretLikeText(executable),
    ...redactDiagnosticCommandArgs(args),
  ].join(' ');
}

/**
 * Recognizes the platform-specific ways Node reports that an executable could
 * not be found, without inspecting or reflecting raw process output.
 */
export function isExecutableNotFound(error: unknown): boolean {
  if (error === null || typeof error !== 'object') {
    return false;
  }

  if ((error as { code?: unknown }).code === 'ENOENT') {
    return true;
  }

  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && /\bENOENT\b/.test(message);
}

/**
 * Classifies a command result into a small, shared set of outcomes so every
 * diagnostic treats a missing executable consistently.
 */
export function classifyCommandResult(result: CommandResult): CommandOutcome {
  if (
    result.error !== undefined &&
    (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
  ) {
    return 'timed-out';
  }

  if (result.error !== undefined && isExecutableNotFound(result.error)) {
    return 'missing-executable';
  }

  if (result.error !== undefined || result.status !== 0) {
    return 'failed';
  }

  return 'ok';
}
