import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type * as NodeFs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_WASM_ARTIFACT_PATH,
  validateGeneratedWasmArtifact,
} from '../src/deployment/project.js';
import { ValidationCliError } from '../src/errors/errors.js';
import {
  withTempDirectory,
  writeGeneratedWasmArtifact,
} from './helpers/index.js';

const openHook = vi.hoisted(() => ({
  artifactPath: '',
  replaceBeforeOpen: null as (() => void) | null,
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>();
  return {
    ...actual,
    openSync: ((...args: Parameters<typeof actual.openSync>) => {
      const hook = openHook.replaceBeforeOpen;
      if (hook && resolve(String(args[0])) === openHook.artifactPath) {
        openHook.replaceBeforeOpen = null;
        hook();
      }
      return actual.openSync(...args);
    }) as typeof actual.openSync,
  };
});

function artifactPath(root: string): string {
  return resolve(root, ...GENERATED_WASM_ARTIFACT_PATH.split('/'));
}

function prepareWorkspace(root: string): string {
  writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = []\n');
  writeGeneratedWasmArtifact(root);
  return artifactPath(root);
}

afterEach(() => {
  openHook.replaceBeforeOpen = null;
  openHook.artifactPath = '';
});

describe('deployment artifact descriptor binding', () => {
  it('rejects a same-size replacement made between lstat and open', () =>
    withTempDirectory((root) => {
      const path = prepareWorkspace(root);
      const originalBytes = readFileSync(path);
      const backup = join(dirname(path), 'original-artifact.wasm');
      const replacement = join(dirname(path), 'replacement-artifact.wasm');
      openHook.artifactPath = path;
      openHook.replaceBeforeOpen = () => {
        writeFileSync(replacement, originalBytes);
        renameSync(path, backup);
        renameSync(replacement, path);
      };

      let caught: unknown;
      try {
        validateGeneratedWasmArtifact(root);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ValidationCliError);
      expect((caught as Error).message).toContain('changed during validation');
      expect((caught as Error).message).not.toContain(root);
    }));
});
