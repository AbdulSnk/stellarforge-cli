
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { lstatSync, type Stats } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { TextDecoder } from 'node:util';

import { ValidationCliError } from '../errors/errors.js';
import {
  MAX_PROJECT_MANIFEST_BYTES,
  readManifestSnapshot,
} from '../manifest-snapshot.js';
import { GENERATED_MARKER_FILENAME } from '../generator/template-generation.js';
import { createNpmInvocation } from '../process/npm.js';
import { assertNoDuplicatePackageJsonKeys } from './package-json-duplicate-keys.js';

export const MAX_PROJECT_ROOT_SEARCH_DEPTH = 8;

/**
 * Maximum size of a project `package.json` manifest, in bytes.
 *
 * Dev and test project discovery only need a small amount of metadata (the
 * package name and `scripts` entries). A manifest that exceeds this bound is
 * far more likely to be malformed or hostile than legitimate, so it is
 * rejected before the full file is read or parsed. The limit is shared by both
 * resolvers so a manifest cannot slip through one command but not the other.
 */
export const MAX_PACKAGE_JSON_BYTES = MAX_PROJECT_MANIFEST_BYTES;

function packageJsonTooLargeMessage(): string {
  return (
    `package.json exceeds the maximum supported size of ` +
    `${MAX_PACKAGE_JSON_BYTES} bytes. Reduce the manifest size before running ` +
    `StellarForge commands, for example by moving large generated content ` +
    `out of package.json.`
  );
}

const PROJECT_MANIFEST_FILENAMES = ['package.json', 'Cargo.toml'] as const;
const PROJECT_BOUNDARY_FILENAMES = ['.git', GENERATED_MARKER_FILENAME] as const;

/**
 * Reports whether a directory entry exists at `path`, without following
 * symbolic links. Unlike `existsSync`, a dangling symlink counts as present:
 * it must reach the manifest policy and be rejected, not silently treated as
 * a missing project manifest.
 */
function hasDirectoryEntry(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function containsAny(directory: string, filenames: readonly string[]): boolean {
  return filenames.some((filename) =>
    hasDirectoryEntry(join(directory, filename)),
  );
}

export function discoverProjectRoots(cwd: string): readonly string[] {
  const start = resolve(cwd);
  const roots: string[] = [];
  let current = start;

  for (let depth = 0; depth <= MAX_PROJECT_ROOT_SEARCH_DEPTH; depth += 1) {
    if (
      containsAny(current, PROJECT_MANIFEST_FILENAMES) ||
      hasDirectoryEntry(join(current, GENERATED_MARKER_FILENAME))
    ) {
      roots.push(current);
    }

    if (containsAny(current, PROJECT_BOUNDARY_FILENAMES)) {
      break;
    }

    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  return roots;
}

export function selectProjectRoot(cwd: string, commandName: string): string {
  const start = resolve(cwd);
  const roots = discoverProjectRoots(start);

  if (roots.length === 0) {
    throw new ValidationCliError(
      `No supported StellarForge project root was found for \`stellarforge ${commandName}\`. ` +
        `Run the command from the generated project root or a nested directory inside it. ` +
        `Expected a package.json, Cargo.toml, or ${GENERATED_MARKER_FILENAME} marker.`,
    );
  }

  if (roots.length > 1) {
    const descriptions = roots.map((root) => {
      const fromStart = relative(start, root);
      return fromStart.length === 0 ? '.' : fromStart;
    });

    throw new ValidationCliError(
      `Multiple supported StellarForge project roots were found for \`stellarforge ${commandName}\`: ` +
        `${descriptions.join(', ')}. Run the command from a single generated project root; ` +
        `nested workspaces are not supported.`,
    );
  }

  return roots[0] as string;
}

export interface DevProcessSpec {
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

/**
 * Filesystem error class for project discovery.
 * Distinguishes between inspection failures that should stop discovery
 * and genuinely missing entries that should be ignored.
 */
class FilesystemInspectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FilesystemInspectionError';
  }
}

/**
 * Checks if a directory entry exists or may exist but cannot be safely inspected.
 * Returns true if the entry exists and can be accessed.
 * Returns false only for ENOENT (truly missing) and ENOTDIR (not a directory).
 * Throws FilesystemInspectionError for permission or I/O errors that require attention.
 */
function hasDirectoryEntry(path: string): boolean {
  try {
    const stats = lstatSync(path);
    // If it's a dangling symlink, lstatSync succeeds but isFile/isDirectory fail
    // For project boundaries, we need the actual entry to exist and be accessible
    return stats.isDirectory() || stats.isSymbolicLink();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;

    // Treat only these as "entry is absent"
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return false;
    }

    // All other errors (EACCES, EPERM, EIO, etc.) indicate we cannot safely
    // determine if the entry exists, so we stop discovery
    throw new FilesystemInspectionError(
      'Unable to inspect project boundary. Project discovery requires filesystem access.',
    );
  }
}

