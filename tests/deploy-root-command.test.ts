import type * as childProcess from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DEPLOY_OUTPUT_STREAM_BYTES } from '../src/commands/deploy.js';
import {
  FakeChildProcess,
  runRootCommand,
  withTempDirectory,
  writeGeneratedWasmArtifact,
} from './helpers/index.js';

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));

vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof childProcess>()),
  spawn: spawnMock,
}));

const DEPLOY_CONTRACT_ID =
  'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const SECOND_CONTRACT_ID =
  'CBBDYF3CYMJEJTIVFESQYZTN67GO2R5D5IUABTCUG3HXQSRXCSOROBAN';

function prepareWorkspace(root: string): void {
  writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
  writeGeneratedWasmArtifact(root);
}

function mockDeployChild(exitCode: number, stdout: readonly string[]): void {
  spawnMock.mockImplementation(() => {
    const child = new FakeChildProcess();
    void child.finish(exitCode, { stdout: [...stdout] });
    return child;
  });
}

async function runProductionDeploy(root: string) {
  const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(root);
  try {
    return await runRootCommand([
      'deploy',
      '--network',
      'testnet',
      '--source',
      'deployer',
    ]);
  } finally {
    cwdSpy.mockRestore();
  }
}

beforeEach(() => {
  spawnMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('production root deploy command output validation', () => {
  it('accepts the documented Testnet deployment result through the real root command', () =>
    withTempDirectory(async (root) => {
      prepareWorkspace(root);
      mockDeployChild(0, [`${DEPLOY_CONTRACT_ID}\n`]);

      const result = await runProductionDeploy(root);

      expect(result.exitCode).toBe(0);
      expect(spawnMock).toHaveBeenCalledTimes(1);
    }));

  it('accepts warnings and noisy output that still contain one valid contract ID', () =>
    withTempDirectory(async (root) => {
      prepareWorkspace(root);
      mockDeployChild(0, [
        'warning: simulate output includes install logs\n',
        `${DEPLOY_CONTRACT_ID}\n`,
      ]);

      const result = await runProductionDeploy(root);

      expect(result.exitCode).toBe(0);
    }));

  it.each([
    ['missing ID', ['Deployment completed without an identifier\n']],
    ['malformed ID', ['Contract deployed: CAAAA-bad\n']],
      [
        'conflicting IDs',
        [`${DEPLOY_CONTRACT_ID}\n`, `${SECOND_CONTRACT_ID}\n`],
      ],
  ])('rejects %s even on a zero exit', async (_label, stdout) =>
    withTempDirectory(async (root) => {
      prepareWorkspace(root);
      mockDeployChild(0, stdout);

      const result = await runProductionDeploy(root);

      expect(result.exitCode).not.toBe(0);
    }),
  );

  it('rejects bounded truncated output instead of accepting a partial ID', () =>
    withTempDirectory(async (root) => {
      prepareWorkspace(root);
      mockDeployChild(0, [
        `${'noise '.repeat(
          Math.ceil(MAX_DEPLOY_OUTPUT_STREAM_BYTES / 6) + 1,
        )}${DEPLOY_CONTRACT_ID}\n`,
      ]);

      const result = await runProductionDeploy(root);

      expect(result.exitCode).not.toBe(0);
    }));

  it('rejects a valid-looking contract ID when the subprocess exit code is non-zero', () =>
    withTempDirectory(async (root) => {
      prepareWorkspace(root);
      mockDeployChild(1, [`${DEPLOY_CONTRACT_ID}\n`]);

      const result = await runProductionDeploy(root);

      expect(result.exitCode).not.toBe(0);
    }));
});
