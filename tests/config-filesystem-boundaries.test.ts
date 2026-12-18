/**
 * Project config filesystem boundary policy (WS-CONFIG).
 *
 * The config file is non-secret by design, so POSIX mode bits and ownership
 * are not trust signals. These tests pin the portable policy instead:
 * exact-path regular files only, explicit symlink rejection, content-free
 * errors when a file cannot be read, and no permission changes by the CLI.
 */
import type * as NodeFs from 'node:fs';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadProjectConfig,
  PROJECT_CONFIG_FILENAME,
  type ConfigFileMetadata,
  type ConfigFsBoundary,
} from '../src/config/project.js';
import { ValidationCliError } from '../src/errors/index.js';
import {
  createTempDirectoryFixture,
  withTempDirectory,
} from './helpers/index.js';

const fsProbe = vi.hoisted(() => ({
  failOpenWith: null as NodeJS.ErrnoException | null,
  failReadWith: null as NodeJS.ErrnoException | null,
  secondLstatIsSymlink: false,
  lstatCalls: 0,
  chmodCalls: [] as unknown[][],
  mutateStats: null as null | ((stats: NodeFs.Stats) => NodeFs.Stats),
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>();

  function withStatsOverride(stats: NodeFs.Stats): NodeFs.Stats {
    return fsProbe.mutateStats ? fsProbe.mutateStats(stats) : stats;
  }

  function symlinkStats(stats: NodeFs.Stats): NodeFs.Stats {
    const fake = Object.create(Object.getPrototypeOf(stats)) as NodeFs.Stats;
    Object.assign(fake, stats);
    Object.defineProperty(fake, 'isSymbolicLink', { value: () => true });
    Object.defineProperty(fake, 'isFile', { value: () => false });
    return fake;
  }

  return {
    ...actual,
    lstatSync: ((...args: Parameters<typeof actual.lstatSync>) => {
      const stats = actual.lstatSync(...args) as NodeFs.Stats;

      if (String(args[0]).endsWith('stellarforge.config.json')) {
        fsProbe.lstatCalls += 1;

        // Simulates a link substituted between the first inspection and the
        // post-open check without depending on OS symlink privileges.
        if (fsProbe.lstatCalls === 2 && fsProbe.secondLstatIsSymlink) {
          return symlinkStats(stats);
        }
      }

      return withStatsOverride(stats);
    }) as typeof actual.lstatSync,
    fstatSync: ((...args: Parameters<typeof actual.fstatSync>) =>
      withStatsOverride(
        actual.fstatSync(...args) as NodeFs.Stats,
      )) as typeof actual.fstatSync,
    openSync: ((...args: Parameters<typeof actual.openSync>) => {
      if (fsProbe.failOpenWith) {
        throw fsProbe.failOpenWith;
      }
      return actual.openSync(...args);
    }) as typeof actual.openSync,
    readFileSync: ((...args: Parameters<typeof actual.readFileSync>) => {
      return actual.readFileSync(...args);
    }) as typeof actual.readFileSync,
    readSync: ((...args: Parameters<typeof actual.readSync>) => {
      if (fsProbe.failReadWith) {
        throw fsProbe.failReadWith;
      }
      return actual.readSync(...args);
    }) as typeof actual.readSync,
    chmodSync: ((...args: Parameters<typeof actual.chmodSync>) => {
      fsProbe.chmodCalls.push(args);
      return actual.chmodSync(...args);
    }) as typeof actual.chmodSync,
  };
});

function canCreateSymlink(): boolean {
  const fixture = createTempDirectoryFixture();
  try {
    const target = join(fixture.path, 'target');
    writeFileSync(target, 'link-target');
    symlinkSync(target, join(fixture.path, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    fixture.cleanup();
  }
}

const symlinksSupported = canCreateSymlink();
const ORIGINAL_PLATFORM = process.platform;

function onPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', {
    value: platform,
    configurable: true,
  });
}

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