export function resolveProjectRoot(cwd: string): string {
  return resolve(cwd);
}

export function resolveProjectPath(
  projectRoot: string,
  ...segments: readonly string[]
): string {
  return resolve(projectRoot, ...segments);
}

/**
 * Discovers the nearest project root by searching upward from cwd.
 * Stops at a .git directory or .stellarforge.json file boundary.
 * Bounds the search to 8 parent directories to prevent excessive traversal.
 *
 * Returns the first directory containing a package.json that is not blocked
 * by a boundary marker. If a boundary is encountered, that directory is used as
 * the root if it has a package.json, otherwise an error will occur when trying
 * to read it.
 *
 * Throws FilesystemInspectionError if a boundary marker exists but cannot
 * be safely inspected, as this prevents confident root selection.
 */
function discoverProjectRoot(startCwd: string): string {
  const maxParents = 8;
  let current = resolve(startCwd);
  let parentCount = 0;

  while (parentCount < maxParents) {
    const packageJsonPath = resolve(current, 'package.json');
    const gitPath = resolve(current, '.git');
    const stellarforgePath = resolve(current, '.stellarforge.json');

    // Check boundary markers first. If found, this directory is the project root scope.
    // These checks may throw FilesystemInspectionError if we can't safely inspect.
    const hasGit = hasDirectoryEntry(gitPath);
    const hasStellarforge = hasDirectoryEntry(stellarforgePath);

    // If we found a boundary, this is the project scope; use it as root
    if (hasGit || hasStellarforge) {
      return current;
    }

    // No boundary found. Check if this directory has package.json
    if (existsSync(packageJsonPath)) {
      return current;
    }

    // Move to parent directory
    const parent = dirname(current);
    if (parent === current) {
      // Reached filesystem root
      break;
    }

    current = parent;
    parentCount++;
  }

  // No suitable root found within bounds; return startCwd as fallback
  return resolve(startCwd);
}

interface ProjectPackage {
  readonly name?: unknown;
  readonly scripts?: unknown;
}

export const MAX_PACKAGE_PROCESS_LABEL_LENGTH = 64;

export function packageProcessLabel(name: unknown, suffix = ''): string {
  const fallback = `app${suffix}`;
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    name.length + suffix.length > MAX_PACKAGE_PROCESS_LABEL_LENGTH ||
    !/^[A-Za-z0-9@._/-]+$/.test(name)
  ) {
    return fallback;
  }

  return `${name}${suffix}`;
}

