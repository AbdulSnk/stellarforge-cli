import { createHash } from 'node:crypto';
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  writeSync,
  type Dirent,
  type Stats,
} from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { validateIdentityAlias } from '../config/schema.js';
import type { DevProcessSpec } from '../dev/project.js';
import { SubprocessCliError, ValidationCliError } from '../errors/errors.js';
import { redactSecretLikeText } from '../output/redaction.js';

export const DEPLOYMENT_TIMEOUT_MS = 10 * 60 * 1000;
export const DEPLOYMENT_TERMINATION_GRACE_MS = 5 * 1000;
export const GENERATED_WASM_ARTIFACT_PATH =
  'target/wasm32v1-none/release/stellarforge-starter-contract.wasm';

/**
 * Documented maximum size for a Soroban contract Wasm artifact on Stellar
 * networks (128 KiB = 131,072 bytes).
 */
export const MAX_WASM_ARTIFACT_SIZE_BYTES = 128 * 1024;

/**
 * Standard WebAssembly binary header length (4-byte magic + 4-byte version).
 */
export const WASM_HEADER_SIZE_BYTES = 8;

/**
 * Standard WebAssembly binary magic bytes (`\0asm`).
 */
export const WASM_MAGIC_BYTES = Buffer.from([0x00, 0x61, 0x73, 0x6d]);

export const MAX_CONTRACT_SOURCE_DEPTH = 32;
export const MAX_CONTRACT_SOURCE_ENTRIES = 4_096;

export const SUPPORTED_TOOLCHAIN_INPUT_FILES = [
  'rust-toolchain',
  'rust-toolchain.toml',
] as const;

export const SUPPORTED_CARGO_CONFIG_INPUT_FILES = [
  '.cargo/config',
  '.cargo/config.toml',
] as const;

export const SUPPORTED_ROOT_BUILD_INPUT_FILES = [
  'Cargo.toml',
  'Cargo.lock',
  ...SUPPORTED_TOOLCHAIN_INPUT_FILES,
  ...SUPPORTED_CARGO_CONFIG_INPUT_FILES,
  'build.rs',
] as const;

export const MAX_BUILD_INPUT_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_BUILD_INPUT_TOTAL_BYTES = 64 * 1024 * 1024;
export const MAX_ARTIFACT_FRESHNESS_SIDECAR_BYTES = 4 * 1024;
export const ARTIFACT_FRESHNESS_SIDECAR_PATH = `${GENERATED_WASM_ARTIFACT_PATH}.freshness.json`;
export const SOROBAN_CONTRACT_SPEC_SECTION = 'contractspecv0';
export const SOROBAN_CONTRACT_ENV_META_SECTION = 'contractenvmetav0';

const BUILD_INPUT_FINGERPRINT_PREFIX = 'stellarforge-build-inputs-v1';

interface BuildInputFile {
  readonly relativePath: string;
  readonly path: string;
  readonly stat: Stats;
}

interface BuildInputFingerprint {
  readonly digest: string;
  readonly newestMtimeMs: number;
}

interface ArtifactFreshnessRecord {
  readonly version: 1;
  readonly artifactSha256: string;
  readonly inputsSha256: string;
  readonly artifactMtimeMs: number;
}

function inspectSourceStat(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return undefined;
    }
    throw new ValidationCliError(
      'Contract source entries could not be inspected safely. Check file permissions and retry.',
      { cause: error },
    );
  }
}

