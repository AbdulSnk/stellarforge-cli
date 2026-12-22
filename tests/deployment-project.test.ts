import { lstatSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GENERATED_WASM_ARTIFACT_PATH,
  MAX_WASM_ARTIFACT_SIZE_BYTES,
  resolveTestnetDeploymentPlan,
  runDeploymentPreflight,
  validateGeneratedWasmArtifact,
  WASM_MAGIC_HEADER,
} from '../src/deployment/project.js';
import { ValidationCliError } from '../src/errors/errors.js';
import {
  createGenericWasmBytes,
  createValidSorobanWasmBytes,
  withTempDirectory,
  writeGeneratedWasmArtifact,
} from './helpers/index.js';

describe('Testnet deployment plan', () => {
  it('builds a safe Stellar CLI argument array for an explicit Testnet deployment', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      writeGeneratedWasmArtifact(root);

      expect(
        resolveTestnetDeploymentPlan({
          cwd: root,
          network: 'testnet',
          source: 'deployer',
        }),
      ).toEqual([
        {
          label: 'stellar:deploy',
          command: process.platform === 'win32' ? 'stellar.exe' : 'stellar',
          args: [
            'contract',
            'deploy',
            '--wasm',
            GENERATED_WASM_ARTIFACT_PATH,
            '--source-account',
            'deployer',
            '--network',
            'testnet',
          ],
          cwd: root,
        },
      ]);
    }));

  it.each(['mainnet', 'futurenet', 'local', 'TESTNET', ''])(
    'rejects unsupported network %j before side effects',
    (network) =>
      withTempDirectory((root) => {
        writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
        writeGeneratedWasmArtifact(root);
        expect(() =>
          resolveTestnetDeploymentPlan({ cwd: root, network, source: 'alice' }),
        ).toThrow('only the explicit `--network testnet`');
      }),
  );

  it.each([
    'SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'seed phrase words',
    '../identity',
    'alice/bob',
    '-flag',
  ])('rejects unsafe source value %j', (source) =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      writeGeneratedWasmArtifact(root);
      expect(() =>
        resolveTestnetDeploymentPlan({
          cwd: root,
          network: 'testnet',
          source,
        }),
      ).toThrow(ValidationCliError);
    }),
  );

  it('rejects a missing generated Wasm artifact before planning', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');

      expect(() =>
        resolveTestnetDeploymentPlan({
          cwd: root,
          network: 'testnet',
          source: 'alice',
        }),
      ).toThrow('generated Wasm artifact is missing');
    }));

  it('rejects an empty generated Wasm artifact', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(dirname(artifactPath), { recursive: true });
      writeFileSync(artifactPath, Buffer.alloc(0));

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'not a non-empty regular file',
      );
    }));

  it('rejects an oversized generated Wasm artifact', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(dirname(artifactPath), { recursive: true });
      const buf = Buffer.alloc(MAX_WASM_ARTIFACT_SIZE_BYTES + 1);
      WASM_MAGIC_HEADER.copy(buf);
      writeFileSync(artifactPath, buf);

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'exceeds the maximum allowed Soroban contract size',
      );
    }));

  it('accepts a generated Wasm artifact at the maximum allowed size', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(dirname(artifactPath), { recursive: true });
      writeFileSync(
        artifactPath,
        createValidSorobanWasmBytes(MAX_WASM_ARTIFACT_SIZE_BYTES),
      );

      expect(() => validateGeneratedWasmArtifact(root)).not.toThrow();
    }));

  it('rejects an unexpected format artifact (non-Wasm magic bytes)', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(dirname(artifactPath), { recursive: true });
      writeFileSync(artifactPath, Buffer.from('console.log("not wasm");\n'));

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'not a valid WebAssembly binary',
      );
    }));

  it('rejects a truncated Wasm header (< 8 bytes)', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(dirname(artifactPath), { recursive: true });
      writeFileSync(artifactPath, Buffer.from([0x00, 0x61, 0x73, 0x6d]));

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'not a valid WebAssembly binary',
      );
    }));

  it('rejects an unexpected Wasm version', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(dirname(artifactPath), { recursive: true });
      writeFileSync(
        artifactPath,
        Buffer.from([0x00, 0x61, 0x73, 0x6d, 2, 0, 0, 0]),
      );

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'not a valid WebAssembly binary',
      );
    }));

  it('rejects when the artifact path is a directory', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      const artifactPath = join(
        root,
        ...GENERATED_WASM_ARTIFACT_PATH.split('/'),
      );
      mkdirSync(artifactPath, { recursive: true });

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'not a non-empty regular file',
      );
    }));

  it('rejects unsupported project layouts', () =>
    withTempDirectory((root) => {
      expect(() =>
        resolveTestnetDeploymentPlan({
          cwd: root,
          network: 'testnet',
          source: 'alice',
        }),
      ).toThrow('No Cargo.toml workspace was found');
    }));
});

