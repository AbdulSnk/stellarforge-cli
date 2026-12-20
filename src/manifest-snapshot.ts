import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  type Stats,
} from 'node:fs';
import { TextDecoder } from 'node:util';

export interface ManifestSnapshotFileSystem {
  lstat(path: string): Stats;
  open(path: string, flags: number): number;
  fstat(fd: number): Stats;
  read(fd: number, buffer: Buffer, offset: number, length: number): number;
  close(fd: number): void;
}

export type ManifestSnapshot =
  | { readonly status: 'missing' }
  | { readonly status: 'unknown' }
  | { readonly status: 'unreadable' }
  | { readonly status: 'not-regular' }
  | { readonly status: 'too-large' }
  | { readonly status: 'invalid-utf8' }
  | { readonly status: 'readable'; readonly content: string };

export const MAX_PROJECT_MANIFEST_BYTES = 512 * 1024;

const noFollow =
  typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
const openFlags = constants.O_RDONLY | noFollow;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const defaultFileSystem: ManifestSnapshotFileSystem = {
  lstat: (path) => lstatSync(path),
  open: (path, flags) => openSync(path, flags),
  fstat: (fd) => fstatSync(fd),
  read: (fd, buffer, offset, length) =>
    readSync(fd, buffer, offset, length, null),
  close: (fd) => closeSync(fd),
};

function isAbsent(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

function sameFile(left: Stats, right: Stats): boolean {
  if (process.platform === 'win32') {
    if (
      left.dev === 0 &&
      left.ino === 0 &&
      right.dev === 0 &&
      right.ino === 0
    ) {
      return true;
    }
  }

  return left.dev === right.dev && left.ino === right.ino;
}

function sameSnapshot(left: Stats, right: Stats): boolean {
  return (
    !right.isSymbolicLink() &&
    right.isFile() &&
    sameFile(left, right) &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

export function readManifestSnapshot(
  path: string,
  fileSystem: ManifestSnapshotFileSystem = defaultFileSystem,
): ManifestSnapshot {
  let inspected: Stats;
  try {
    inspected = fileSystem.lstat(path);
  } catch (error) {
    return { status: isAbsent(error) ? 'missing' : 'unknown' };
  }

  if (inspected.isSymbolicLink() || !inspected.isFile()) {
    return { status: 'not-regular' };
  }

  let descriptor: number | undefined;
  let result: ManifestSnapshot = { status: 'unreadable' };

  try {
    descriptor = fileSystem.open(path, openFlags);
    const opened = fileSystem.fstat(descriptor);

    if (sameSnapshot(inspected, opened)) {
      if (process.platform === 'win32') {
        const currentEntry = fileSystem.lstat(path);
        if (!sameSnapshot(opened, currentEntry)) {
          return result;
        }
      }

      if (opened.size > MAX_PROJECT_MANIFEST_BYTES) {
        result = { status: 'too-large' };
      } else {
        const buffer = Buffer.alloc(MAX_PROJECT_MANIFEST_BYTES + 1);
        let bytesRead = 0;

        while (bytesRead < opened.size) {
          const count = fileSystem.read(
            descriptor,
            buffer,
            bytesRead,
            opened.size - bytesRead,
          );
          if (count === 0) {
            break;
          }
          bytesRead += count;
        }

        const afterRead = fileSystem.fstat(descriptor);
        if (bytesRead === opened.size && sameSnapshot(opened, afterRead)) {
          try {
            result = {
              status: 'readable',
              content: decoder.decode(buffer.subarray(0, bytesRead)),
            };
          } catch {
            result = { status: 'invalid-utf8' };
          }
        }
      }
    }
  } catch {
    result = { status: 'unreadable' };
  } finally {
    if (descriptor !== undefined) {
      try {
        fileSystem.close(descriptor);
      } catch {
        result = { status: 'unreadable' };
      }
    }
  }

  return result;
}