function sortedDirectoryEntries(
  directory: string,
  depth: number,
  remaining: { count: number },
): readonly Dirent[] {
  let directoryStat: Stats;
  try {
    directoryStat = lstatSync(directory);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return [];
    }
    throw new ValidationCliError(
      'Contract source directories could not be inspected safely. Check directory permissions and retry.',
      { cause: error },
    );
  }

  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
    return [];
  }
  if (depth > MAX_CONTRACT_SOURCE_DEPTH) {
    throw new ValidationCliError(
      `Contract source directories are nested more than ${MAX_CONTRACT_SOURCE_DEPTH} levels deep and cannot be inspected safely. Move nested sources closer to contracts/ and retry.`,
    );
  }

  let entries: readonly Dirent[];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    throw new ValidationCliError(
      'Contract source directories could not be inspected safely. Check directory permissions and retry.',
      { cause: error },
    );
  }

  const sorted = [...entries].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
  remaining.count += sorted.length;
  if (remaining.count > MAX_CONTRACT_SOURCE_ENTRIES) {
    throw new ValidationCliError(
      `Contract source traversal exceeded the safe limit of ${MAX_CONTRACT_SOURCE_ENTRIES} entries. Remove generated or unrelated files from contracts/ and retry.`,
    );
  }
  return sorted;
}

function normalizeRelativePath(projectRoot: string, path: string): string {
  return relative(projectRoot, path).split(/[\\/]/).join('/');
}

function collectBuildInputFiles(
  projectRoot: string,
): readonly BuildInputFile[] {
  const files: BuildInputFile[] = [];

  for (const rootInput of SUPPORTED_ROOT_BUILD_INPUT_FILES) {
    const inputPath = resolve(projectRoot, rootInput);
    const inputStat = inspectSourceStat(inputPath);
    if (
      inputStat !== undefined &&
      !inputStat.isSymbolicLink() &&
      inputStat.isFile()
    ) {
      files.push({ relativePath: rootInput, path: inputPath, stat: inputStat });
    }
  }

  const remaining = { count: 0 };
  const visit = (directory: string, depth: number): void => {
    const entries = sortedDirectoryEntries(directory, depth, remaining);
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const entryPath = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        visit(entryPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const entryStat = inspectSourceStat(entryPath);
      if (entryStat === undefined) {
        throw new ValidationCliError(
          'Contract source entries could not be inspected safely. Check file permissions and retry.',
        );
      }
      if (entryStat.isSymbolicLink() || !entryStat.isFile()) {
        continue;
      }
      files.push({
        relativePath: normalizeRelativePath(projectRoot, entryPath),
        path: entryPath,
        stat: entryStat,
      });
    }
  };

  visit(resolve(projectRoot, 'contracts'), 0);

  return files.sort((left, right) =>
    left.relativePath < right.relativePath
      ? -1
      : left.relativePath > right.relativePath
        ? 1
        : 0,
  );
}

function noFollowOpenFlag(): number {
  return typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
}

function buildInputsChangedError(): ValidationCliError {
  return new ValidationCliError(
    'Contract build inputs changed during freshness verification. Retry the deployment check.',
  );
}

function hashBuildInputFile(
  file: BuildInputFile,
  budget: { remainingBytes: number },
): string {
  if (file.stat.size > MAX_BUILD_INPUT_FILE_BYTES) {
    throw new ValidationCliError(
      `A contract build input exceeds the safe freshness inspection limit of ${MAX_BUILD_INPUT_FILE_BYTES} bytes. Remove generated or unrelated large files from the contract build inputs and retry.`,
    );
  }
  if (budget.remainingBytes < file.stat.size) {
    throw new ValidationCliError(
      `Contract build inputs exceed the safe aggregate freshness inspection limit of ${MAX_BUILD_INPUT_TOTAL_BYTES} bytes. Remove generated or unrelated files from the contract build inputs and retry.`,
    );
  }

  let fd: number | undefined;
  try {
    fd = openSync(file.path, constants.O_RDONLY | noFollowOpenFlag());
    const openedStat = fstatSync(fd);
    if (
      !openedStat.isFile() ||
      openedStat.isSymbolicLink() ||
      !sameFileIdentity(file.stat, openedStat) ||
      !sameFileMetadata(file.stat, openedStat)
    ) {
      throw buildInputsChangedError();
    }

    const bytes = Buffer.alloc(file.stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const bytesRead = readSync(
        fd,
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (bytesRead <= 0) {
        throw buildInputsChangedError();
      }
      offset += bytesRead;
    }

    const afterReadStat = fstatSync(fd);
    if (!sameOpenedFile(openedStat, afterReadStat)) {
      throw buildInputsChangedError();
    }

    budget.remainingBytes -= file.stat.size;
    return createHash('sha256').update(bytes).digest('hex');
  } catch (error) {
    if (error instanceof ValidationCliError) {
      throw error;
    }
    throw new ValidationCliError(
      'Contract build inputs could not be inspected safely. Check file permissions and retry.',
      { cause: error },
    );
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignore descriptor close errors.
      }
    }
  }
}