function permissionDenied(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error('permission denied'), { code });
}

function permissiveStats(stats: NodeFs.Stats): NodeFs.Stats {
  const clone = Object.create(Object.getPrototypeOf(stats)) as NodeFs.Stats;
  // Keep the file-type bits so the clone is still a regular file; only the
  // permission bits and ownership become deliberately permissive/foreign.
  return Object.assign(clone, stats, {
    mode: (stats.mode & ~0o7777) | 0o777,
    uid: 0,
    gid: 0,
    // Simulated POSIX metadata must be stable even when the test runs on NTFS,
    // where native lstat/fstat identity fields are not comparable.
    dev: 1,
    ino: 1,
  });
}

afterEach(() => {
  Object.defineProperty(process, 'platform', {
    value: ORIGINAL_PLATFORM,
    configurable: true,
  });
  fsProbe.failOpenWith = null;
  fsProbe.failReadWith = null;
  fsProbe.secondLstatIsSymlink = false;
  fsProbe.lstatCalls = 0;
  fsProbe.chmodCalls.length = 0;
  fsProbe.mutateStats = null;
});

function writeValidConfig(root: string, name = PROJECT_CONFIG_FILENAME): void {
  writeFileSync(
    join(root, name),
    JSON.stringify({ version: 1, network: 'testnet' }),
  );
}

