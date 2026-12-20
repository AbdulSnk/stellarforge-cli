# ADR-0007: Future `stellarforge add` Dependency-Management Command

- **Status:** Proposed — maintainer architecture and security review required
- **Date:** 2026-12-17
- **Issue:** SW-238
- **Decision owners:** StellarForge Core Team; security and supply-chain maintainers

## Context

The [architecture overview](../architecture/overview.md#mvp-boundaries), [command reference](../reference/commands.md), and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) all place `stellarforge add` outside the implemented v1 command surface. The contributor architecture freeze requires a maintainer-approved architecture decision before work on this gated command. The existing CLI has no dependency-add command.

Adding a dependency changes a project's manifest, lockfile, installed modules, and potentially its executable behavior. It also introduces network access to package registries and can run third-party lifecycle scripts. A useful design must choose a package-manager boundary, make resolution reproducible, and make network and code-execution behavior visible rather than silently inheriting unsafe defaults.

The repository itself uses npm and commits `package-lock.json`; its [dependency policy](../contributing/dependency-policy.md) calls for minimal dependencies, `npm ci`, and review of package ownership, transitive footprint, licenses, and install scripts. Generated Node templates use npm, while the Smart Contract template is a separate Cargo workspace. This proposal does not change those existing contracts.

## Constraints

- `stellarforge add` remains post-v1 and unimplemented unless maintainers accept this ADR and approve a separate implementation issue.
- No command, template, release process, deployment trust boundary, runtime dependency, or credential behavior changes as a result of this ADR.
- Dependency names, requested versions, project manifests, npm configuration, registry responses, and process output are untrusted.
- Package-manager processes must use executable/argument boundaries, not shell interpolation.
- Resolution must produce a reproducible manifest and lockfile change, and must not silently rewrite unrelated dependencies.
- Dependency installation must not silently execute third-party lifecycle scripts.
- A registry outage, audit failure, install failure, or interruption must be explicit and must not be reported as a successful add.

## Decision

**Recommendation for a possible post-v1 design:** Implement an npm-only first version of `stellarforge add`. Keep the command behind the existing post-v1 gate. Support adding registry packages to a Node project managed by npm; do not build a package-manager abstraction or invoke package managers based on guesswork.

The command should have a narrow shape similar to:

```text
stellarforge add <package> [--dev] [--dry-run] [--audit] [--offline] [--allow-scripts]
```

Final option names and user-facing wording are implementation decisions, subject to CLI UX review. This ADR defines their intended semantics, not an approved command contract.

A successful non-dry-run invocation adds the dependency to the project manifest, updates its lockfile, and installs it into `node_modules`. This keeps `add` useful as a package-management command; the separate lifecycle-script controls below prevent that install from implicitly running third-party scripts.

### Package managers, project detection, and dependency categories

- Initially support npm-managed Node projects only. Require a valid root `package.json`; reject a project whose `packageManager` field names another manager or whose lockfiles indicate Yarn, pnpm, or Bun. If multiple managers or conflicting lockfiles are present, fail with remediation rather than selecting one.
- Respect an explicit `packageManager` declaration when it identifies npm and is compatible with the supported npm version. If it is absent, only infer npm when the project has no conflicting manager metadata or lockfile.
- Support production dependencies by default and development-only dependencies with an explicit `--dev` option. Defer `peerDependencies`, `optionalDependencies`, bundled dependencies, overrides, and dependency removal/update to separate design work.
- Do not add Cargo dependencies. A Cargo manifest or workspace without an npm project is unsupported; the Smart Contract template remains managed by Cargo.
- Accept package names from the configured npm registry only. Reject local paths, workspace references, Git URLs, arbitrary HTTP(S) tarballs, npm aliases, and other source forms in the first version.

### Lockfile ownership and version pinning

- npm owns and generates `package.json` dependency entries and `package-lock.json`. StellarForge must not hand-edit lockfile internals or attempt to merge package-manager lock formats.
- Require a compatible npm CLI (`>=10.9.0`, consistent with the repository's documented tooling policy) and a lockfile version the CLI supports. If the project declares a different package manager or has an unsupported lockfile, fail without mutation.
- Use npm's exact-save behavior for direct dependencies. An unversioned package request may resolve through the configured registry, but the resolved exact version must be written to `package.json`; a supplied SemVer range must also resolve to and record an exact version. `package-lock.json` must pin the full transitive tree and retain integrity metadata.
- Do not update, deduplicate, or upgrade unrelated dependencies as a side effect. Do not silently rewrite the project's `packageManager` declaration or npm configuration.
- If an npm project has no lockfile and no competing lockfile, create `package-lock.json` using the supported npm CLI. Tell the user this initializes lockfile ownership; malformed or conflicting existing files must instead fail closed.

### Registry policy and credentials

- Use the project's effective npm registry configuration, with HTTPS required for remote registries. Do not add custom registry discovery or silently switch registries.
- Existing npm user/project configuration may supply registry settings. Do not prompt for, create, persist, rewrite, or print credentials. Redact credential-bearing configuration and process output from errors.
- Do not send project source or unrelated project files to a registry. Registry requests may reveal the requested package names, source IP, and request timing; document this behavior.
- `--offline` must use npm's local cache only and fail clearly if the requested package/version or required metadata is not cached. It must not fall back to network access.

### Dry-run and audit behavior

- Dry-run must show the selected project, dependency category, resolved exact version when available, registry, and proposed manifest/lockfile changes.
- Dry-run must not modify the project, lockfile, or `node_modules`, and must not execute lifecycle scripts. Resolution may require registry metadata; disclose that network access can occur unless `--offline` is selected. Use an isolated temporary workspace for resolution and clean it up safely; do not treat npm's dry-run flag alone as proof that no project files changed.
- Pass npm's `--no-audit` by default so installation does not silently run an audit. Audit can transmit the full dependency tree to the configured registry and can disclose private package names.
- An explicit `--audit` may audit the proposed lockfile before applying project changes. It must use a documented threshold aligned with repository policy (high and critical findings block the add), report lower-severity findings, and never run `npm audit fix` or otherwise change package versions automatically.
- If an explicitly requested audit cannot complete because of network, registry, or service failure, fail the operation and leave project manifests and lockfiles unchanged. Audit results are risk signals, not proof that a package is safe.

### Installation and lifecycle scripts

- Use the npm CLI through a direct child-process API with a fixed executable choice, separate arguments, bounded runtime/output, cancellation, and meaningful exit propagation. Validate package identifiers before invoking the process; never interpolate them into a shell command.
- Install without lifecycle scripts or implicit audit by default (`--ignore-scripts --no-audit`). The command must not run package-provided `preinstall`, `install`, `postinstall`, or other lifecycle code implicitly.
- Running lifecycle scripts requires a separate explicit opt-in and a clear warning that the scripts execute third-party code with the user's account permissions and environment. In non-interactive use, the explicit flag is required; lack of a terminal must not silently approve scripts.
- The command must not invoke a package manager's arbitrary script target, `npx`, or package binaries as part of adding a dependency.

### Safe failure, recovery, and rollback

1. Validate the project root and relevant manifest/lockfile types before mutation. Reject symlinks, malformed JSON, unsupported lock versions, and conflicting manager files; do not overwrite unrelated or user-modified data.
2. Capture the original manifest and lockfile bytes and prepare the proposed dependency/lock changes before committing them to the project. Apply the pair as one guarded operation using temporary files in the same filesystem and a rollback path.
3. If resolution, audit, or installation fails, return a failure status, preserve or restore the original manifest and lockfile, and report which files (if any) changed. Never emit a success-shaped fallback.
4. Do not automatically delete or replace `node_modules` to recover. If npm may have partially changed it, state that it may be inconsistent and provide a safe, explicit recovery recommendation. A destructive reinstall such as `npm ci` requires a separate user action.
5. On cancellation or interrupted writes, restore the original manifest/lock pair where possible and report any recovery limitation. Retain no project backup or cache containing secrets beyond the operation's bounded temporary lifetime.
6. Rollback means restoring the prior manifest and lockfile or removing the newly added direct dependency through a later explicit command. Do not automatically downgrade or rewrite unrelated packages.

The implementation must prove the no-write dry-run and rollback properties in tests, including malformed manifests, conflicting lockfiles, registry failures, audit failures, install failures, cancellation, interrupted writes, and lifecycle-script behavior.

## Alternatives Considered

### npm only for the first version — recommended

**Advantages**

- matches the repository's documented npm workflow and generated Node-template conventions;
- gives a single, well-defined manifest, lockfile, registry, install, audit, and recovery model;
- avoids introducing a dependency-manager abstraction or new runtime dependencies;
- makes it possible to test the command consistently across the supported Node/npm and operating-system matrix.

**Costs and limitations**

- does not manage Cargo dependencies or projects using Yarn, pnpm, or Bun;
- users with non-npm projects must use their existing package manager directly;
- npm lockfile and CLI compatibility must be maintained as npm evolves.

### Support multiple package managers from the outset

**Advantages**

- reaches more JavaScript projects and might accommodate future package-manager preferences.

**Why not selected**

- each manager has distinct manifest semantics, lockfile formats, registry configuration, script controls, audit behavior, and version compatibility;
- selecting a manager from whichever lockfile happens to exist is ambiguous when files conflict;
- the additional platform matrix, subprocess behavior, recovery logic, and supply-chain surface are disproportionate before a concrete supported-product need exists.

Support for another manager should require a separate proposal with its own supported versions, lockfile ownership, security controls, and compatibility tests.

### Manifest-only editing with no lockfile resolution

Rejected. It can leave the project manifest and lockfile inconsistent, and a later package-manager run may resolve different transitive versions than the user reviewed.

### Keep dependency additions entirely manual

This is the safe v1 position and remains the fallback if the maintenance or security cost is not accepted. It does not provide the future guided dependency-management workflow contemplated by `stellarforge add`.

## Security and Privacy Analysis

The proposal follows the [threat model](../architecture/threat-model.md) and [dependency policy](../contributing/dependency-policy.md). Principal threats and mitigations:

| Threat                                                                  | Mitigation / residual risk                                                                                                                                                                           |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typosquatted, compromised, or vulnerable package                        | Exact direct-version pinning, lockfile integrity, package ownership/maintenance/license review, optional audit, and normal dependency-review gates. None guarantees package safety.                  |
| Dependency lifecycle script executes malicious code                     | Scripts are ignored by default; execution requires explicit opt-in and warning. If allowed, arbitrary third-party code can access user files, network, and available credentials.                    |
| Registry substitution or compromised registry                           | HTTPS, exact resolved versions, lockfile integrity metadata, and fail-closed resolution. The configured registry remains a trust dependency; this ADR does not establish a new publisher trust root. |
| Command injection through package name, path, or registry configuration | Validate package spec and project root; pass arguments separately; never use shell mode; reject URL, Git, local, and workspace sources.                                                              |
| Malformed manifest or lockfile causes unintended mutation               | Strict input checks, reject conflicting/unsupported files, capture original bytes, stage changes, and restore on failure.                                                                            |
| Partial install or interrupted process leaves files inconsistent        | Bounded/cancellable child process, explicit nonzero errors, guarded manifest/lock rollback, and clear warning that `node_modules` may need user-directed recovery.                                   |
| Audit leaks private package names or creates false confidence           | Audit is opt-in, explain the submitted dependency-tree metadata, never run auto-fix, surface findings and service failures, and describe audit as a signal only.                                     |
| Secret exposure from npm configuration or process output                | Do not request or persist credentials; minimize environment; redact npm configuration and output; do not echo raw package-manager errors containing tokens.                                          |
| Dry-run unexpectedly writes files                                       | Isolated temporary resolution, explicit no-write contract, and tests asserting project and `node_modules` are unchanged.                                                                             |
| Denial of service from registry/process                                 | Timeouts, cancellation, bounded output, fail with actionable errors, and no retry loop without limits.                                                                                               |

Any implementation crosses filesystem, process, network, dependency, and potentially credential-adjacent boundaries. It requires a threat-model update and maintainer security review before release.

## Compatibility and Operational Consequences

- **v1 compatibility:** No existing command, template, release process, or deployment behavior changes. `stellarforge add` remains unavailable in v1.
- **Future compatibility:** The initial command targets npm-managed Node projects and the repository's documented npm baseline. Other lockfiles, package managers, Cargo dependencies, and workspace/monorepo semantics are explicitly unsupported until separately reviewed.
- **Maintenance:** npm-only keeps the initial implementation bounded but still requires testing across supported Node versions and Linux/macOS/Windows, safe npm CLI selection, registry error handling, lockfile evolution, and lifecycle-script behavior. It does not justify adding a runtime dependency by itself.
- **Supply chain:** New dependency changes remain subject to dependency review and maintainer review of package ownership, transitive footprint, license, vulnerabilities, and lifecycle scripts. Audit does not replace these reviews.
- **Rollout:** Do not include this command in v1 stabilization. After ADR acceptance, open a separate implementation issue covering command UX, test vectors, no-write dry-run, audit privacy/thresholds, process and filesystem failure paths, and security review. A pilot should be opt-in and npm-only.
- **Rollback:** Disable or remove the command through a reviewed release change without changing existing project manifests. For an individual failed add, restore the original manifest/lock pair and give the user explicit recovery guidance for any partial `node_modules` state; never auto-delete user data.
- **Release impact:** Any later command-surface addition requires documentation, tests, release notes, and compatibility review. This proposal adds none of those behaviors now.

## Rollout and Decision Gates

1. Maintainers review, amend, accept, or reject this ADR. Core architecture and security/supply-chain owners must approve the npm-only boundary and lifecycle/audit policy.
2. If accepted, update relevant threat-model and command-reference documentation as part of a separately approved implementation issue.
3. Do not open an implementation issue until maintainers have resolved the blocking open questions below and agreed on the exact side-effect, audit, and rollback semantics.
4. Any implementation must add tests for npm argument boundaries, package-spec validation, manager/lockfile conflicts, exact pinning, no-write dry-run, opt-in audit, script suppression/consent, and failure recovery.
5. Keep the command outside v1 and do not bundle it into a release until supported-platform checks, security review, documentation, and release approval are complete.

## Open Questions

These are blocking design questions for implementation:

1. Which exact npm CLI selection rule should apply when a project has no `packageManager` field, and how should a project-local npm configuration be handled?
2. Should existing private registries be supported using already-configured npm credentials, or should the first release permit only the public npm registry?
3. What package-spec grammar and SemVer range policy should the command accept while preserving exact direct-version entries?
4. What audit output and privacy notice are required in addition to the recommended high/critical blocking threshold?
5. What confirmation UX is required for `--allow-scripts` in interactive and non-interactive contexts?
6. What rollback guarantee can be made for `node_modules`, which may be partially mutated even when manifest and lockfile are restored?
7. Which maintainers own npm CLI compatibility, package-registry privacy policy, audit output, and future requests for Cargo or other package managers?

## Review Record

No command implementation is authorized by this proposal. Record the maintainer architecture and security decision here before any implementation issue is opened. If rejected, retain the current manual dependency-management behavior and post-v1 gate unless a later ADR supersedes it.