function computeBuildInputFingerprint(
  files: readonly BuildInputFile[],
): BuildInputFingerprint {
  const hash = createHash('sha256');
  hash.update(`${BUILD_INPUT_FINGERPRINT_PREFIX}\0`);
  const budget = { remainingBytes: MAX_BUILD_INPUT_TOTAL_BYTES };
  let newestMtimeMs = Number.NEGATIVE_INFINITY;

  for (const file of files) {
    const fileDigest = hashBuildInputFile(file, budget);
    hash.update(file.relativePath);
    hash.update('\0');
    hash.update(String(file.stat.size));
    hash.update('\0');
    hash.update(fileDigest);
    hash.update('\0');
    if (file.stat.mtimeMs > newestMtimeMs) {
      newestMtimeMs = file.stat.mtimeMs;
    }
  }

  return { digest: hash.digest('hex'), newestMtimeMs };
}

function invalidFreshnessMetadataError(): ValidationCliError {
  return new ValidationCliError(
    'The generated Wasm freshness metadata is invalid. Run `stellar contract build` before deploying.',
  );
}

function isFreshnessRecord(value: unknown): value is ArtifactFreshnessRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.version === 1 &&
    typeof record.artifactSha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(record.artifactSha256) &&
    typeof record.inputsSha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(record.inputsSha256) &&
    typeof record.artifactMtimeMs === 'number' &&
    Number.isFinite(record.artifactMtimeMs)
  );
}

function readFreshnessRecord(
  projectRoot: string,
): ArtifactFreshnessRecord | undefined {
  const sidecarPath = resolve(projectRoot, ARTIFACT_FRESHNESS_SIDECAR_PATH);
  let sidecarStat: Stats | undefined;
  try {
    sidecarStat = lstatSync(sidecarPath);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return undefined;
    }
    throw invalidFreshnessMetadataError();
  }

  if (
    sidecarStat.isSymbolicLink() ||
    !sidecarStat.isFile() ||
    sidecarStat.size <= 0 ||
    sidecarStat.size > MAX_ARTIFACT_FRESHNESS_SIDECAR_BYTES
  ) {
    throw invalidFreshnessMetadataError();
  }

  let fd: number | undefined;
  try {
    fd = openSync(sidecarPath, constants.O_RDONLY | noFollowOpenFlag());
    const openedStat = fstatSync(fd);
    if (
      !openedStat.isFile() ||
      openedStat.isSymbolicLink() ||
      !sameFileIdentity(sidecarStat, openedStat) ||
      !sameFileMetadata(sidecarStat, openedStat)
    ) {
      throw invalidFreshnessMetadataError();
    }

    const bytes = Buffer.alloc(openedStat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const bytesRead = readSync(
        fd,
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (bytesRead <= 0) {
        throw invalidFreshnessMetadataError();
      }
      offset += bytesRead;
    }

    const afterReadStat = fstatSync(fd);
    if (!sameOpenedFile(openedStat, afterReadStat)) {
      throw invalidFreshnessMetadataError();
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString('utf8'));
    } catch {
      throw invalidFreshnessMetadataError();
    }
    if (!isFreshnessRecord(parsed)) {
      throw invalidFreshnessMetadataError();
    }
    return parsed;
  } catch (error) {
    if (error instanceof ValidationCliError) {
      throw error;
    }
    throw invalidFreshnessMetadataError();
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignore descriptor close errors.
      }
    }
  }
}