function writeArtifactBytes(root: string, bytes: Buffer): void {
  const artifactPath = join(root, ...GENERATED_WASM_ARTIFACT_PATH.split('/'));
  mkdirSync(dirname(artifactPath), { recursive: true });
  writeFileSync(artifactPath, bytes);
}

describe('Wasm artifact Soroban compatibility boundaries (SW-336)', () => {
  it.each([
    ['zero bytes', Buffer.alloc(0), 'not a non-empty regular file'],
    [
      'undersized (< 8 bytes)',
      Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00]),
      'not a valid WebAssembly binary',
    ],
    [
      'exact 8-byte generic Wasm header',
      createGenericWasmBytes(),
      'not a compatible Soroban contract',
    ],
    [
      'malformed magic bytes',
      Buffer.from([0x6d, 0x73, 0x61, 0x00, 0x01, 0x00, 0x00, 0x00]),
      'not a valid WebAssembly binary',
    ],
    [
      'unsupported Wasm version',
      Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x02, 0x00, 0x00, 0x00]),
      'not a valid WebAssembly binary',
    ],
  ])('rejects %s before deployment', (_name, bytes, message) =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      writeArtifactBytes(root, bytes);

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(message);
    }),
  );

  it('rejects a structurally valid generic Wasm module as incompatible with Soroban', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      writeArtifactBytes(
        root,
        Buffer.concat([
          WASM_MAGIC_HEADER,
          Buffer.from([0x00, 0x03, 0x01, 0x61, 0x00]),
        ]),
      );

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'not a compatible Soroban contract',
      );
      const preflight = runDeploymentPreflight({
        cwd: root,
        network: 'testnet',
        source: 'deployer',
      });
      expect(preflight.passed).toBe(false);
    }));

  it('accepts an exact 128 KiB valid Soroban artifact', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      writeArtifactBytes(
        root,
        createValidSorobanWasmBytes(MAX_WASM_ARTIFACT_SIZE_BYTES),
      );

      expect(() => validateGeneratedWasmArtifact(root)).not.toThrow();
    }));

  it('rejects an artifact one byte over the 128 KiB limit', () =>
    withTempDirectory((root) => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
      writeArtifactBytes(
        root,
        createValidSorobanWasmBytes(MAX_WASM_ARTIFACT_SIZE_BYTES + 1),
      );

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'exceeds the maximum allowed Soroban contract size',
      );
    }));
});

