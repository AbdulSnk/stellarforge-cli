# Next-Wave Issue Standard

**Applies to:** the new StellarForge CLI contributor backlog, beginning with SW-221.

## 1. Counting rule

The next wave must contain **at least 100 newly created, contributor-ready GitHub issues**.

Count only new issue records created for this wave and assigned a new SW identifier beginning at SW-221. The target is a creation count, not an open-issue count. The current candidate set contains 101 newly created issues: SW-221–SW-276 and SW-278–SW-322 (SW-277 is intentionally not assigned). These are candidate records, not automatically accepted counts: each must pass the evidence, scope, duplicate, independence, and acceptance-criteria review. If at least 100 pass, the creation target is met; any issue that fails review must be replaced by a genuinely new, independently scoped issue before activation.

Exclude:
- every previous-wave issue SW-001–SW-220, whether open, closed, reopened, completed, or not planned;
- all issues that existed before the new-wave batch and do not carry a new SW identifier;
- maintainer-only repository administration, release administration, incident response, and private security work;
- pull requests, discussions, comments, and duplicate/split issues that do not represent independent work.

Do not reopen, rename, relabel, or recycle a previous-wave issue to count it again. A genuinely new follow-up may be created only when it has a distinct outcome and acceptance criteria and links to the historical issue for context.

## 2. Issue classes

Each new issue must be assigned exactly one primary class:

- **Implementation:** a bounded change to supported v1 behavior or an explicitly approved post-v1 capability after its architecture decision.
- **Test / quality:** a missing regression test, platform case, compatibility check, benchmark, or conformance suite tied to an identified behavior.
- **Documentation / developer experience:** a specific documentation or onboarding defect tied to implemented behavior.
- **Research / ADR:** a bounded investigation with a reviewable deliverable; it must not authorize implementation by implication.

Post-v1 capabilities remain discovery-only until an ADR and explicit maintainer approval authorize implementation. Do not turn roadmap candidates into implementation issues merely to reach the issue target.

## 3. Required issue body

Every contributor-facing issue must use this structure:

### Evidence and current state
- Identify the affected command, module, template, workflow, or documentation section.
- Link the current source file, test, workflow run, or reproducible observation.
- State what is already implemented and why the proposed work is still needed.
- Reference related closed or open issues without counting them again.

### Desired outcome
Describe the user-visible or maintainer-verifiable result in one or two sentences.

### Scope
List the exact behavior, files/surfaces, and deliverables included. Keep one independently assignable outcome per issue.

### Out of scope
Name adjacent work that must not be included. State explicitly when architecture, dependencies, release settings, credentials, or protected paths must not change.

### Acceptance criteria
Use objective, individually verifiable checkboxes. Avoid vague criteria such as “improve”, “harden”, or “make robust” without measurable behavior.

### Verification
Name the relevant unit/integration/platform tests, documentation checks, benchmark, or manual evidence required. Do not prescribe a command that does not exist in the repository.

### Dependencies and conflict control
List issue dependencies by SW ID. Identify protected files, likely overlapping paths, and whether work must be serialized. If there are no dependencies, say so.

### Risk and ownership
Declare whether the task touches filesystem, subprocess, network, credentials, deployment, supply chain, release, or other security-sensitive boundaries. Identify maintainer-only review requirements.

### Definition of Done
Require acceptance criteria, tests, docs where relevant, clean CI, no unresolved review comments, and scope compliance.

## 4. Evidence and duplicate review

Before creating an issue:

1. Search all previous-wave issues, including closed issues.
2. Search current open issues and pull requests.
3. Compare the proposed outcome with current `main`, not just the README or roadmap.
4. Inspect relevant source and tests.
5. Record the concrete gap and why existing tests/issues do not already cover it.
6. Split tasks only when each part has an independent deliverable and can be reviewed separately.

A title change, different point value, or different wording does not make duplicate work new.

## 5. Readiness and metadata

- New issues begin as `intake: queued` unless the maintainer explicitly places them in the bounded ready pool.
- A blocked issue must identify the dependency that blocks it.
- Use the existing type, area, priority, difficulty, and workstream labels where applicable.
- Do not apply the `Stellar Wave` label or point labels until activation and point allocation are explicitly authorized.
- Do not assign contributors or imply Drips acceptance from GitHub issue creation alone.
- Maintainer-only issues do not count toward the 100-issue contributor target.

## 6. Architecture and release boundaries

The v1 stabilization contract remains authoritative:

- preserve the documented v1 command surface and template boundaries;
- prioritize correctness, security, compatibility, documentation, measured performance, and release readiness;
- do not introduce Mainnet deployment, hosted services, remote registries, plugin systems, AI scaffolding, migration engines, or other post-v1 implementation without an approved ADR;
- research issues may evaluate post-v1 candidates but must define alternatives, constraints, security implications, maintenance costs, and a decision-ready deliverable;
- do not modify repository settings, branch protection, release credentials, or publication gates from a contributor issue.

## 7. Batch acceptance gate

The next-wave batch is ready for activation only when:

- at least 100 new contributor-facing issues have unique SW IDs and independent outcomes;
- every issue passes the evidence and duplicate review;
- acceptance criteria and verification requirements are reviewable;
- dependencies and protected-surface conflicts are declared;
- the contributor-ready pool is sequenced and bounded;
- maintainer-only tasks are separated from the contributor count;
- the current CI baseline and required repository controls are trustworthy;
- activation and Drips points remain disabled until explicit maintainer authorization.