function writeFreshnessRecord(
  projectRoot: string,
  record: ArtifactFreshnessRecord,
): void {
  const sidecarPath = resolve(projectRoot, ARTIFACT_FRESHNESS_SIDECAR_PATH);
  let existingStat: Stats | undefined;
  try {
    existingStat = lstatSync(sidecarPath);
  } catch (error) {
    if (!(
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    )) {
      throw new ValidationCliError(
        'The generated Wasm freshness metadata could not be recorded safely. Check target directory permissions and retry.',
      );
    }
  }
  if (
    existingStat !== undefined &&
    (existingStat.isSymbolicLink() || !existingStat.isFile())
  ) {
    throw invalidFreshnessMetadataError();
  }

  const payload = Buffer.from(`${JSON.stringify(record)}\n`, 'utf8');
  let fd: number | undefined;
  try {
    fd = openSync(
      sidecarPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_TRUNC |
        noFollowOpenFlag(),
      0o600,
    );
    const openedStat = fstatSync(fd);
    if (!openedStat.isFile() || openedStat.isSymbolicLink()) {
      throw invalidFreshnessMetadataError();
    }
    let offset = 0;
    while (offset < payload.length) {
      const bytesWritten = writeSync(
        fd,
        payload,
        offset,
        payload.length - offset,
        offset,
      );
      if (bytesWritten <= 0) {
        throw new ValidationCliError(
          'The generated Wasm freshness metadata could not be recorded safely. Check target directory permissions and retry.',
        );
      }
      offset += bytesWritten;
    }
  } catch (error) {
    if (error instanceof ValidationCliError) {
      throw error;
    }
    throw new ValidationCliError(
      'The generated Wasm freshness metadata could not be recorded safely. Check target directory permissions and retry.',
      { cause: error },
    );
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignore descriptor close errors.
      }
    }
  }
}

function validateSorobanCompatibility(artifactBytes: Buffer): void {
  let module: WebAssembly.Module;
  try {
    const wasmBytes = new Uint8Array(artifactBytes.length);
    wasmBytes.set(artifactBytes);
    module = new WebAssembly.Module(wasmBytes.buffer);
  } catch {
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a valid WebAssembly binary. Run \`stellar contract build\` before deploying.`,
    );
  }

  const contractSpecSections = WebAssembly.Module.customSections(
    module,
    SOROBAN_CONTRACT_SPEC_SECTION,
  );
  const contractEnvMetaSections = WebAssembly.Module.customSections(
    module,
    SOROBAN_CONTRACT_ENV_META_SECTION,
  );
  if (
    contractSpecSections.length === 0 &&
    contractEnvMetaSections.length === 0
  ) {
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a compatible Soroban contract for the wasm32v1-none target. Run \`stellar contract build\` from the generated smart-contract workspace before deploying.`,
    );
  }
}

/**
 * Canonical WebAssembly v1 header (`\0asm` followed by 32-bit LE version 1:
 * `0x01, 0x00, 0x00, 0x00`).
 */
export const WASM_MAGIC_HEADER = Buffer.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
]);

export interface TestnetDeploymentInput {
  readonly cwd: string;
  readonly network: string;
  readonly source: string;
}

export interface DeploymentPreflightCheck {
  readonly label: string;
  readonly passed: boolean;
  readonly remediation?: string;
}

export interface DeploymentPreflightResult {
  readonly passed: boolean;
  readonly checks: readonly DeploymentPreflightCheck[];
}

/**
 * Local-only preflight validation. Performs no subprocess spawns and no
 * network requests. Never echoes the identity alias, config values, or paths.
 */