describe('deployment artifact build-input freshness (SW-327)', () => {
  const baseMtime = new Date(Date.now() - 10_000);
  const artifactMtime = new Date(Date.now() + 10_000);

  function prepareWorkspace(root: string): {
    readonly artifactPath: string;
    readonly sourcePath: string;
  } {
    const artifactPath = join(root, ...GENERATED_WASM_ARTIFACT_PATH.split('/'));
    const sourcePath = join(root, 'contracts', 'hello', 'src', 'lib.rs');
    writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
    mkdirSync(dirname(sourcePath), { recursive: true });
    writeFileSync(sourcePath, '#![no_std]\n');
    writeGeneratedWasmArtifact(root);
    utimesSync(sourcePath, baseMtime, baseMtime);
    utimesSync(artifactPath, artifactMtime, artifactMtime);
    return { artifactPath, sourcePath };
  }

  it('accepts unchanged inputs and absent optional toolchain files', () =>
    withTempDirectory((root) => {
      prepareWorkspace(root);

      expect(() => validateGeneratedWasmArtifact(root)).not.toThrow();
      expect(() => validateGeneratedWasmArtifact(root)).not.toThrow();
    }));

  it.each(['rust-toolchain', 'rust-toolchain.toml'])(
    'treats a newer supported %s file as a stale build input',
    (toolchainFile) =>
      withTempDirectory((root) => {
        prepareWorkspace(root);
        const toolchainPath = join(root, toolchainFile);
        writeFileSync(toolchainPath, '[toolchain]\nchannel = "1.84.0"\n');
        const newer = new Date(artifactMtime.getTime() + 5_000);
        utimesSync(toolchainPath, newer, newer);

        expect(() => validateGeneratedWasmArtifact(root)).toThrow(
          'artifact is stale',
        );
      }),
  );

  it.each([
    ['Cargo.lock', join('Cargo.lock')],
    ['Cargo build configuration', join('.cargo', 'config.toml')],
    ['contract source', join('contracts', 'hello', 'src', 'lib.rs')],
  ])('treats a newer %s as a stale build input', (_label, relativePath) =>
    withTempDirectory((root) => {
      prepareWorkspace(root);
      const inputPath = join(root, relativePath);
      mkdirSync(dirname(inputPath), { recursive: true });
      writeFileSync(inputPath, 'changed build input\n');
      const newer = new Date(artifactMtime.getTime() + 5_000);
      utimesSync(inputPath, newer, newer);

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'artifact is stale',
      );
    }),
  );

  it('ignores unrelated project files when checking freshness', () =>
    withTempDirectory((root) => {
      prepareWorkspace(root);
      const unrelatedPath = join(root, 'README.md');
      writeFileSync(unrelatedPath, 'unrelated documentation\n');
      const newer = new Date(artifactMtime.getTime() + 5_000);
      utimesSync(unrelatedPath, newer, newer);

      expect(() => validateGeneratedWasmArtifact(root)).not.toThrow();
    }));

  it('detects contract source changes even when timestamps are preserved', () =>
    withTempDirectory((root) => {
      const { sourcePath } = prepareWorkspace(root);
      validateGeneratedWasmArtifact(root);
      const original = lstatSync(sourcePath);
      const originalAtime = original.atime;
      const originalMtime = original.mtime;

      writeFileSync(sourcePath, '#![no_std]\n// SENTINEL-SOURCE-CONTENT\n');
      utimesSync(sourcePath, originalAtime, originalMtime);

      let caught: unknown;
      try {
        validateGeneratedWasmArtifact(root);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ValidationCliError);
      expect((caught as Error).message).toContain('artifact is stale');
      expect((caught as Error).message).not.toContain(root);
      expect((caught as Error).message).not.toContain(
        'SENTINEL-SOURCE-CONTENT',
      );
    }));

  it('detects toolchain selection content changes with preserved timestamps', () =>
    withTempDirectory((root) => {
      prepareWorkspace(root);
      const toolchainPath = join(root, 'rust-toolchain.toml');
      writeFileSync(toolchainPath, '[toolchain]\nchannel = "1.84.0"\n');
      utimesSync(toolchainPath, baseMtime, baseMtime);
      validateGeneratedWasmArtifact(root);
      const original = lstatSync(toolchainPath);

      writeFileSync(toolchainPath, '[toolchain]\nchannel = "1.90.0"\n');
      utimesSync(toolchainPath, original.atime, original.mtime);

      expect(() => validateGeneratedWasmArtifact(root)).toThrow(
        'artifact is stale',
      );
    }));
});
