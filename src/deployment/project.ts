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

function collectContractSourceStats(projectRoot: string): readonly Stats[] {
  const stats: Stats[] = [];
  const manifestStat = inspectSourceStat(resolve(projectRoot, 'Cargo.toml'));
  if (
    manifestStat !== undefined &&
    !manifestStat.isSymbolicLink() &&
    manifestStat.isFile()
  ) {
    stats.push(manifestStat);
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
      stats.push(entryStat);
    }
  };

  visit(resolve(projectRoot, 'contracts'), 0);
  return stats;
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

  const headerBuffer = Buffer.alloc(WASM_HEADER_SIZE_BYTES);
  let fd: number | undefined;
  try {
    const noFollowFlag =
      typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
    fd = openSync(artifactPath, constants.O_RDONLY | noFollowFlag);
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

    const bytesRead = readSync(fd, headerBuffer, 0, WASM_HEADER_SIZE_BYTES, 0);
    if (
      bytesRead < WASM_HEADER_SIZE_BYTES ||
      !headerBuffer.equals(WASM_MAGIC_HEADER)
    ) {
      throw new ValidationCliError(
        `The generated Wasm artifact at ${GENERATED_WASM_ARTIFACT_PATH} is not a valid WebAssembly binary. Run \`stellar contract build\` before deploying.`,
      );
    }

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

  for (const sourceStat of collectContractSourceStats(projectRoot)) {
    if (sourceStat.mtimeMs > artifactStat.mtimeMs) {
      throw new ValidationCliError(
        'The generated Wasm artifact is stale. Run `stellar contract build` after the latest contract source changes.',
      );
    }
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