export function runDeploymentPreflight(
  input: TestnetDeploymentInput,
): DeploymentPreflightResult {
  const projectRoot = resolve(input.cwd);
  const checks: DeploymentPreflightCheck[] = [];

  const networkOk = input.network === 'testnet';
  checks.push({
    label: 'Network is testnet',
    passed: networkOk,
    ...(networkOk
      ? {}
      : {
          remediation:
            'StellarForge deploy supports only the explicit `--network testnet` target in the MVP.',
        }),
  });

  let identityOk = true;
  let identityRemediation =
    'Pass `--source <identity>` with a valid named Stellar CLI identity alias.';
  try {
    validateIdentityAlias(input.source);
  } catch (error) {
    identityOk = false;
    identityRemediation =
      error instanceof Error
        ? error.message
        : 'Pass `--source <identity>` with a valid named Stellar CLI identity alias.';
  }
  checks.push({
    label: 'Identity alias is valid',
    passed: identityOk,
    ...(identityOk
      ? {}
      : {
          remediation:
            identityRemediation ??
            'Pass `--source <identity>` with a valid named Stellar CLI identity alias.',
        }),
  });

  const cargoOk = existsSync(resolve(projectRoot, 'Cargo.toml'));
  checks.push({
    label: 'Cargo.toml workspace present',
    passed: cargoOk,
    ...(cargoOk
      ? {}
      : {
          remediation:
            'No Cargo.toml workspace was found. Run deploy from a generated Stellar smart-contract project root containing Cargo.toml.',
        }),
  });

  let artifactOk = false;
  let artifactRemediation: string | undefined;
  if (cargoOk) {
    try {
      validateGeneratedWasmArtifact(projectRoot);
      artifactOk = true;
    } catch (error) {
      artifactOk = false;
      artifactRemediation =
        error instanceof Error
          ? error.message
          : 'Run `stellar contract build` before deploying.';
    }
  }
  checks.push({
    label: 'Generated Wasm artifact is ready',
    passed: artifactOk,
    ...(artifactOk
      ? {}
      : {
          remediation:
            artifactRemediation ??
            'Run `stellar contract build` before deploying.',
        }),
  });

  return {
    passed: checks.every((check) => check.passed),
    checks,
  };
}

function isCanonicalArtifactLocation(
  realProjectRoot: string,
  realArtifactPath: string,
): boolean {
  const relativePath = relative(realProjectRoot, realArtifactPath);
  return (
    relativePath !== '' &&
    !relativePath.startsWith('..') &&
    !isAbsolute(relativePath) &&
    relativePath.split(/[\\/]/).join('/') === GENERATED_WASM_ARTIFACT_PATH
  );
}

