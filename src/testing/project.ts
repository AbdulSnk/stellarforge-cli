import { existsSync } from 'node:fs';
import {
  isPackageJsonMissing,
  readPackageJsonManifest,
  resolveProjectPath,
  selectProjectRoot,
  type DevProcessSpec,
} from '../dev/project.js';
import {
  superviseDevProcesses,
  type DevOrchestratorOptions,
} from '../dev/orchestrator.js';
import { SubprocessCliError, ValidationCliError } from '../errors/errors.js';
import {
  classifyNpmInvocationError,
  createNpmInvocation,
  isNpmInvocation,
  npmInvocationRemediation,
} from '../process/npm.js';

export { DETERMINISTIC_LOCALE_ENVIRONMENT } from '../dev/environment.js';

interface ProjectPackage {
  readonly name?: unknown;
  readonly scripts?: unknown;
}

function resolveNodeTestPlan(projectRoot: string): DevProcessSpec | undefined {
  const packagePath = resolveProjectPath(projectRoot, 'package.json');

  if (isPackageJsonMissing(packagePath)) {
    return undefined;
  }

  const projectPackage = readPackageJsonManifest(packagePath) as ProjectPackage;

  if (
    projectPackage.scripts === null ||
    typeof projectPackage.scripts !== 'object' ||
    Array.isArray(projectPackage.scripts)
  ) {
    throw new ValidationCliError('package.json must define a scripts object.');
  }

  const scripts = projectPackage.scripts as Record<string, unknown>;
  if (typeof scripts.test !== 'string') {
    throw new ValidationCliError(
      'This Node.js project does not define a test script. Add a package.json test script before using `stellarforge test`.',
    );
  }

  // npm treats a present-but-empty test script as a successful no-op, which
  // would report success without running any tests.
  if (scripts.test.trim().length === 0) {
    throw new ValidationCliError(
      'This Node.js project defines an empty package.json test script. Add a non-empty test script before using `stellarforge test`.',
    );
  }

  const projectName =
    typeof projectPackage.name === 'string' && projectPackage.name.length > 0
      ? projectPackage.name
      : 'app';

  const npm = createNpmInvocation(['run', 'test']);

  return {
    label: `${projectName}:test`,
    command: npm.command,
    args: npm.args,
    cwd: projectRoot,
  };
}

function resolveCargoTestPlan(projectRoot: string): DevProcessSpec | undefined {
  if (!existsSync(resolveProjectPath(projectRoot, 'Cargo.toml'))) {
    return undefined;
  }

  return {
    label: 'cargo:test',
    command: process.platform === 'win32' ? 'cargo.exe' : 'cargo',
    args: ['test'],
    cwd: projectRoot,
  };
}

export function resolveTestProcessPlan(cwd: string): readonly DevProcessSpec[] {
  const projectRoot = selectProjectRoot(cwd, 'test');
  const nodePlan = resolveNodeTestPlan(projectRoot);

  if (nodePlan !== undefined) {
    return [nodePlan];
  }

  const cargoPlan = resolveCargoTestPlan(projectRoot);
  if (cargoPlan !== undefined) {
    return [cargoPlan];
  }

  throw new ValidationCliError(
    'No supported StellarForge test workflow was found. Run `stellarforge test` from the generated project root or a nested directory inside it. Expected a package.json test script or a Cargo.toml workspace.',
  );
}

export async function superviseTestProcesses(
  specs: readonly DevProcessSpec[],
  options: DevOrchestratorOptions = {},
): Promise<void> {
  const usesNpm = specs.some(isNpmInvocation);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS;

  try {
    await superviseDevProcesses(specs, {
      ...options,
      timeoutMs,
      timeoutMessage:
        options.timeoutMessage ??
        `Generated project tests timed out after ${timeoutMs} ms.`,
    });
  } catch (error) {
    if (!usesNpm || !(error instanceof SubprocessCliError)) {
      throw error;
    }

    const failure = classifyNpmInvocationError(error.cause);

    if (failure === undefined) {
      throw error;
    }

    throw new SubprocessCliError(npmInvocationRemediation(failure), {
      cause: error,
    });
  }
}
