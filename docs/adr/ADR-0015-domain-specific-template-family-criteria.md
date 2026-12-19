# ADR-0015: Criteria and Shared Contracts for Domain-Specific Template Families

- **Status:** Proposed — maintainer architecture review required
- **Date:** 2026-12-19
- **Issue:** #502 (SW-246)
- **Decision owners:** StellarForge Core Team; architecture and security maintainers; template maintainers
- **Decision scope:** Research and governance direction only; no new template family, dependency, or runtime behavior is authorized by this ADR

## Problem

Domain-specific payment, identity, marketplace, DAO, RWA, and enterprise template families are explicitly gated post-v1 architecture. [`ADR-0010`](ADR-0010-marketplace-application-template.md), [`ADR-0011`](ADR-0011-dao-governance-application-template.md), [`ADR-0012`](ADR-0012-real-world-asset-application-template.md), and [`ADR-0013`](ADR-0013-enterprise-stellar-application-template.md) each research one family in isolation. What is missing is a shared, cross-family answer to: what must any domain-specific template family satisfy before it is admitted at all, what baseline contracts (security review depth, demo/production separation, maintenance ownership, versioning, deprecation) every family must share, and how the CLI avoids re-deriving bespoke product-specific logic independently in each family's template.

Without shared admission criteria, each family ADR risks inventing its own bar for "safe enough to ship," making review inconsistent and maintenance cost unpredictable. This ADR records the cross-cutting criteria that per-family ADRs (0010-0013, and any future family) should be measured against.

## Constraints

- Preserve the v1 command surface and controlled template set; do not admit any new template family via this ADR.
- Do not add template code, dependencies, or runtime behavior in this research issue.
- Any individual family (payment, identity, marketplace, DAO, RWA, enterprise, or a new one) still requires its own maintainer-approved ADR before implementation; this ADR does not substitute for that per-family review.
- Shared contracts must not weaken any per-family ADR's own stricter requirements (e.g., ADR-0010's escrow/dispute handling); they set a floor, not a ceiling.

## Non-goals

- Approving or prioritizing any specific template family for implementation.
- Defining a single shared codebase or plugin system across families (explicitly separate gated item: "plugin architecture or marketplace").
- Replacing each family's own detailed threat model (on-chain/off-chain split, dispute handling, custody boundaries) with a generic checklist.
- Resolving the existing `ADR-0006` numbering collision or renumbering any existing ADR.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists "domain-specific payment, identity, marketplace, DAO, RWA, or enterprise template families" as explicitly gated.
- Four per-family research briefs already exist (`ADR-0010` marketplace, `ADR-0011` DAO, `ADR-0012` RWA, `ADR-0013` enterprise), each independently covering problem/constraints/alternatives/security analysis/decision-owners in a consistent section structure, which this ADR treats as the de facto template to formalize.
- No existing document states admission criteria that apply before a family-specific ADR is even opened, or a shared maintenance/versioning/deprecation contract that spans families.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No shared criteria — status quo** | Each family ADR defines its own bar independently. | No new governance document to maintain. | Inconsistent review depth across families; unclear what "admitted" means; risk of a weaker family slipping through on a thinner review. |
| **Shared criteria document only (recommended)** | Publish this ADR as the cross-family admission bar and shared contract; per-family ADRs continue to own their own domain-specific analysis. | Low cost; makes review criteria explicit and auditable; does not block or slow any single family's own ADR process. | Still requires each family ADR to explicitly map against the criteria; no enforcement beyond review discipline. |
| **Shared implementation scaffold/library across families** | Build a common library (e.g., shared audit-log helper, shared fee-arithmetic module) that every future family template imports. | Reduces duplicated security-sensitive code across families. | Out of scope here: this is itself an implementation decision requiring its own ADR and is explicitly a non-goal of this research issue. |
| **Single combined "enterprise/domain templates" product** | Merge all domain families into one configurable template with feature flags. | Theoretically less template sprawl. | Conflates unrelated threat models (marketplace escrow vs. DAO governance vs. RWA custody); rejected as it would weaken per-family review clarity. |

## Decision

**Recommendation: adopt this ADR as the shared admission bar and baseline contract for any domain-specific template family. No family is admitted by this ADR alone — each still requires its own maintainer-approved ADR (following the ADR-0010 through ADR-0013 structure) that explicitly addresses every criterion below before implementation is authorized.**

### Admission criteria (must be satisfied by a family's own ADR before implementation)