function sameFileIdentity(left: Stats, right: Stats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function sameFileMetadata(left: Stats, right: Stats): boolean {
  return (
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

function sameOpenedFile(left: Stats, right: Stats): boolean {
  return (
    right.isFile() &&
    !right.isSymbolicLink() &&
    sameFileIdentity(left, right) &&
    sameFileMetadata(left, right)
  );
}

function changedArtifactError(): ValidationCliError {
  return new ValidationCliError(
    'The generated Wasm artifact changed during validation. Run `stellar contract build` before deploying.',
  );
}

function assertOpenedArtifactStable(
  projectRoot: string,
  artifactPath: string,
  realProjectRoot: string,
  realArtifactPath: string,
  openedStat: Stats,
): void {
  try {
    const currentProjectRoot = realpathSync(projectRoot);
    const currentArtifactPath = realpathSync(artifactPath);
    if (
      currentProjectRoot !== realProjectRoot ||
      currentArtifactPath !== realArtifactPath ||
      !isCanonicalArtifactLocation(currentProjectRoot, currentArtifactPath)
    ) {
      throw changedArtifactError();
    }

    const currentPathStat = lstatSync(artifactPath);
    if (!sameOpenedFile(openedStat, currentPathStat)) {
      throw changedArtifactError();
    }
  } catch (error) {
    if (error instanceof ValidationCliError) {
      throw error;
    }
    throw changedArtifactError();
  }
}

export function validateGeneratedWasmArtifact(projectRoot: string): void {
  const artifactPath = resolve(projectRoot, GENERATED_WASM_ARTIFACT_PATH);
  let artifactStat: Stats | undefined;
  try {
    artifactStat = lstatSync(artifactPath);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      artifactStat = undefined;
    } else {
      throw new ValidationCliError(
        'The generated Wasm artifact could not be inspected safely. Check file permissions and retry.',
        { cause: error },
      );
    }
  }

  if (artifactStat === undefined) {
    throw new ValidationCliError(
      `The generated Wasm artifact is missing at ${GENERATED_WASM_ARTIFACT_PATH}. Run \`stellar contract build\` before deploying.`,
    );
  }
  if (artifactStat.isSymbolicLink()) {
    throw new ValidationCliError(
      'The generated Wasm artifact must be a regular build output, not a symbolic link.',
    );
  }
  if (
    artifactStat.isDirectory() ||
    !artifactStat.isFile() ||
    artifactStat.size === 0
  ) {
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a non-empty regular file. Run \`stellar contract build\` before deploying.`,
    );
  }
  if (artifactStat.size > MAX_WASM_ARTIFACT_SIZE_BYTES) {
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} (${artifactStat.size} bytes) exceeds the maximum allowed Soroban contract size of ${MAX_WASM_ARTIFACT_SIZE_BYTES} bytes (128 KiB). Rebuild or optimize the contract before deploying.`,
    );
  }
  if (artifactStat.size < WASM_HEADER_SIZE_BYTES) {
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a valid WebAssembly binary. Run \`stellar contract build\` before deploying.`,
    );
  }

  let realProjectRoot: string;
  let realArtifactPath: string;
  try {
    realProjectRoot = realpathSync(projectRoot);
    realArtifactPath = realpathSync(artifactPath);
  } catch {
    throw new ValidationCliError(
      'The generated Wasm artifact could not be verified. Run `stellar contract build` before deploying.',
    );
  }

  if (!isCanonicalArtifactLocation(realProjectRoot, realArtifactPath)) {
    throw new ValidationCliError(
      'The generated Wasm artifact is outside the expected project workspace.',
    );
  }

  try {
    accessSync(artifactPath, constants.R_OK);
  } catch {
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not readable. Rebuild it with \`stellar contract build\`.`,
    );
  }

  let artifactBytes: Buffer;
  let fd: number | undefined;
  try {
    fd = openSync(artifactPath, constants.O_RDONLY | noFollowOpenFlag());
    const openedStat = fstatSync(fd);
    if (
      !openedStat.isFile() ||
      openedStat.isSymbolicLink() ||
      openedStat.size === 0
    ) {
      throw new ValidationCliError(
        `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a non-empty regular file. Run \`stellar contract build\` before deploying.`,
      );
    }
    if (openedStat.size > MAX_WASM_ARTIFACT_SIZE_BYTES) {
      throw new ValidationCliError(
        `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} (${openedStat.size} bytes) exceeds the maximum allowed Soroban contract size of ${MAX_WASM_ARTIFACT_SIZE_BYTES} bytes (128 KiB). Rebuild or optimize the contract before deploying.`,
      );
    }
    if (
      !sameFileIdentity(artifactStat, openedStat) ||
      !sameFileMetadata(artifactStat, openedStat)
    ) {
      throw changedArtifactError();
    }

    assertOpenedArtifactStable(
      projectRoot,
      artifactPath,
      realProjectRoot,
      realArtifactPath,
      openedStat,
    );

    const bytes = Buffer.alloc(openedStat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const bytesRead = readSync(
        fd,
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (bytesRead <= 0) {
        throw new ValidationCliError(
          `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a valid WebAssembly binary. Run \`stellar contract build\` before deploying.`,
        );
      }
      offset += bytesRead;
    }
    if (!bytes.subarray(0, WASM_HEADER_SIZE_BYTES).equals(WASM_MAGIC_HEADER)) {
      throw new ValidationCliError(
        `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a valid WebAssembly binary. Run \`stellar contract build\` before deploying.`,
      );
    }

    validateSorobanCompatibility(bytes);

    const afterReadStat = fstatSync(fd);
    if (!sameOpenedFile(openedStat, afterReadStat)) {
      throw changedArtifactError();
    }
    assertOpenedArtifactStable(
      projectRoot,
      artifactPath,
      realProjectRoot,
      realArtifactPath,
      openedStat,
    );
    artifactBytes = bytes;
  } catch (error) {
    if (error instanceof ValidationCliError) {
      throw error;
    }
    throw new ValidationCliError(
      `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not readable. Rebuild it with \`stellar contract build\`.`,
      { cause: error },
    );
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignore descriptor close errors.
      }
    }
  }

  const buildInputs = collectBuildInputFiles(projectRoot);
  const inputFingerprint = computeBuildInputFingerprint(buildInputs);
  if (inputFingerprint.newestMtimeMs > artifactStat.mtimeMs) {
    throw new ValidationCliError(
      'The generated Wasm artifact is stale. Run `stellar contract build` after the latest contract source changes.',
    );
  }

  const currentRecord: ArtifactFreshnessRecord = {
    version: 1,
    artifactSha256: createHash('sha256').update(artifactBytes).digest('hex'),
    inputsSha256: inputFingerprint.digest,
    artifactMtimeMs: artifactStat.mtimeMs,
  };
  const existingRecord = readFreshnessRecord(projectRoot);
  if (existingRecord !== undefined) {
    const sameArtifact =
      existingRecord.artifactSha256 === currentRecord.artifactSha256 &&
      existingRecord.artifactMtimeMs === currentRecord.artifactMtimeMs;
    if (
      sameArtifact &&
      existingRecord.inputsSha256 !== currentRecord.inputsSha256
    ) {
      throw new ValidationCliError(
        'The generated Wasm artifact is stale. Run `stellar contract build` after the latest contract source changes.',
      );
    }
    if (
      !sameArtifact ||
      existingRecord.inputsSha256 !== currentRecord.inputsSha256
    ) {
      writeFreshnessRecord(projectRoot, currentRecord);
    }
  } else {
    writeFreshnessRecord(projectRoot, currentRecord);
  }
}

