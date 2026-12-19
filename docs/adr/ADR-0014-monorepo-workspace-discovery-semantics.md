# ADR-0014: Monorepo and Workspace Discovery Semantics Research Brief

- **Status:** Proposed — maintainer architecture review required
- **Date:** 2026-12-19
- **Issue:** #501 (SW-245)
- **Decision owners:** StellarForge Core Team; architecture maintainers
- **Decision scope:** Research and architecture direction only; no monorepo/workspace command, root-selection change, or routing behavior is authorized by this ADR

## Problem

Monorepo and workspace management is explicitly gated post-v1 architecture. Today, `discoverProjectRoots`/`selectProjectRoot` in [`src/dev/project.ts`](../../src/dev/project.ts) deliberately reject ambiguity: when more than one candidate project root is found, the CLI refuses to guess rather than silently picking one. That behavior is safe but limits the CLI to single-package projects and to users who `cd` into the right directory by hand.

Supporting npm/pnpm/yarn workspaces and nested Cargo-style workspaces would make the CLI usable from a monorepo root, but "which package did the user mean, and which commands may it run" is a correctness and security question, not just an ergonomics one: running `dev`/`test`/`deploy` against the wrong package, or silently aggregating commands across packages the user did not select, changes which secrets, scripts, and deployment targets are touched.

This ADR records a decision-ready research brief. It does not authorize monorepo/workspace discovery or command routing.

## Constraints

- Preserve the v1 command surface, controlled template set, and the existing fail-closed root-selection contract: ambiguity must still be rejected, never guessed.
- Do not add workspace-management code, new commands, dependencies, or runtime behavior in this research issue.
- Treat workspace manifests (`package.json` `workspaces`, `pnpm-workspace.yaml`, `Cargo.toml` `[workspace]`) as untrusted input subject to the same bounded-read and no-follow-symlink discipline as [`src/manifest-snapshot.ts`](../../src/manifest-snapshot.ts).
- Any future implementation requires a separate maintainer-approved issue and architecture/security review before code changes.
- Must not weaken `discoverProjectRoots`/`selectProjectRoot`'s existing refusal of multiple nested roots for any command that is not workspace-aware.

## Non-goals

- Shipping any workspace-discovery code, new CLI flag, or package-selection prompt.
- Supporting arbitrary build tools or language ecosystems beyond the npm/pnpm/yarn and Cargo workspace conventions already named in the issue.
- Defining a universal cross-package dependency graph, build-order resolver, or task-orchestration engine.
- Changing single-package project behavior or the existing root-rejection-on-ambiguity contract.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists "monorepo/workspace management" as explicitly gated post-v1 architecture.
- The [v1 readiness contract](../roadmap/v1-readiness.md) and [architecture overview](../architecture/overview.md) scope v1 to single-package projects.
- `discoverProjectRoots`/`selectProjectRoot` (`src/dev/project.ts:50-96`) already implement a deterministic, fail-closed root search: they walk candidate directories, collect every directory containing a recognizable manifest, and reject (rather than guess) when more than one qualifying root is found.
- `readPackageJsonManifest`/`readManifestSnapshot` (`src/dev/project.ts`, `src/manifest-snapshot.ts`) already provide TOCTOU-safe, bounded, no-follow-symlink manifest reads that any workspace-manifest reader would need to reuse rather than duplicate.
- No current code parses `workspaces` arrays, `pnpm-workspace.yaml`, or `Cargo.toml` `[workspace]` tables.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No workspace support in v1 — current behavior** | Keep rejecting multi-root ambiguity; users `cd` into the package they mean. | Lowest complexity and security surface; preserves existing fail-closed guarantee unmodified. | Monorepo users must manually navigate; no single-root convenience command. |
| **Read-only workspace awareness** | Detect a workspace manifest and list candidate packages for the user to choose from explicitly (no auto-routing). | Low risk; keeps selection explicit and auditable; reuses existing bounded-read manifest tooling. | Still requires a UX decision for how selection is passed (flag vs. prompt vs. config); no automatic convenience. |
| **Explicit-select workspace routing** | Add a required `--package <name>` (or equivalent) flag that must name one workspace member; commands resolve to that package's root only. | Preserves fail-closed semantics (no selection, no ambiguity run); auditable; small, reviewable surface. | Requires new flag plumbing across `dev`/`test`/`deploy`; still one command per package, no aggregation. |
| **Implicit single-package inference inside a workspace** | Infer the intended package from `cwd` even when invoked from the workspace root, falling back to explicit selection only on ambiguity. | More ergonomic for users already `cd`'d into a package. | Larger inference surface; risk of silently picking the wrong package if inference heuristics are wrong; still needs the explicit-select fallback. |
| **Cross-package aggregation/orchestration** | Run a command against multiple or all workspace members in one invocation. | Convenient for CI-style "test everything" use cases. | Materially larger scope (build graphs, partial-failure semantics, concurrent secret/deploy handling); explicitly out of scope per the issue. |

