import { Command } from 'commander';
import { ScaffoldingCancelledCliError } from '../errors/errors.js';
import { orchestrateProjectGeneration } from '../generator/orchestrator.js';
import { generateProjectFromTemplate } from '../generator/template-generation.js';
import { selectTemplate } from '../generator/template-registry.js';
import { resolveBundledTemplateRoot } from '../generator/template-sources.js';
import type { ProjectGeneratorServices } from '../generator/types.js';
import {
  planProjectDestination,
  validateProjectInput,
} from '../generator/validation.js';
import { TerminalOutput } from '../output/terminal.js';
import {
  createCancellationController,
  type CancellationController,
} from '../errors/boundary.js';

export interface NewCommandOptions {
  readonly services?: ProjectGeneratorServices;
  readonly output?: TerminalOutput;
  readonly cwd?: () => string;
  readonly cancellation?: CancellationController;
}

interface NewCommandFlags {
  readonly template?: string;
  readonly dryRun?: boolean;
}

const MAX_SCAFFOLD_SIGNAL_PAUSE_MS = 30_000;

/**
 * Test-only seam: `stellarforge new` completes synchronously, so signal
 * integration tests need a controlled window while the command is running. The
 * pause is inert unless the environment explicitly opts in.
 */
function resolveScaffoldSignalPauseMs(env: NodeJS.ProcessEnv): number {
  const raw = env.STELLARFORGE_TEST_SCAFFOLD_PAUSE_MS;
  if (raw === undefined) {
    return 0;
  }

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  return Math.min(parsed, MAX_SCAFFOLD_SIGNAL_PAUSE_MS);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolveWait) => {
    setTimeout(resolveWait, ms);
  });
}

function createDefaultServices(): ProjectGeneratorServices {
  return {
    validate: validateProjectInput,
    planDestination: planProjectDestination,
    selectTemplate,
    generate(context, generationOptions) {
      return generateProjectFromTemplate(context, {
        templateRoot: resolveBundledTemplateRoot(context.template.templateId),
        ...(generationOptions?.dryRun === undefined
          ? {}
          : { dryRun: generationOptions.dryRun }),
        ...(generationOptions?.isCancelled === undefined
          ? {}
          : { isCancelled: generationOptions.isCancelled }),
      });
    },
  };
}

export function createNewCommand(options: NewCommandOptions = {}): Command {
  const services = options.services ?? createDefaultServices();
  const output = options.output ?? new TerminalOutput();
  const cwd = options.cwd ?? process.cwd;
  const cancellation = options.cancellation ?? createCancellationController();

  return new Command('new')
    .description('Create a new StellarForge project.')
    .argument('<project-name>', 'Name of the project to create.')
    .option(
      '-t, --template <id>',
      'Bundled template: basic-app, full-stack, smart-contract, or api-service.',
    )
    .option('--dry-run', 'Preview generated files without writing to disk.')
    .action(async (projectName: string, flags: NewCommandFlags) => {
      // Process-level signal ownership stays with `cli.ts`: it owns termination
      // semantics (including the second-signal forced exit). This command-local
      // listener only records that cancellation was requested; it must never try
      // to terminate the process itself. It is always removed before the action
      // returns so no listener outlives the command.
      let cancelled = false;
      const onSigint = (): void => {
        cancelled = true;
      };

      process.on('SIGINT', onSigint);

      const signal = cancellation.begin();

      try {
        // Test-only seam: hold the command open so signal-handling integration
        // tests can deliver controlled interrupts. Inert unless opted in.
        const pauseMs = resolveScaffoldSignalPauseMs(process.env);
        if (pauseMs > 0) {
          await wait(pauseMs);
        }

        const result = orchestrateProjectGeneration(
          {
            projectName,
            cwd: cwd(),
            ...(flags.template === undefined
              ? {}
              : { templateId: flags.template }),
          },
          services,
          {
            ...(flags.dryRun === undefined ? {} : { dryRun: flags.dryRun }),
            isCancelled: () => cancelled,
          },
        );

        if (cancelled) {
          throw new ScaffoldingCancelledCliError();
        }

        if (signal.aborted) {
          throw signal.reason;
        }

        if ('dryRun' in result) {
          output.info(
            `Preview for ${result.templateId} at ${result.destination}:`,
          );
          output.info('Files to add:');
          for (const file of result.files) {
            output.info(`  ${file.path}`);
            for (const substitution of file.substitutions) {
              output.info(`    ${substitution}`);
            }
          }
          return;
        }

        if (cancelled) {
          throw new ScaffoldingCancelledCliError();
        }

        output.success(
          `Created ${result.projectName} from ${result.templateId} at ${result.destination}.`,
        );
      } finally {
        process.removeListener('SIGINT', onSigint);
        cancellation.end();
      }
    });
}