1. **Named decision owners**, including a legal/compliance or operator owner where the family involves custody, real-world identity, or regulated value transfer (mirroring `ADR-0010`'s unassigned-ownership-blocks-implementation rule).
2. **Explicit demo-only versus production-critical function table**, so template defaults cannot be mistaken for production-ready configuration.
3. **Threat model and mitigation table** scoped to the family's specific value-transfer, custody, governance, or data-sensitivity risks — not a generic checklist copy.
4. **Non-custodial-by-default posture**: StellarForge must not hold keys, funds, or act as an operator by virtue of generating a project, unless a family's ADR explicitly and separately justifies an exception with named ownership.
5. **Compatibility statement** confirming no change to the existing v1 command surface, template IDs, or other families' generated projects.
6. **Maintenance-cost estimate and ownership assignment**, including who owns security review, dependency updates, and eventual deprecation.
7. **Rollout plan that defaults to opt-in/experimental**, outside the default v1 template set, with no Mainnet-by-default example.
8. **Rollback/deprecation plan** acknowledging that already-generated user projects are user-owned and cannot be recalled.

### Shared baseline contracts (apply uniformly once any family is implemented)

- **Security review cadence:** every domain-specific template requires security maintainer sign-off before initial release and before any change to its security-sensitive sections (escrow/custody, key handling, dispute/arbitration, audit logging).
- **Versioning and support window:** a domain-specific template follows the same version-support and deprecation window as the core CLI's own templates; a family cannot silently outlive its own maintainer assignment.
- **Upgrade policy:** breaking changes to a domain template's generated project structure require the same changeset/release discipline as core template changes; no family gets a silent-upgrade exception.
- **Isolation from other families:** one family's template must not import, depend on, or share runtime code with another family's template without that dependency being reviewed as its own cross-cutting decision (this is what keeps "shared contracts" from becoming an unreviewed shared library, per the rejected alternative above).

### Prioritization

- Treat family prioritization as a maintainer decision made per-issue, not predetermined by this ADR. A bounded, defensible method: prioritize families with (a) an assigned legal/compliance owner already available, (b) the smallest non-custodial reference scope, and (c) the clearest existing per-family ADR research (currently marketplace, DAO, RWA, and enterprise all have research briefs; identity and payment do not yet and should get research briefs before any prioritization decision).
- Do not add any family — including ones already researched in `ADR-0010`-`ADR-0013` — to the default v1 template set without a separate maintainer approval beyond the research brief itself.

## Security and Privacy Analysis

| Threat | Mitigation and residual risk |
| --- | --- |
| A future family ADR skips security review because "the pattern is already established" | Admission criteria explicitly require a family-specific threat model; this ADR being broad is not a substitute for per-family review. |
| Shared-contract drift: one family quietly adopts weaker custody/versioning rules than another | Baseline contracts apply uniformly; a family ADR that proposes weaker terms must justify the deviation explicitly rather than silently diverging. |
| Template sprawl increases unreviewed attack surface over time | Maintenance-cost estimate and ownership assignment are admission criteria; an un-owned family is blocked from implementation, not merely discouraged. |
| Cross-family code sharing introduces an unreviewed shared library | Isolation-from-other-families contract treats any such dependency as its own cross-cutting decision requiring review. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, or generated project changes. Existing per-family ADRs (0010-0013) remain valid research; none is retroactively invalidated by this ADR.
- **Maintenance-cost estimate:** Research-only cost is documentation review and cross-referencing existing ADRs; not a commitment.
- **Rollout:** No rollout is authorized. This ADR governs future per-family ADRs' content, not an implementation schedule.
- **Rollback:** This ADR changes no runtime behavior. Superseding or amending the shared criteria later only affects ADRs opened after the amendment, unless maintainers explicitly re-review earlier ones.

## Open Questions

1. Should an existing per-family ADR (0010-0013) be amended to explicitly map against these criteria, or does this ADR apply only to ADRs opened after it?
2. Who owns deciding when a family has "enough" research brief depth to proceed to a prioritization decision?
3. Should identity and payment families get their own research-brief ADRs before or independent of this governance ADR being accepted?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns whether this shared criteria document is adopted as the governing bar for future family ADRs.
- **Architecture maintainers:** own consistency review across per-family ADRs against these criteria.
- **Security maintainers:** own the security-review-cadence and isolation-from-other-families contracts.
- **Template maintainers:** own maintenance-cost estimation and ownership assignment once a family is implemented.

## Review Record

**Proposed decision:** adopt this ADR as the shared admission bar and baseline contract for domain-specific template families; no family is admitted by this ADR alone, and each still requires its own maintainer-approved research ADR addressing every criterion here. This proposal is not accepted until maintainers record their architecture review here.