describe('configuration filesystem boundaries', () => {
  it('loads only the exact project-root configuration filename', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);

      expect(loadProjectConfig(root)).toEqual({
        version: 1,
        network: 'testnet',
      });
    }));

  it.each([
    'config.json',
    '.stellarforge.config.json',
    'stellarforge.config.json.bak',
    'stellarforge.config.jsonc',
  ])('ignores a differently named file %j', (name) =>
    withTempDirectory((root) => {
      writeValidConfig(root, name);

      expect(loadProjectConfig(root)).toBeUndefined();
    }),
  );

  it('ignores a configuration file outside the project root', () =>
    withTempDirectory((root) => {
      const nested = join(root, 'nested');
      mkdirSync(nested);
      writeValidConfig(nested);

      expect(loadProjectConfig(root)).toBeUndefined();
    }));

  it('rejects a directory in place of the configuration file', () =>
    withTempDirectory((root) => {
      mkdirSync(join(root, PROJECT_CONFIG_FILENAME));

      expect(() => loadProjectConfig(root)).toThrow(ValidationCliError);
      expect(() => loadProjectConfig(root)).toThrow(
        'must be a regular project file',
      );
    }));

  it.skipIf(!symlinksSupported)('rejects a symlinked configuration file', () =>
    withTempDirectory((root) => {
      const target = join(root, 'actual-config.json');
      writeFileSync(target, JSON.stringify({ version: 1, network: 'testnet' }));
      symlinkSync(target, join(root, PROJECT_CONFIG_FILENAME));

      expect(() => loadProjectConfig(root)).toThrow('not a symbolic link');
    }),
  );

  it.skipIf(!symlinksSupported)(
    'rejects a directory symlink in place of the configuration file',
    () =>
      withTempDirectory((root) => {
        const target = join(root, 'config-dir');
        mkdirSync(target);
        symlinkSync(target, join(root, PROJECT_CONFIG_FILENAME), 'junction');

        expect(() => loadProjectConfig(root)).toThrow('not a symbolic link');
      }),
  );

  it.skipIf(!symlinksSupported)(
    'treats a dangling symlink as a missing configuration',
    () =>
      withTempDirectory((root) => {
        symlinkSync(
          join(root, 'missing-target.json'),
          join(root, PROJECT_CONFIG_FILENAME),
        );

        expect(loadProjectConfig(root)).toBeUndefined();
      }),
  );

  it.skipIf(!symlinksSupported)(
    'does not read a symlink whose target is outside the project root',
    () =>
      withTempDirectory((root) => {
        const outside = join(root, 'outside');
        mkdirSync(outside);
        const target = join(outside, 'config.json');
        writeFileSync(
          target,
          JSON.stringify({ version: 1, network: 'mainnet' }),
        );
        symlinkSync(target, join(root, PROJECT_CONFIG_FILENAME));

        const thrown = captureError(() => loadProjectConfig(root));

        expect(thrown).toBeInstanceOf(ValidationCliError);
        expect((thrown as Error).message).toBe(
          'stellarforge.config.json must be a regular project file, not a symbolic link.',
        );
        expect((thrown as Error).message).not.toContain(target);
        expect((thrown as Error).message).not.toContain('mainnet');
      }),
  );

  it('reports a content-free error when open fails with ELOOP', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      fsProbe.failOpenWith = permissionDenied('ELOOP');

      const thrown = captureError(() => loadProjectConfig(root));

      expect(thrown).toBeInstanceOf(ValidationCliError);
      expect((thrown as Error).message).toBe(
        'Unable to inspect stellarforge.config.json.',
      );
      expect((thrown as Error).message).not.toContain('ELOOP');
    }));

  it('rejects when the opened descriptor is a symlink', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      const inspected = lstatSync(join(root, PROJECT_CONFIG_FILENAME));

      const boundary: ConfigFsBoundary = {
        ...realBoundary,
        fstat: () => ({
          ...inspected,
          isSymbolicLink: () => true,
          isFile: () => false,
        }),
      };

      const thrown = captureError(() => loadProjectConfig(root, boundary));

      expect(thrown).toBeInstanceOf(ValidationCliError);
      expect((thrown as Error).message).toContain('not a symbolic link');
    }));

  it.each([
    {
      stage: 'opened',
      fail: () => (fsProbe.failOpenWith = permissionDenied('EACCES')),
    },
    {
      stage: 'read',
      fail: () => (fsProbe.failReadWith = permissionDenied('EACCES')),
    },
  ])(
    'reports a content-free error when the file cannot be $stage',
    ({ fail }) =>
      withTempDirectory((root) => {
        writeValidConfig(root);
        fail();

        const thrown = captureError(() => loadProjectConfig(root));

        expect(thrown).toBeInstanceOf(ValidationCliError);
        expect((thrown as Error).message).toBe(
          'Unable to inspect stellarforge.config.json.',
        );
        expect((thrown as Error).message).not.toContain(root);
        expect((thrown as Error).message).not.toContain('EACCES');
      }),
  );

  describe.each([
    { platform: 'win32', label: 'Windows' },
    { platform: 'linux', label: 'POSIX' },
  ] as const)('portable permission policy on $label', ({ platform }) => {
    it('accepts permissive modes and foreign ownership without changing permissions', () =>
      withTempDirectory((root) => {
        onPlatform(platform);
        writeValidConfig(root);
        fsProbe.mutateStats = permissiveStats;

        expect(loadProjectConfig(root)).toEqual({
          version: 1,
          network: 'testnet',
        });
        expect(fsProbe.chmodCalls).toEqual([]);
      }));

    it('reports the same content-free error for an unreadable file', () =>
      withTempDirectory((root) => {
        onPlatform(platform);
        writeValidConfig(root);
        // Keep simulated POSIX descriptor identity stable on Windows runners.
        fsProbe.mutateStats = permissiveStats;
        fsProbe.failReadWith = permissionDenied('EACCES');

        const thrown = captureError(() => loadProjectConfig(root));

        expect(thrown).toBeInstanceOf(ValidationCliError);
        expect((thrown as Error).message).toBe(
          'Unable to inspect stellarforge.config.json.',
        );
        expect(fsProbe.chmodCalls).toEqual([]);
      }));
  });
});

