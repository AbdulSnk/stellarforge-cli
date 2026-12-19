import {
  chmodSync,
  mkdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_CONTRACT_SOURCE_DEPTH,
  MAX_CONTRACT_SOURCE_ENTRIES,
  runDeploymentPreflight,
  validateGeneratedWasmArtifact,
} from '../src/deployment/project.js';
import { ValidationCliError } from '../src/errors/errors.js';
import {
  createTempDirectoryFixture,
  withTempDirectory,
  writeGeneratedWasmArtifact,
} from './helpers/index.js';

function prepareWorkspace(root: string): void {
  writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
  writeGeneratedWasmArtifact(root);
}

function canCreateFileSymlinks(): boolean {
  const fixture = createTempDirectoryFixture();
  try {
    writeFileSync(join(fixture.path, 'target'), 'target');
    symlinkSync(join(fixture.path, 'target'), join(fixture.path, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    fixture.cleanup();
  }
}

const fileSymlinksSupported = canCreateFileSymlinks();

describe('deployment contract-source traversal bounds', () => {
  it('fails safely when contract directories exceed the documented depth limit', () =>
    withTempDirectory((root) => {
      prepareWorkspace(root);
      const nested = join(
        root,
        'contracts',
        ...Array.from(
          { length: MAX_CONTRACT_SOURCE_DEPTH + 1 },
          (_, index) => `d${index}`,
        ),
      );
      mkdirSync(nested, { recursive: true });

      let caught: unknown;
      try {
        validateGeneratedWasmArtifact(root);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ValidationCliError);
      expect((caught as Error).message).toContain(
        `nested more than ${MAX_CONTRACT_SOURCE_DEPTH} levels deep`,
      );
      expect((caught as Error).message).not.toContain(root);

      const preflight = runDeploymentPreflight({
        cwd: root,
        network: 'testnet',
        source: 'deployer',
      });
      expect(preflight.passed).toBe(false);
    }));

  it('fails safely when contract source entries exceed the documented limit', () =>
    withTempDirectory((root) => {
      prepareWorkspace(root);
      const contracts = join(root, 'contracts');
      mkdirSync(contracts);
      for (let index = 0; index < MAX_CONTRACT_SOURCE_ENTRIES + 1; index += 1) {
        writeFileSync(join(contracts, `source-${index}.rs`), '');
      }

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        `exceeded the safe limit of ${MAX_CONTRACT_SOURCE_ENTRIES} entries`,
      );
    }));

  it.skipIf(
    process.platform === 'win32' ||
      (typeof process.getuid === 'function' && process.getuid() === 0),
  )(
    'fails safely when a contract source directory cannot be inspected',
    () =>
      withTempDirectory((root) => {
        prepareWorkspace(root);
        const unreadable = join(root, 'contracts', 'private');
        mkdirSync(unreadable, { recursive: true });
        writeFileSync(join(unreadable, 'lib.rs'), '');
        chmodSync(unreadable, 0o000);
        try {
          let caught: unknown;
          try {
            validateGeneratedWasmArtifact(root);
          } catch (error) {
            caught = error;
          }
          expect(caught).toBeInstanceOf(ValidationCliError);
          expect((caught as Error).message).toContain(
            'could not be inspected safely',
          );
          expect((caught as Error).message).not.toContain(root);
        } finally {
          chmodSync(unreadable, 0o700);
        }
      }),
  );

  it.skipIf(!fileSymlinksSupported)(
    'does not follow symlinked contract source entries when checking freshness',
    () =>
      withTempDirectory((root) => {
        prepareWorkspace(root);
        const contracts = join(root, 'contracts');
        const outside = join(root, 'outside-source.rs');
        mkdirSync(contracts);
        writeFileSync(outside, '// future timestamp\n');
        const future = new Date(Date.now() + 60_000);
        utimesSync(outside, future, future);
        symlinkSync(outside, join(contracts, 'linked.rs'));

        expect(() => validateGeneratedWasmArtifact(root)).not.toThrow();
      }),
  );
});