export function resolveTestnetDeploymentPlan(
  input: TestnetDeploymentInput,
): readonly DevProcessSpec[] {
  if (input.network !== 'testnet') {
    throw new ValidationCliError(
      'StellarForge deploy supports only the explicit `--network testnet` target in the MVP.',
    );
  }

  validateIdentityAlias(input.source);

  const projectRoot = resolve(input.cwd);
  if (!existsSync(resolve(projectRoot, 'Cargo.toml'))) {
    throw new ValidationCliError(
      'No Cargo.toml workspace was found. MVP deployment currently supports generated Stellar smart-contract projects only.',
    );
  }

  validateGeneratedWasmArtifact(projectRoot);

  return [
    {
      label: 'stellar:deploy',
      command: process.platform === 'win32' ? 'stellar.exe' : 'stellar',
      args: [
        'contract',
        'deploy',
        '--wasm',
        GENERATED_WASM_ARTIFACT_PATH,
        '--source-account',
        input.source,
        '--network',
        'testnet',
      ],
      cwd: projectRoot,
    },
  ];
}

/**
 * Canonical Stellar Contract ID StrKey grammar.
 *
 * A valid Stellar Contract ID is exactly 56 characters:
 * - leading uppercase 'C'
 * - followed by exactly 55 characters from the RFC 4648 Base32 alphabet: [A-Z2-7]
 */
