import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ValidationCliError } from '../errors/errors.js';
import { createNpmInvocation } from '../process/npm.js';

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

function readProjectPackage(projectRoot: string): ProjectPackage {
  const packagePath = resolveProjectPath(projectRoot, 'package.json');

  if (!existsSync(packagePath)) {
    throw new ValidationCliError(
      'No package.json was found. The dev command currently supports generated Node.js StellarForge projects.',
    );
  }

  try {
    return JSON.parse(readFileSync(packagePath, 'utf8')) as ProjectPackage;
  } catch (error) {
    throw new ValidationCliError('package.json is not valid JSON.', {
      cause: error,
    });
  }
}

function selectDevelopmentScript(scripts: Record<string, unknown>): string {
  for (const candidate of ['dev', 'start', 'start:backend']) {
    const value = scripts[candidate];
    // Blank and whitespace-only entries must not be selectable: npm treats
    // them as a successful no-op, so `stellarforge dev` would report a
    // workflow that starts no development process. Skip them.
    if (typeof value === 'string' && value.trim().length > 0) {
      return candidate;
    }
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
  const label =
    typeof projectPackage.name === 'string' && projectPackage.name.length > 0
      ? projectPackage.name
      : 'app';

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