function isAbsentEntryError(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

/**
 * Shared regular-file policy for project manifests. Messages intentionally
 * name only `package.json`: they never include paths, symlink targets, or file
 * contents, which may be attacker-controlled.
 */
function assertRegularPackageJson(metadata: Stats): void {
  if (metadata.isSymbolicLink()) {
    throw new ValidationCliError(
      'package.json must be a regular project file, not a symbolic link.',
    );
  }

  if (!metadata.isFile()) {
    throw new ValidationCliError(
      'package.json must be a regular project file.',
    );
  }
}

/**
 * Inspects the manifest entry without following links. Returns false only when
 * no entry exists; every other non-regular entry is rejected before its
 * contents can be read.
 */
function inspectPackageJsonMetadata(
  packagePath: string,
): Stats | undefined {
  let metadata: Stats;
  try {
    metadata = lstatSync(packagePath);
  } catch (error) {
    if (isAbsentEntryError(error)) {
      return undefined;
    }

    throw new ValidationCliError('package.json could not be inspected.', {
      cause: error,
    });
  }

  assertRegularPackageJson(metadata);
  return metadata;
}

/**
 * Dev, test, and validate discovery share this check so an absent manifest
 * stays distinguishable from a present-but-invalid one (a symlink, directory,
 * or other non-regular entry) without reading it.
 */
export function isPackageJsonMissing(packagePath: string): boolean {
  return inspectPackageJsonMetadata(packagePath) === undefined;
}

/**
 * Reads and parses a `package.json` manifest without ever buffering more than
 * {@link MAX_PACKAGE_JSON_BYTES} bytes of its content.
 *
 * The entry is checked with `lstatSync` before opening and the opened
 * descriptor is checked with `fstatSync` before any bytes are read, so a
 * symlink, directory, or other non-regular file is rejected even if the entry
 * is replaced between the two checks.
 *
 * The bounded read is deliberate: `readFileSync` would allocate the entire
 * file first, letting an oversized manifest exhaust memory before validation
 * runs. At most one byte beyond the limit is read so an oversized file can be
 * rejected without loading its contents.
 */
export function readPackageJsonManifest(packagePath: string): unknown {
  const snapshot = readManifestSnapshot(packagePath);
  if (snapshot.status === 'missing' || snapshot.status === 'unknown') {
    throw new ValidationCliError('package.json could not be read.');
  }

  if (snapshot.status === 'not-regular') {
    throw new ValidationCliError(
      'package.json must be a regular project file, not a symbolic link or other non-regular entry.',
    );
  }

  if (snapshot.status === 'unreadable') {
    throw new ValidationCliError('package.json could not be read.');
  }

  if (snapshot.status === 'too-large') {
    throw new ValidationCliError(packageJsonTooLargeMessage());
  }

  if (snapshot.status === 'invalid-utf8') {
    throw new ValidationCliError('package.json is not valid UTF-8.');
  }

  try {
    return JSON.parse(snapshot.content) as unknown;
  } catch (error) {
    throw new ValidationCliError('package.json is not valid JSON.', {
      cause: error,
    });
  }
}

function readProjectPackage(projectRoot: string): ProjectPackage {
  const packagePath = resolveProjectPath(projectRoot, 'package.json');

  if (isPackageJsonMissing(packagePath)) {
    throw new ValidationCliError(
      'No package.json was found. The dev command currently supports generated Node.js StellarForge projects.',
    );
  }

  return readPackageJsonManifest(packagePath) as ProjectPackage;
}

export const SUPPORTED_DEVELOPMENT_SCRIPTS = ['dev', 'start', 'start:backend'] as const;

export function findSupportedDevelopmentScript(
  scripts: Record<string, unknown>,
): string | undefined {
  for (const candidate of SUPPORTED_DEVELOPMENT_SCRIPTS) {
    const value = scripts[candidate];
    // Blank and whitespace-only entries must not be selectable: npm treats
    // them as a successful no-op, so `stellarforge dev` would report a
    // workflow that starts no development process. Skip them.
    if (typeof value === 'string' && value.trim().length > 0) {
      return candidate;
    }
  }
  return undefined;
}

function selectDevelopmentScript(scripts: Record<string, unknown>): string {
  const selected = findSupportedDevelopmentScript(scripts);
  if (selected !== undefined) {
    return selected;
  }

  throw new ValidationCliError(
    'No supported development script with a non-blank value was found. ' +
      'Expected one of: dev, start, start:backend. ' +
      'Add one to package.json "scripts" with a real command, e.g. "dev": "node src/index.ts".',
  );
}

export function resolveDevProcessPlan(cwd: string): readonly DevProcessSpec[] {

  let projectRoot: string;
  try {
    projectRoot = discoverProjectRoot(cwd);
  } catch (error) {
    if (error instanceof FilesystemInspectionError) {
      throw new ValidationCliError(error.message);
    }
    throw error;
  }


  const projectRoot = selectProjectRoot(cwd, 'dev');

  const projectPackage = readProjectPackage(projectRoot);

  if (
    projectPackage.scripts === null ||
    typeof projectPackage.scripts !== 'object' ||
    Array.isArray(projectPackage.scripts)
  ) {
    throw new ValidationCliError('package.json must define a scripts object.');
  }

  const script = selectDevelopmentScript(
    projectPackage.scripts as Record<string, unknown>,
  );
  const label = packageProcessLabel(projectPackage.name);

  const npm = createNpmInvocation(['run', script]);

  return [
    {
      label,
      command: npm.command,
      args: npm.args,
      cwd: projectRoot,
    },
  ];
}