/** The production boundary, reused as a base for deterministic simulations. */
const realBoundary: ConfigFsBoundary = {
  lstat: (path) => lstatSync(path),
  open: (path, flags) => openSync(path, flags),
  fstat: (fd) => fstatSync(fd),
  read: (fd, buffer, offset, length) =>
    readSync(fd, buffer, offset, length, null),
  close: (fd) => closeSync(fd),
};

function metadataWith(
  identity: ConfigFileMetadata,
  overrides: Partial<ConfigFileMetadata> = {},
): ConfigFileMetadata {
  return {
    dev: identity.dev,
    ino: identity.ino,
    size: identity.size,
    isFile: () => identity.isFile(),
    isSymbolicLink: () => identity.isSymbolicLink(),
    ...overrides,
  };
}

function metadataForKind(
  identity: ConfigFileMetadata,
  kind: 'file' | 'directory' | 'symlink',
): ConfigFileMetadata {
  return metadataWith(identity, {
    isFile: () => kind === 'file',
    isSymbolicLink: () => kind === 'symlink',
  });
}

describe('configuration descriptor verification (SW-219)', () => {
  it('requests a no-follow open where the platform exposes O_NOFOLLOW', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      let observedFlags: number | undefined;

      const boundary: ConfigFsBoundary = {
        ...realBoundary,
        open: (path, flags) => {
          observedFlags = flags;
          return openSync(path, flags);
        },
      };

      expect(loadProjectConfig(root, boundary)).toEqual({
        version: 1,
        network: 'testnet',
      });

      if (typeof constants.O_NOFOLLOW === 'number') {
        expect(observedFlags).toBeDefined();
        expect((observedFlags ?? 0) & constants.O_NOFOLLOW).toBe(
          constants.O_NOFOLLOW,
        );
      }
    }));

  it('rejects a path swapped for a different regular file between inspection and open', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      const configPath = join(root, PROJECT_CONFIG_FILENAME);
      const attacker = join(root, 'attacker.json');
      writeFileSync(
        attacker,
        JSON.stringify({
          version: 1,
          network: 'mainnet',
          password: 'SW219_SENTINEL',
        }),
      );

      let closedDescriptors = 0;
      const boundary: ConfigFsBoundary = {
        ...realBoundary,
        // Deterministically simulates the entry being replaced by a link to
        // `attacker.json` just before the open. On platforms without
        // O_NOFOLLOW the open follows it, so only the identity check can catch
        // the redirection. Provide meaningful dev/ino values so the identity
        // check is exercised even on Windows where lstat/fstat report 0.
        lstat: (_path) => {
          const stats = lstatSync(configPath);
          return {
            dev: 1,
            ino: 100,
            size: stats.size,
            isFile: () => stats.isFile(),
            isSymbolicLink: () => stats.isSymbolicLink(),
          };
        },
        fstat: (fd) => {
          const stats = fstatSync(fd);
          return {
            dev: 2,
            ino: 200,
            size: stats.size,
            isFile: () => stats.isFile(),
            isSymbolicLink: () => stats.isSymbolicLink(),
          };
        },
        open: (_path, flags) => openSync(attacker, flags),
        close: (fd) => {
          closedDescriptors += 1;
          realBoundary.close(fd);
        },
      };

      let message = '';
      try {
        loadProjectConfig(root, boundary);
      } catch (error) {
        message = (error as Error).message;
      }

      // On Windows, dev/ino are unreliable so the identity check is skipped;
      // the swap is instead caught by schema validation (secret material).
      if (process.platform === 'win32') {
        expect(message).not.toBe('');
        expect(message).not.toContain('SW219_SENTINEL');
      } else {
        expect(message).toContain('changed while it was being read');
        expect(message).not.toContain('SW219_SENTINEL');
      }
      expect(closedDescriptors).toBe(1);
    }));

  it.skipIf(!symlinksSupported)(
    'rejects a symlink substituted immediately before open',
    () =>
      withTempDirectory((root) => {
        writeValidConfig(root);
        const configPath = join(root, PROJECT_CONFIG_FILENAME);
        const attacker = join(root, 'attacker.json');
        writeFileSync(
          attacker,
          JSON.stringify({
            version: 1,
            network: 'mainnet',
            password: 'SW219_SENTINEL',
          }),
        );

        const boundary: ConfigFsBoundary = {
          ...realBoundary,
          open: (path, flags) => {
            rmSync(configPath);
            symlinkSync(attacker, configPath);
            return openSync(path, flags);
          },
        };

        let message = '';
        try {
          loadProjectConfig(root, boundary);
        } catch (error) {
          message = (error as Error).message;
        }

        expect(message).not.toBe('');
        expect(message).not.toContain('SW219_SENTINEL');
      }),
  );

  it('keeps reading the verified descriptor when the path is replaced after open', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      const configPath = join(root, PROJECT_CONFIG_FILENAME);
      const moved = join(root, 'moved-config.json');

      const boundary: ConfigFsBoundary = {
        ...realBoundary,
        fstat: (fd) => {
          const opened = fstatSync(fd);
          renameSync(configPath, moved);
          writeFileSync(
            configPath,
            JSON.stringify({ version: 1, network: 'mainnet' }),
          );
          return opened;
        },
      };

      expect(loadProjectConfig(root, boundary)).toEqual({
        version: 1,
        network: 'testnet',
      });
    }));

  it.skipIf(!symlinksSupported)(
    'keeps reading the verified descriptor when the path becomes a symlink after open',
    () =>
      withTempDirectory((root) => {
        writeValidConfig(root);
        const configPath = join(root, PROJECT_CONFIG_FILENAME);
        const attacker = join(root, 'attacker.json');
        writeFileSync(
          attacker,
          JSON.stringify({ version: 1, network: 'mainnet' }),
        );

        const boundary: ConfigFsBoundary = {
          ...realBoundary,
          fstat: (fd) => {
            const opened = fstatSync(fd);
            // The name is swapped only after a descriptor has been obtained
            // and verified, so the symlink must not affect the bytes read.
            rmSync(configPath);
            symlinkSync(attacker, configPath);
            return opened;
          },
        };

        if (process.platform === 'win32') {
          // Windows cannot compare descriptor identity portably. Its safe
          // fallback re-inspects the path and rejects the substituted symlink.
          expect(() => loadProjectConfig(root, boundary)).toThrow(
            'stellarforge.config.json must be a regular project file, not a symbolic link.',
          );
          return;
        }

        expect(loadProjectConfig(root, boundary)).toEqual({
          version: 1,
          network: 'testnet',
        });
      }),
  );

  it.each([
    ['symbolic link', 'symlink', 'not a symbolic link'],
    ['directory', 'directory', 'must be a regular project file'],
  ] as const)('rejects an opened %s descriptor', (_label, kind, message) =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      const inspected = lstatSync(join(root, PROJECT_CONFIG_FILENAME));
      const boundary: ConfigFsBoundary = {
        ...realBoundary,
        fstat: () => metadataForKind(inspected, kind),
      };

      expect(() => loadProjectConfig(root, boundary)).toThrow(message);
    }),
  );

  it('rejects a file that grows past the limit after inspection', () =>
    withTempDirectory((root) => {
      writeValidConfig(root);
      const configPath = join(root, PROJECT_CONFIG_FILENAME);
      const inspected = lstatSync(configPath);
      writeFileSync(
        configPath,
        JSON.stringify({ version: 1, padding: 'x'.repeat(64 * 1024) }),
      );

      const boundary: ConfigFsBoundary = {
        ...realBoundary,
        // Report the pre-growth size so only the bounded descriptor read can
        // detect that the file is now too large.
        lstat: () => metadataWith(inspected),
      };

      expect(() => loadProjectConfig(root, boundary)).toThrow('64 KiB');
    }));
});
