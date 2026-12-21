import { createRequire } from 'node:module';
import type { spawn as childProcessSpawn } from 'node:child_process';

type SpawnFunction = typeof childProcessSpawn;

const runtimeRequire = createRequire(import.meta.url);

export const spawnExternalCommand = runtimeRequire(
  'cross-spawn',
) as SpawnFunction;
export const crossSpawnModulePath = runtimeRequire.resolve('cross-spawn');