export {
  createCapturedTerminalOutput,
  type CapturedTerminalOutput,
} from './captured-output.js';
export {
  buildCli,
  builtCliPath,
  repositoryRoot,
  runBuiltCli,
} from './cli-process.js';
export {
  createGeneratorBenchmarkFingerprint,
  DEFAULT_BENCHMARK_ITERATIONS,
  DEFAULT_BENCHMARK_WARMUP_ITERATIONS,
  formatGeneratorBenchmarkText,
  MAX_BENCHMARK_ITERATIONS,
  resolveBenchmarkIterations,
  runGeneratorBenchmark,
  serializeGeneratorBenchmarkReport,
  type GeneratorBenchmarkEnvironment,
  type GeneratorBenchmarkOptions,
  type GeneratorBenchmarkReport,
  type TemplateBenchmarkResult,
  type TimingStatistics,
} from './generator-benchmark.js';
export {
  createTempDirectoryFixture,
  withTempDirectory,
  writeGeneratedWasmArtifact,
  type TempDirectoryFixture,
} from './temp-directory.js';
export {
  createGenericWasmBytes,
  createValidSorobanWasmBytes,
} from './soroban-wasm.js';
export {
  commanderCode,
  runRootCommand,
  type RootCommandRun,
} from './root-command.js';
export { FakeChildProcess } from './fake-child.js';
export {
  MNEMONIC_FIXTURE,
  PASSWORD_FIXTURE,
  SECOND_SECRET_STRKEY_FIXTURE,
  SECRET_FIXTURE_LINES,
  SECRET_FIXTURE_VALUES,
  SECRET_STRKEY_FIXTURE,
  TOKEN_FIXTURE,
} from './secret-fixtures.js';
export {
  assertPackageMetadata,
  readPackageJson,
  type ExpectedScripts,
  type PackageMetadataOptions,
} from './package-metadata.js';
