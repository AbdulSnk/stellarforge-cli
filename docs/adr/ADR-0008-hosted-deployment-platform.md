# ADR-0008: Hosted Deployment Platform and Provider Boundary

- **Status:** Proposed — maintainer architecture and security review required
- **Date:** 2026-12-18
- **Issue:** #497 (SW-241)
- **Decision owners:** StellarForge Core Team; architecture and security maintainers

## Problem

StellarForge's deployment capability currently runs from a developer-controlled CLI and deploys a supported smart-contract project to Stellar Testnet. A hosted deployment platform would move some or all of the build, authorization, credential, and deployment workflow into infrastructure operated by StellarForge or a third party. That changes who can access source and credentials, who authorizes consequential actions, and who is responsible for availability, auditability, data retention, and incident response.

The architecture overview explicitly excludes hosted deployment infrastructure from the repository's v1 responsibilities. The [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) and the [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) also list a hosted deployment platform as post-v1 and require a maintainer-approved architecture decision before implementation.

This ADR evaluates deployment and provider boundaries without authorizing or implementing them.

## Evidence and Current State

- The [architecture overview](../architecture/overview.md#mvp-boundaries) assigns this repository local CLI orchestration for Stellar Testnet, not hosted deployment infrastructure.
- The [command reference](../reference/commands.md#stellarforge-deploy) documents `stellarforge deploy` as invoking the local Stellar CLI with a named identity. Signing material remains under Stellar CLI identity management; StellarForge rejects raw secret keys, seed phrases, and account identifiers as source values.
- Deployment preflight is local validation and does not contact a network. An actual deployment invokes a local external process and submits to Stellar Testnet. A local timeout cannot determine whether the network accepted a submitted transaction.
- The [threat model](../architecture/threat-model.md) and [trust-boundary rules](../architecture/trust-boundaries.md) treat credentials, process output, network responses, and deployment as sensitive boundaries. They do not define hosted tenant isolation, hosted identity, or hosted retention controls.
- The implemented CLI has no hosted control plane, hosted provider integration, hosted telemetry, or hosted billing boundary.

These are repository facts, not evidence that any particular hosted provider meets StellarForge's requirements.

## Constraints

- Preserve the v1 command surface, templates, release process, and local Testnet deployment trust boundary.
- Do not add a hosted service, provider integration, runtime dependency, credential, or production behavior in this research issue.
- Do not make a hosted platform or a particular provider a v1 commitment.
- Treat project source, deployment inputs, identities, credentials, build outputs, logs, and provider responses as sensitive or untrusted according to their boundary.
- Require a separate maintainer-approved issue and security review before any implementation that expands deployment scope or introduces hosted infrastructure.
- A future proposal must state its supported workload, users, threat assumptions, service objectives, and operational owner before costs or provider suitability can be meaningfully quantified.

## Non-goals

- Choosing or integrating a named cloud, hosting, identity, secrets, logging, or billing provider.
- Enabling Mainnet, signing or custodying user keys, or changing StellarForge deployment authorization.
- Designing a complete service API, user experience, pricing plan, or service-level objective.
- Treating a provider adapter as a substitute for tenant isolation, authorization, or security review.
- Estimating dollar costs without a defined workload, deployment volume, retention policy, and service objectives.

## Alternatives Considered

| Model                                   | Boundary and custody                                                                                                                                                                                                            | Advantages                                                                                                                                                                                      | Risks and costs                                                                                                                                                                                                                                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Local-only CLI — recommended for v1** | Build and deployment orchestration remain on the user's machine or CI. The user controls the environment and identity tooling.                                                                                                  | Preserves the implemented boundary; no hosted tenant data, service availability, billing, or operations burden; users retain control of credentials.                                            | Requires users to install and operate local tools; limited centralized collaboration and deployment visibility; user environments remain responsible for their own security.                                                                                                                                           |
| **Customer-managed infrastructure**     | StellarForge supplies software or deployment components that the customer runs in their own cloud/account. The customer owns cloud identity, networking, data retention, access controls, and operations.                       | Keeps infrastructure and cloud credentials under customer governance; enables private networking and customer-specific policy; can reduce StellarForge's direct custody and uptime obligations. | Transfers installation, patching, monitoring, backup, incident response, and provider configuration burden to each customer; support matrix can fragment; a deployable service still needs a clearly defined authorization and secrets model.                                                                          |
| **Hosted control plane**                | A StellarForge-operated service authenticates users, coordinates builds/deployments, and calls one or more infrastructure providers. Project data, identities, and some credentials cross into a multi-tenant service boundary. | Centralized collaboration, consistent workflow, managed operations, and potentially simpler onboarding.                                                                                         | Largest trust and operational expansion: tenant isolation, account takeover, credential custody, abuse, availability, incident response, privacy, retention, support, billing, and provider dependencies all become product obligations. No evidence currently establishes demand, staffing, SLOs, or acceptable risk. |

### Provider-boundary choices

1. **No provider abstraction until a concrete need exists — recommended now.** Keep the current CLI's local process boundary. Do not introduce a generic interface with no implemented or validated consumers.
2. **Direct provider integration.** A first concrete hosted or customer-managed deployment could use a narrow provider-specific integration. This is simpler initially but can couple deployment policy and lifecycle behavior to that provider.
3. **Provider adapter boundary.** If a separately approved product decision establishes at least two concrete target providers with materially different requirements, isolate provider-specific provisioning and API mechanics behind a small capability-based boundary. Keep user identity, authorization policy, audit semantics, deployment intent, and credential policy in the product/control plane rather than letting each adapter redefine them. Do not promise portability for provider features that cannot be represented consistently.

A portable interface designed before target providers and required capabilities are known would encode assumptions, add maintenance and test matrices, and risk a lowest-common-denominator contract. Adapter boundaries do not make a hosted service portable by themselves: identity federation, secrets, networking, logs, data formats, and operational procedures also create lock-in.

## Decision

**Recommendation: keep StellarForge deployment local-only for v1. Do not build a hosted control plane, customer-managed service, provider integration, or generic provider adapter as part of this ADR.**

The current CLI remains the deployment orchestrator. Users continue to control their environment and named Stellar CLI identities; the documented Stellar Testnet-only deployment behavior is unchanged. This is a deliberate scope and risk decision, not a finding that hosted deployment is infeasible.

For any future proposal, start by validating user need and comparing a customer-managed model against a hosted service. Prefer customer-managed infrastructure only when customers can own its operational responsibilities and that model meets the identified requirements. Consider a hosted control plane only with an explicit business and operations owner, funded on-call/security capacity, defined service objectives and retention, and an approved multi-tenant threat model. Add a provider adapter only when real provider requirements justify a stable boundary; do not make portability a goal independent of user need.

No implementation issue for a hosted capability or provider integration should be opened until maintainers review and accept this ADR and resolve the blocking questions in this document. Acceptance of the ADR alone does not authorize implementation.

## Security and Privacy Analysis

The following are material threats to a hosted model, not claims that the current CLI has these hosted risks. A future design must update the [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) with concrete controls and residual risks.

| Threat                                                                      | Required design direction and residual risk                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cross-tenant access to source, build artifacts, logs, or deployment records | Define tenant identity and resource ownership end-to-end; enforce authorization on every read/write path; isolate storage and workloads; test tenant-boundary failures. Logical isolation can still fail through application, cache, queue, or provider misconfiguration.                                                                                                                                                                   |
| Account takeover or confused-deputy deployment                              | Authenticate users with an explicitly reviewed identity model; require narrowly scoped, explicit authorization for each consequential deployment; bind approval to immutable deployment intent and target; prevent a service identity from deploying arbitrary tenant-selected resources. Strong authentication does not eliminate compromised user accounts.                                                                               |
| Credential theft or unauthorized signing                                    | Prefer customer-controlled signing or short-lived, narrowly scoped delegated credentials where the network and provider support them. Never collect seed phrases or raw private keys by default. If a hosted design requires custody, treat it as a separate high-risk decision with key lifecycle, access separation, recovery, rotation, incident, and legal controls. External signers and managed key stores remain trust dependencies. |
| Malicious source, build, dependency, or provider response                   | Treat source and artifacts as untrusted; isolate builds with bounded resources and no ambient secrets; pin and verify inputs where feasible; validate provider responses; separate build privileges from deployment privileges. Reproducibility does not prove source or output is safe.                                                                                                                                                    |
| Forged, incomplete, or over-retained audit records                          | Define actor, tenant, authorization, immutable deployment-intent identifier, target, outcome, and timestamps; restrict access and protect integrity. State what is not recorded, retention/deletion rules, and how failed or timed-out operations are represented. Logs can expose sensitive metadata and are not proof that a chain transaction succeeded.                                                                                 |
| Data exposure through observability or support                              | Minimize and classify telemetry; redact credentials and sensitive project content; avoid source, secret, and full environment capture; document subprocess/provider data flows. Operator access and third-party logging/monitoring services expand the trusted party set.                                                                                                                                                                   |
| Abuse, resource exhaustion, or denial of service                            | Apply per-tenant quotas, bounded build/deploy resources, request limits, cancellation, and abuse response. Quotas can affect legitimate workloads and do not protect against provider-wide failures.                                                                                                                                                                                                                                        |
| Provider compromise, outage, or jurisdiction change                         | Minimize provider permissions, maintain incident and recovery procedures, and document subprocessors, regions, export/deletion, and service dependencies. A provider adapter cannot eliminate provider or jurisdiction risk.                                                                                                                                                                                                                |

### Authorization, audit, retention, and billing boundaries

- **Authorization:** A hosted service must distinguish authentication, project access, deployment approval, and provider permissions. The user must see and authorize the target and deployment intent; retries or changed artifacts require explicit policy rather than implicit approval. StellarForge must not imply that blockchain finality or success is guaranteed by a control-plane response.
- **Identity and custody:** Identity federation, service identities, customer identities, and signing authority are distinct. A provider's workload identity must not silently become authority to sign or deploy for a customer. Custody of user signing secrets is not recommended by this ADR.
- **Audit:** If needed, a future service should record bounded, access-controlled deployment events with a documented integrity and retention model. Audit events must not include secrets or source by default. Logs need a clear distinction between request accepted, provider operation completed, transaction submitted, and network outcome confirmed.
- **Retention and deletion:** A future design must enumerate source, artifacts, configuration, identity metadata, operational logs, audit records, and backups separately. Specify default retention, deletion behavior, legal/security exceptions, export, and backup expiry before collecting tenant data. This ADR chooses no retention period because no service or data model is approved.
- **Billing:** No billing system or pricing boundary is approved. A future hosted model must separate StellarForge service charges and cloud-resource charges from Stellar network fees, disclose any pass-through charges, define who pays on failed/cancelled operations, and ensure billing state cannot silently change deployment authorization.
- **Observability:** No telemetry is added to the CLI. A future service would need service-health and security signals with data minimization, access controls, retention, and customer notice. Operational observability must not become an undocumented collection channel for code, credentials, or user behavior.

## Operational Cost Analysis

This is a qualitative comparison; numeric estimates would be speculative without a workload and service objective.

| Cost area                                | Local-only                                               | Customer-managed                                                                                                       | Hosted control plane                                                                                                                                |
| ---------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build and initial delivery               | **Low incremental cost**; current model                  | **Medium/high**; packaging, deployment, upgrade, and supported-environment work                                        | **High**; service, control plane, tenant model, provider integration, and operational tooling                                                       |
| Ongoing operations and incident response | **Low for StellarForge**; user owns local runtime issues | **Low/medium for StellarForge**, but support burden is distributed and environment-specific; customer bears operations | **High and continuous**; availability, on-call, abuse, security incidents, backups, and support are product responsibilities                        |
| Security and compliance evidence         | Existing CLI/process/deployment boundaries               | Customer controls much of its cloud posture, but StellarForge still maintains distribution and update integrity        | **High**; multi-tenant isolation, operator access, data lifecycle, subprocessors, incident evidence, and potentially customer assurance obligations |
| Per-user infrastructure and billing      | None operated by StellarForge                            | Primarily customer-managed and customer-billed                                                                         | StellarForge incurs and must meter/control compute, storage, network, logs, and support; metering errors can create financial and trust harm        |
| Compatibility and provider change        | Local OS/toolchain matrix                                | Customer cloud, network, and configuration matrix                                                                      | Provider APIs/quotas/regions, hosted runtime, identity systems, and customer integration matrix                                                     |
| Portability and exit                     | Users can retain their local tooling and data            | Customer owns infrastructure choices, subject to supplied software                                                     | Requires export, deletion, migration, and provider-exit planning; adapter work does not remove data or service lock-in                              |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** This ADR changes no existing CLI, configuration, template, release, or deployment behavior. The Testnet-only local deployment remains the only implemented `stellarforge deploy` workflow. Any later hosted workflow must have a separate, explicit compatibility and command-surface decision.
- **Maintenance:** Local-only leaves hosted-service operations out of the repository's current support burden. Customer-managed distribution adds installation, upgrade, and environment support. A hosted control plane adds continuous security, provider, data-retention, billing, availability, and incident-response maintenance. A provider adapter further adds contracts, conformance tests, provider-version changes, and capability mismatch handling.
- **Rollout:** No rollout is authorized. A future approved implementation should be opt-in and limited to a documented pilot with explicit supported tenants/workloads, access controls, data-flow notice, incident owner, and rollback criteria before general availability.
- **Rollback:** No existing behavior needs rollback. For a future service, define how to stop new deployments, revoke provider credentials, preserve/export required audit evidence, notify affected users, delete retained tenant data and backups according to policy, and return users to local deployment without silently reusing hosted credentials. Provider migrations must account for in-flight deployments and uncertain remote outcomes.
- **Release:** Hosted infrastructure or a provider integration is not a documentation-only follow-up: it changes trust boundaries and requires a separate implementation issue, security review, architecture approval, testing, operational readiness, and release decision.

## Open Questions

These block any implementation proposal:

1. Which user problems and workload volumes justify moving beyond local deployment, and who owns validating that demand?
2. Which deployment targets and networks are in scope, and which explicit user action authorizes a deployment? Mainnet is not authorized by this ADR.
3. For any customer-managed model, who supports installation, upgrades, compatibility, and incident escalation across customer environments?
4. For any hosted model, who is the service owner and who funds continuous on-call, security response, abuse handling, and customer support?
5. What identity federation, tenant model, authorization granularity, and approval evidence are required?
6. Can signing remain customer-controlled, and what requirements would justify any custody or delegated-signing exception?
7. What source/artifact data is processed, where is it processed, and what retention, deletion, export, region, and subprocessor requirements apply?
8. What audit events and integrity guarantees are required, and how are submission, timeout, cancellation, and confirmed network outcomes distinguished?
9. What service objectives, quotas, abuse limits, recovery objectives, and provider outage behavior are acceptable?
10. Is billing needed; if so, how are service, cloud, and network fees separated and disclosed?
11. Which concrete providers and capabilities are actually required? Only then can maintainers decide whether direct integration or a narrow adapter is warranted.
12. What are the acceptable migration and exit guarantees if a customer changes provider or StellarForge discontinues a hosted service?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns product scope, CLI compatibility, and acceptance/rejection of the recommendation.
- **Architecture maintainers:** own the deployment boundary, control-plane/provider responsibility split, and any portability contract.
- **Security maintainers:** own threat-model review, authorization and credential-custody requirements, and security acceptance.
- **Operations/service owner (not yet assigned):** must be named before approving any hosted service and owns SLOs, on-call, recovery, and incident response.
- **Privacy/data owner (not yet assigned):** must be named before approving collection or retention of tenant data and owns data-flow, retention, deletion, and subprocessor review.
- **Product and finance owners (not yet assigned):** must be named before approving a hosted roadmap or billing model and own user demand, pricing, metering, and customer disclosure.

Maintainers must review and record their decision in this ADR before any implementation issue is opened. Security and architecture review are required because any hosted deployment changes the documented trust boundary. Unassigned service, privacy, product, or finance ownership is a blocker to the corresponding hosted decision, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain local-only Testnet deployment for v1; do not create a hosted control plane, customer-managed service, provider integration, or provider abstraction under this issue. This proposal is not accepted until maintainers record their architecture and security review here.