## Decision

**Recommendation: do not implement workspace discovery or routing in v1. If maintainers approve post-v1 work, start with read-only workspace detection plus an explicit, required package-selection mechanism (no implicit inference, no cross-package aggregation), reusing the existing bounded/no-follow manifest-read primitives and preserving the current fail-closed rejection of ambiguity for any command that is not workspace-aware.**

### Workspace manifest discovery

- Recognize a workspace root only via an explicit, well-known manifest shape: `package.json` with a `workspaces` field (npm/yarn), a sibling `pnpm-workspace.yaml`, or a `Cargo.toml` with a `[workspace]` table. Do not infer "this looks like a monorepo" from directory structure alone.
- Reuse `readManifestSnapshot`'s bounded, no-follow-symlink read path for every manifest format; do not add a second, less-hardened parser for YAML/TOML workspace files.
- Workspace member globs must be resolved against the real (symlink-resolved) workspace root and bounded by the same entry-count/depth budgets introduced for template traversal (`MAX_TEMPLATE_ENTRIES`/`MAX_TEMPLATE_DEPTH` in [`src/generator/template-sources.ts`](../../src/generator/template-sources.ts)), or an equivalent dedicated budget, to avoid unbounded filesystem walks on a crafted workspace manifest.

### Root selection and command routing

- A workspace-aware command must require an explicit package selection (e.g., a `--package`/`--workspace` flag naming one member) before running; it must never guess among multiple members.
- Selection input is untrusted: validate the named package exists in the discovered member set and resolves to a root inside the workspace boundary (no `..`-escape, no symlink escape) before use.
- Non-workspace-aware commands keep today's behavior unchanged: multiple candidate roots is still a hard rejection, not a prompt or a silent pick.
- Nested workspaces (a workspace member that is itself a workspace root) must be rejected as ambiguous rather than resolved by a precedence rule, consistent with the existing "reject rather than guess" contract.

### Dependency and secret boundaries

- Each package's environment, secrets, and deploy targets stay scoped to that package; a workspace-aware command must not merge or share these across members implicitly.
- Any future cross-package command must treat other members' manifests and lockfiles as untrusted input from the perspective of the currently selected package's security boundary.

## Security and Privacy Analysis

| Threat | Mitigation and residual risk |
| --- | --- |
| Crafted workspace manifest causes unbounded directory walk or resource exhaustion | Reuse bounded entry-count/depth budgets and no-follow-symlink manifest reads; a pathological but within-budget manifest can still slow discovery. |
| Ambiguous or inferred package selection runs the wrong package's script/deploy | Require explicit, validated package selection for any workspace-aware command; never infer or default silently. |
| Symlink or `..`-escape in a workspace member path points outside the workspace root | Resolve member paths against the realpath workspace root and reject any resolution outside that boundary, mirroring existing destination-containment checks in the generator. |
| Cross-package secret or credential leakage via aggregated commands | Defer aggregation entirely (non-goal); keep each workspace-aware invocation scoped to one selected package's environment. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, root-selection, or ambiguity-rejection behavior changes. Single-package projects are unaffected.
- **Maintenance-cost estimate:** Research-only cost is documentation review. A read-only-detection-plus-explicit-selection implementation is a provisional planning estimate of roughly 2-4 engineer-weeks, not a commitment.
- **Rollout:** No rollout is authorized by this ADR. If approved, ship workspace awareness as opt-in (requires the new flag) so existing single-root behavior is the unchanged default.
- **Rollback:** This ADR changes no runtime behavior; there is nothing to roll back.

## Open Questions

1. Should workspace member selection be a required CLI flag, an interactive prompt, or a project-local config value — and does that choice differ for `dev` vs. `test` vs. `deploy`?
2. Which workspace manifest formats are in scope for v1 of this feature: npm/yarn `workspaces`, pnpm, Cargo, or all three simultaneously?
3. How should nested workspaces be reported to the user (error message content) so the rejection is actionable rather than just a refusal?
4. Does any workspace-aware command need a "list members" subcommand/flag, and is that itself in scope for the first approved implementation?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope and whether workspace discovery is approved post-v1.
- **Architecture maintainers:** own the selection-mechanism design, manifest-parsing boundary, and compatibility with `discoverProjectRoots`/`selectProjectRoot`.
- **Security maintainers:** own the symlink/path-escape and resource-budget review for any new manifest parser.

## Review Record

**Proposed decision:** no workspace discovery or routing in v1; if separately approved post-v1, implement read-only detection plus explicit, validated package selection only, with no implicit inference and no cross-package aggregation. This proposal is not accepted until maintainers record their architecture review here.
