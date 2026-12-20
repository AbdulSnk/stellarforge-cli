# ADR-0009: Safe Project Upgrade and Migration Engine

- **Status:** Proposed — maintainer architecture and security review required
- **Date:** 2026-12-18
- **Issue:** #495 (SW-239)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers

## Problem

Generated projects evolve as templates, configuration contracts, and supported workflows change. An upgrade or migration engine could help users adopt those changes, but it would operate on projects that may contain years of user edits, private data, generated artifacts, symlinks, and files unknown to StellarForge. A mistaken ownership assumption could destroy user work or expose it in backups and diagnostics.

Project upgrade tooling is explicitly post-v1 in the [roadmap](../../ROADMAP.md#post-v1-candidates), [architecture overview](../architecture/overview.md#mvp-boundaries), and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10). The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) requires a maintainer-approved architecture decision before implementation.

The current [`.stellarforge.json` provenance marker](../reference/template-generation.md#provenance-marker) records the generator package, template ID, and generator CLI version. It is intentionally inert; it does not record a template revision, per-file ownership, or a migration history. The `version` in [`stellarforge.config.json`](ADR-0005-project-configuration.md#decision) versions that file's schema, not the generated project's template. Neither value alone is sufficient to determine which existing files are safe to replace.

This ADR proposes a future safety contract; it does not authorize or implement an upgrade command or migration runner.

## Constraints

- Preserve the v1 command surface, template set, release process, and deployment trust boundary.
- Do not add a migration runner, automatic file rewriting, runtime dependencies, credentials, or product behavior in this research issue.
- Treat the project tree, marker, configuration, migration definitions, and existing files as untrusted input.
- Never infer permission to replace a file solely from its path, marker, template ID, CLI version, or matching filename.
- A future implementation requires a separate maintainer-approved issue, architecture/security review, and explicit migration ownership.
- Recovery guarantees must account for interrupted writes, disk exhaustion, concurrent edits, symlinks, and backup sensitivity.

## Non-goals

- Upgrading projects automatically during `new`, `dev`, `test`, `deploy`, or CLI startup.
- Defining an exact command syntax, release cadence, supported version range, or migration for a particular template.
- Replacing general-purpose version control, backups, or user review.
- Treating generated projects as immutable or assuming every generated file remains generator-owned.
- Migrating arbitrary third-party projects or executing project-provided migration scripts.
- Changing the existing project marker or configuration schema as part of this ADR.

## Evidence and Current State

- The [template generation safety contract](../reference/template-generation.md) uses controlled bundled templates, stages initial generation beside the destination, rejects symlinks in template content, and never overwrites a non-empty destination.
- The generated `.stellarforge.json` marker contains only `generator`, `template`, and the CLI package `version`. The current CLI and supported templates do not read the marker back.
- The marker is deterministic and deliberately omits project name, user, host, path, timestamps, and environment data.
- The [project configuration ADR](ADR-0005-project-configuration.md) defines `stellarforge.config.json` `version` as a strict schema compatibility guard. Unknown future versions are rejected rather than silently interpreted.
- The current repository does not establish a per-file ownership manifest, template revision identifier, migration history, backup convention, or safe overwrite policy for upgrades.

Consequently, a legacy project's marker can identify its generator and template lineage but cannot prove that a given file is unchanged or safe to replace. If the marker is missing, malformed, or ambiguous, the engine cannot safely guess a source template from the directory contents.

## Alternatives Considered

| Model                                                                                      | Description                                                                                                                                                             | Advantages                                                                                                                                              | Risks and costs                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Documented manual upgrades — current v1 behavior**                                       | Explain relevant template changes and let users apply them with their editor or version control.                                                                        | Lowest implementation and security burden; user controls every edit; no migration state or backup mechanism to support.                                 | Repetitive and error-prone for users; no consistent preview or recovery workflow; users must understand template differences.                                                                                                                        |
| **Direct in-place, version-to-version rewrites**                                           | Detect a project version and run imperative scripts that edit files in the project tree.                                                                                | Can express complex transformations; potentially fewer temporary files; familiar migration model.                                                       | Highest risk of partial writes, hidden code execution, ambiguous ownership, and irreversible edits; scripts and ordering are hard to validate; a version marker cannot prove that files are pristine.                                                |
| **Manifest-driven, staged, explicitly approved migrations — recommended future direction** | Use validated declarative migration plans, preview proposed operations, stage outputs, and apply only after explicit user approval with a recovery journal and backups. | Reviewable operations and deterministic ordering; no project-provided executable migrations; conflicts can fail closed; enables preflight and recovery. | More design and implementation work; staging and backups need disk space and secure lifecycle handling; manifests require compatibility/versioning and test maintenance; multi-file application cannot be made fully atomic on ordinary filesystems. |
| **External diff/patch instructions only**                                                  | Produce a patch or instructions for users to apply with their own tools; do not mutate the project.                                                                     | Strongest separation from project writes; easy to inspect and discard.                                                                                  | Patch application remains a manual conflict/recovery task; format and path safety still require review; does not provide an integrated upgrade workflow.                                                                                             |

## Decision

**Recommendation: keep upgrades manual for v1. If a separate post-v1 implementation is approved, use a manifest-driven, staged, preview-first workflow with explicit per-operation consent, backups, conflict refusal, and a recoverable journal. Never run project-supplied migration code or silently overwrite any existing file.**

The ADR does not approve an implementation issue by itself. Before implementation, maintainers must accept this safety direction, establish a migration-aware provenance/version contract, choose the supported template/version graph, and resolve the blocking questions below.

### Detection and version model

- Keep three concepts distinct: **generator release** (CLI package version), **template revision** (the exact source template release), and **configuration schema version** (the shape of a particular configuration file). The current marker's `version` is the generator release; config `version` is not a template version.
- A future migration-aware marker should identify a stable generator package, template ID, and explicit template revision. It may include a schema version for the marker itself. Any change to the existing marker contract requires a separate compatibility decision.
- Treat marker data as a detection hint, not proof of file ownership or integrity. Validate type, size, duplicate keys, and supported values. Missing, malformed, unsupported, or contradictory metadata must fail closed for automatic migration and give clear manual-upgrade guidance.
- Do not guess project lineage from filenames, dependencies, Git history, or similarity to current templates. A project without trustworthy supported provenance can receive a diagnostic or generic diff, but not an automatically selected migration.
- Where a future migration definition has known source-file digests, use them only as preconditions for proposing an operation. A matching digest does not replace preview and explicit approval; a mismatch is a conflict, not permission to overwrite.

### Migration manifests, ordering, and idempotency

- Prefer declarative, versioned manifests bundled with the CLI. A manifest should identify source and target template revisions, supported project/config versions, a stable migration ID, ordered operations, and preconditions/postconditions.
- Keep operations to a reviewed allowlist such as adding a new file, updating a file with an explicit expected prior digest, or proposing a rename/delete for user approval. Reject arbitrary commands, scripts, dynamic code, remote migration content, path traversal, absolute paths, and symlinks.
- Build an explicit directed migration graph. Validate unique IDs, supported edges, operation schemas, and dependency references before use. Detect missing edges and cycles; never infer ordering from directory or object-key order. Apply only a complete supported path from the detected source revision to the chosen target.
- Migration steps must have stable IDs and verifiable preconditions/postconditions. Re-running a completed step must not duplicate changes. If state is ambiguous or an operation is only partially observable, stop for recovery rather than claiming idempotent success.
- A migration should not change StellarForge project configuration semantics implicitly. Config transformations must be separately declared, schema-validated, previewed, and covered by configuration compatibility tests.

### Preview, conflicts, and user consent

- Provide a no-write preview that computes the complete proposed operation set before mutation. Show bounded, reviewable paths, action types, and text diffs where safe. Do not print secret-bearing file contents; binary or sensitive files should be summarized and require manual review.
- Preview must not execute project code, run package managers, contact a network, or modify the project. If a future design needs external resolution, that is a separate trust-boundary decision and must not be hidden inside preview.
- Preserve unknown files. A file not explicitly covered by a supported operation is out of scope and must remain byte-for-byte unchanged.
- Never silently replace or remove an existing path. If the destination already exists, or an expected source digest does not match, report a conflict and do not apply that operation. Offer choices such as keep, inspect/edit manually, or explicitly approve a proposed replacement; do not auto-merge ambiguous content.
- Applying a preview requires an explicit user action that identifies the reviewed plan. Non-interactive use must provide an explicit apply/consent mechanism; absence of a terminal is never consent. Destructive operations such as delete or rename require specific visible approval, not a blanket acceptance hidden in defaults.
- Revalidate the project and every relevant precondition immediately before applying. If files changed since preview, invalidate the affected approval and regenerate the preview.

### Backups, application, and recovery

1. Before applying, create a complete, verified recovery snapshot of every file that may be changed or removed. Obtain consent and ensure the backup location is within the user's approved local boundary. Do not follow symlinks while creating snapshots; reject unsupported file types and paths that escape the project.
2. Treat backups as sensitive project data: restrict access where the platform permits, never upload them, never print their contents, and define explicit cleanup and retention behavior. Do not silently delete a backup needed to recover an incomplete operation.
3. Prepare changed files in a staging area within the same filesystem where practical. Validate the complete plan, path containment, available space, and operation preconditions before touching project files. Use safe per-file replacement and preserve required file attributes; do not claim whole-project atomicity.
4. Persist a bounded recovery journal before each mutation. Record migration/operation IDs and before/after state digests, not file contents or secrets. Mark each operation as prepared, applied, or recovered so interruption is detectable.
5. On failure, stop immediately, report exactly which operations completed, and preserve the snapshot and journal. Automatic rollback may restore a path only if its current contents still match the migration's recorded output; if a user or process has changed it, leave both versions intact and require manual recovery.
6. Never report success while any operation is unresolved. A subsequent recovery action must validate the journal and current filesystem again; it must not blindly replay or overwrite a changed path.
7. Remove temporary staging data only when it is safe to do so. Retain recovery material after an incomplete operation and tell the user how to locate it without exposing absolute paths or file contents in routine output.

These controls reduce risk but cannot provide a fully atomic multi-file transaction across crashes, filesystems, external editors, or storage failure. That residual risk must be explicit in any implementation and user-facing contract.

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md), especially its filesystem integrity, untrusted configuration, secret disclosure, and denial-of-service concerns. A future implementation must update the threat model and trust boundaries before release.

| Threat                                                                            | Mitigation and residual risk                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incorrect or forged version metadata selects an unsafe migration                  | Validate the marker and supported version path; treat metadata as a hint; reject ambiguity and unsupported versions. A marker cannot establish file ownership or rule out deliberate modification.                                                              |
| User-owned source is overwritten or deleted                                       | No silent replacement; preserve unknown paths; check expected digests; preview all mutations; require explicit operation consent and a verified backup. A user can still approve a destructive operation, so the preview must be clear and actionable.          |
| Path traversal, symlink escape, or special file causes writes outside the project | Resolve and constrain paths, reject absolute/traversal paths and symlinks, validate file types, recheck ancestors and destinations immediately before writes, and use safe staging. Concurrent filesystem changes remain a residual race to handle defensively. |
| Malicious or malformed migration manifest executes code or exhausts resources     | Bundled, reviewed, declarative manifests only; strict schema and operation allowlist; size/count/depth limits; no shell, scripts, network, or dynamic evaluation. A compromised CLI release or reviewed manifest remains a supply-chain risk.                   |
| Partial migration or crash leaves project inconsistent                            | Verified snapshot, staged outputs, durable bounded journal, per-file state checks, explicit incomplete status, and guarded recovery. Filesystem failures can still prevent automatic rollback.                                                                  |
| Concurrent editor changes invalidate preview or rollback                          | Recheck digests immediately before each operation and before restoring; invalidate stale approval; never overwrite a path that no longer matches the recorded migration output. Changes between checks cannot be entirely eliminated on all platforms.          |
| Backup or journal leaks secrets or is retained indefinitely                       | Keep data local, limit snapshot scope to files at risk, restrict access, avoid content in logs/journal, document retention, and require explicit cleanup policy. A backup necessarily duplicates sensitive project contents.                                    |
| Huge, deeply nested, or adversarial project causes resource exhaustion            | Bound files, bytes, path depth, manifest size, diff rendering, and execution time; avoid unbounded recursion and stop before mutation when limits are exceeded.                                                                                                 |
| Misleading preview hides sensitive data or implies successful rollback            | Redact/summarize sensitive and binary files, distinguish preview from applied state, and report confirmed recovery status separately from unresolved state.                                                                                                     |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, marker, config, template, release, or generated-project behavior changes. A future migration-aware marker and any upgrade command require separate compatibility decisions. Legacy projects cannot be presumed safe to migrate based on the current CLI version alone.
- **Maintenance:** Manual guidance has the lowest maintenance cost but places work on users. Direct in-place scripts have low initial ceremony but high long-term safety and incident cost. Declarative manifests and staged recovery require per-template migration coverage, supported version-graph maintenance, platform-specific filesystem testing, backup lifecycle work, and fixtures for conflicts and interruption.
- **Rollout:** No rollout is authorized. If approved later, begin with read-only detection and preview in an opt-in pilot; do not enable automatic upgrades or background migrations. Expand only after recovery, conflict, symlink, interruption, disk-exhaustion, and cross-platform behavior are independently reviewed and tested.
- **Rollback:** No behavior changes in this ADR. A future operation must provide a verified backup and guarded recovery path before the first write. Rollback must not overwrite edits made after migration; when safe restoration cannot be proven, stop and preserve the backup/journal for manual recovery. CLI downgrade must not be assumed to undo project file changes.
- **Release:** Migration capability is a protected filesystem surface. Any implementation requires a separate issue, architecture and security approval, documented supported migration graph, recovery tests, user documentation, and release review.

## Open Questions

These block an implementation proposal:

1. Which user needs and supported templates justify a migration engine rather than documented manual upgrade steps?
2. What is the authoritative template revision scheme and how will it remain distinct from CLI release and config schema versions?
3. What marker evolution and legacy-project adoption policy can safely identify eligible projects without claiming file ownership?
4. Which operations are required in the first version, and should delete/rename remain permanently manual?
5. What explicit non-interactive consent mechanism identifies the exact reviewed preview?
6. Must users provide an existing backup or clean version-control state, or is StellarForge responsible for a verified local snapshot?
7. What snapshot size limits, backup location, permissions, retention, and cleanup policy are acceptable across Windows, macOS, and Linux?
8. What recovery behavior is supportable after disk-full, process termination, power loss, concurrent edits, or a rollback conflict?
9. How should the engine represent migrations that cannot be safely expressed as bounded declarative file operations?
10. Which template maintainers own authoring, review, compatibility support, and retirement of migration edges?
11. Who owns user support for incomplete migrations and the decision to stop supporting old project revisions?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope, product need, and acceptance/rejection of the recommendation.
- **Architecture maintainers:** own project identity/version boundaries, migration graph rules, and command compatibility.
- **Security maintainers:** own filesystem threat review, manifest trust, backup privacy, consent, and recovery acceptance.
- **Template maintainers (not yet assigned):** must be named before approving migration ownership, authoring, and supported-version commitments.
- **Support/operations owner (not yet assigned):** must be named before approving incomplete-migration support and recovery commitments.

Maintainers must review and record their decision in this ADR before any implementation issue is opened. Architecture and security review are required because migration expands filesystem mutation and introduces recovery data. Unassigned template or support ownership is a blocker to implementation, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain documented manual upgrades for v1; if separately approved post-v1, use a manifest-driven staged workflow with explicit preview/consent, no silent overwrite, and guarded recovery. This proposal is not accepted until maintainers record their architecture and security review here.