export const STELLAR_CONTRACT_ID_REGEX = /^C[A-Z2-7]{55}$/;

/**
 * Single-token pattern matching candidate contract identifiers
 * used to identify malformed, truncated, or misplaced key material on stdout.
 */
const STRKEY_OR_CANDIDATE_TOKEN = /^[A-Za-z0-9_=-]+$/;

export interface DeployedContractData {
  readonly contractId: string;
}

export type DeploymentContractData = DeployedContractData;

export interface DeploymentOutput {
  readonly stdout: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
  readonly truncated?: boolean;
}

/**
 * Type guard for a valid canonical Stellar Contract ID string.
 */
export function isValidContractId(candidate: unknown): candidate is string {
  return (
    typeof candidate === 'string' && STELLAR_CONTRACT_ID_REGEX.test(candidate)
  );
}

/**
 * Validates that candidate is a valid canonical Stellar Contract ID.
 * Throws SubprocessCliError if invalid.
 */
export function validateContractId(candidate: unknown): string {
  if (!isValidContractId(candidate)) {
    throw new SubprocessCliError(
      'Deployment output did not contain a valid Stellar contract ID.',
    );
  }
  return candidate;
}

/**
 * Hardens parsing of deployment output so a contract ID is accepted only
 * from the expected Stellar CLI output form and malformed or ambiguous text
 * cannot be mistaken for success.
 */
export function parseDeploymentOutput(
  output: string | DeploymentOutput,
): DeployedContractData {
  const stdout = typeof output === 'string' ? output : output.stdout;
  const exitCode = typeof output === 'string' ? 0 : output.exitCode;

  // Non-zero subprocess exit can never be treated as deployment success.
  if (exitCode !== undefined && exitCode !== null && exitCode !== 0) {
    throw new SubprocessCliError(
      `Development process 'stellar:deploy' exited unexpectedly with code ${exitCode}.`,
    );
  }

  if (exitCode === null) {
    throw new SubprocessCliError(
      "Development process 'stellar:deploy' terminated unexpectedly.",
    );
  }

  if (typeof output !== 'string' && output.truncated === true) {
    throw new SubprocessCliError(
      'Deployment failed: Stellar CLI output exceeded the bounded capture limit.',
    );
  }

  const lines = stdout.split(/\r?\n|\r/);
  const validIds: string[] = [];
  const malformedOrConflictingCandidates: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      continue;
    }

    // Official supported output format: the standalone contract ID on its own line
    if (STELLAR_CONTRACT_ID_REGEX.test(trimmed)) {
      validIds.push(trimmed);
      continue;
    }

    // Identify candidate single-token values that are malformed, truncated, or misplaced StrKeys
    if (STRKEY_OR_CANDIDATE_TOKEN.test(trimmed)) {
      if (/^[CGSM]/i.test(trimmed) || trimmed.length === 56) {
        malformedOrConflictingCandidates.push(redactSecretLikeText(trimmed));
      }
    }
  }

  if (malformedOrConflictingCandidates.length > 0) {
    throw new SubprocessCliError(
      'Deployment failed: Stellar CLI output contained a malformed, truncated, or invalid contract ID.',
    );
  }

  if (validIds.length === 0) {
    throw new SubprocessCliError(
      'Deployment failed: Stellar CLI output did not contain a valid contract ID in the expected format.',
    );
  }

  if (validIds.length > 1) {
    throw new SubprocessCliError(
      'Deployment failed: Stellar CLI output contained multiple or conflicting contract IDs.',
    );
  }

  const contractId = validIds[0]!;
  return { contractId };
}

/**
 * Validates deployment output and returns structured contract data.
 */
export function validateDeploymentOutput(
  output: string | DeploymentOutput,
): DeployedContractData {
  return parseDeploymentOutput(output);
}
