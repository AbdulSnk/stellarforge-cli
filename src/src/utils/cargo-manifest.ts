import { lstatSync } from 'node:fs';
import { join } from 'node:path';

export type CargoManifestInspection =
  | { status: 'regular-file' }
  | { status: 'missing' }
  | {
      status: 'invalid';
      reason: 'symlink' | 'directory' | 'non-regular';
    };

export function inspectCargoManifest(
  projectRoot: string,
): CargoManifestInspection {
  const manifestPath = join(projectRoot, 'Cargo.toml');

  let stats;

  try {
    stats = lstatSync(manifestPath);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      return { status: 'missing' };
    }

    throw new Error('Unable to inspect Cargo.toml.');
  }

  if (stats.isSymbolicLink()) {
    return { status: 'invalid', reason: 'symlink' };
  }

  if (stats.isDirectory()) {
    return { status: 'invalid', reason: 'directory' };
  }

  if (!stats.isFile()) {
    return { status: 'invalid', reason: 'non-regular' };
  }

  return { status: 'regular-file' };
}

export function assertValidCargoManifest(
  projectRoot: string,
): boolean {
  const result = inspectCargoManifest(projectRoot);

  if (result.status === 'invalid') {
    throw new Error(
      'Invalid Cargo.toml: expected a regular, non-symlink file.',
    );
  }

  return result.status === 'regular-file';
}
