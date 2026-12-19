# ADR-0013: Enterprise Stellar Application Template Research Brief

- **Status:** Proposed — maintainer architecture and security review required
- **Date:** 2026-12-19
- **Issue:** #508 (SW-252)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers; enterprise support/maintainer owner (not yet assigned)
- **Decision scope:** Research and architecture direction only; no enterprise template, control plane, identity system, or production integration is authorized by this ADR

## Problem

Enterprise template families are explicitly post-v1. Current templates are starter projects and do not define enterprise identity, audit, or operational controls. Organizations building on Stellar often need role-based access, federated identity, managed secrets, tamper-evident audit logs, policy enforcement, observability, separated deployment environments, and predictable long-term support. A template could reduce repeated integration work, but "enterprise" is not a single feature that can be toggled on.

The main architectural question is boundary: what belongs in a reusable, generic template versus organization-specific infrastructure and operating responsibility. An enterprise template that embeds a particular identity provider, cloud account, secrets manager, SIEM, or compliance claim would be brittle, hard to secure, and misleading. Conversely, a template that omits these concerns and leaves only TODO comments would not deliver meaningful value. The template must provide secure interfaces, strict defaults, validation, local adapters, and operational documentation while requiring the adopting organization to supply and own its production identity, secrets, audit, network, and support infrastructure.

This ADR records a decision-ready research brief and recommendation. It does not authorize an enterprise template implementation.

## Constraints

- Preserve the v1 command surface, controlled template set, release process, deployment trust boundary, and existing project contracts.
- Do not add enterprise code, dependencies, credentials, network access, cloud configuration, templates, or runtime behavior in this research issue.
- Treat identity claims, role assignments, policy documents, audit events, configuration values, and telemetry as untrusted input until validated and authorized.
- Never embed credentials, private keys, API tokens, cloud account IDs, tenant IDs, or production endpoints as template defaults. Generated projects must contain references/placeholders, not secrets.
- Do not claim or imply SOC 2, ISO 27001, HIPAA, PCI DSS, FedRAMP, or other compliance certification for a template. The adopting organization owns its control environment and attestations.
- Any future implementation requires a separate maintainer-approved issue, architecture/security review, and a named enterprise support/maintenance owner.
- The default must fail closed: no local-dev identity or mock secret store may be enabled in production, and no client-side-only authorization may protect sensitive operations.

## Non-goals

- Shipping an enterprise template, identity provider, secrets manager, policy engine, SIEM, observability stack, or control plane.
- Providing a managed multi-tenant SaaS platform, organization provisioning service, or customer support operation.
- Bundling vendor-specific production infrastructure or subscriptions.
- Declaring compliance certification or replacing an organization's security program, risk assessment, privacy review, or legal obligations.
- Defining universal RBAC roles, retention periods, or incident-response policies for every industry.
- Changing v1 deployment boundaries or enabling Mainnet/production automation by default.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists domain-specific enterprise template families and monorepo/workspace management as explicitly gated post-v1 architecture.
- The [architecture overview](../architecture/overview.md#mvp-boundaries) and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) keep domain-specific application families outside v1.
- The [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) require untrusted input handling, secret-safe output, bounded resources, and explicit network/deployment boundaries.
- Current controlled templates are starter projects; they do not define identity federation, server-side authorization, managed secret retrieval, audit pipelines, policy enforcement, observability redaction, environment separation, or LTS support commitments.
- The [project configuration contract](ADR-0005-project-configuration.md) validates local project settings and schema versions; it is not an enterprise policy, identity, or secrets contract.
- The CLI's diagnostic and deployment paths already treat output, environment variables, and deployment artifacts as sensitive; enterprise features must extend those boundaries rather than bypass them with new shortcuts.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No enterprise template in v1 — current behavior** | Keep enterprise concerns out of the template set and provide guidance only. | Lowest maintenance and security burden; no implied compliance or support commitments. | Organizations repeat integration work; inconsistent patterns; higher risk of insecure custom auth/secrets/audit implementations. |
| **Documentation and reference architecture only** | Publish this ADR, boundary matrices, control checklists, and adapter contracts without executable code. | Clear separation of template and organization responsibilities; no runtime surface; framework-neutral. | No reusable implementation or test harness; slower adoption; risk of divergent interpretations. |
| **Narrow adapter-based enterprise reference template — recommended only after separate approval** | Provide a generic application skeleton with pluggable OIDC/SAML identity, secret-manager/KMS/HSM interfaces, append-only audit event schema, policy hook boundary, redacted observability, environment separation, and local-only mocks disabled in production. | Demonstrates safe integration boundaries without owning identity/secrets/audit infrastructure; avoids vendor lock-in; testable fail-closed defaults. | Significant design, adapter, and test work; organizations must supply real infrastructure; "enterprise" expectations may exceed a reference template; long-term support commitment required. |
| **Vendor-opinionated enterprise stack** | Ship a template integrated with one cloud, IdP, secrets manager, policy engine, and observability vendor. | Fastest path for organizations already on that stack; integrated examples. | Strong lock-in, dependency and version churn, security assumptions tied to one vendor, misleading portability claims, high maintenance across regions/offerings. Not suitable for default StellarForge template. |
| **Full enterprise platform / control plane** | Build multi-tenant identity, provisioning, policy, audit, and operations as a hosted product. | Integrated enterprise experience and centralized controls. | Becomes a SaaS/security product with compliance, availability, support, and data-processing obligations; far outside CLI template scope; strongly rejected. |

## Decision

**Recommendation: keep enterprise templates out of v1 and ship no enterprise implementation from this research issue. If maintainers separately approve a post-v1 implementation, build one narrow, adapter-based reference enterprise template—not a vendor stack or hosted control plane—with explicit boundaries between reusable template code and organization-specific infrastructure. It must provide server-side role/policy enforcement hooks, federated identity interfaces, external secret retrieval, tamper-evident audit event schemas, redacted observability, clearly separated environments, production config guards that disable local mocks, and a documented long-term support commitment with an assigned owner before release.**

The recommendation does not approve implementation. Maintainers must decide whether the reference scope and ongoing support burden are justified, and must not market a template as making an organization compliant.

### Role-based access control

- Authorization must be enforced server-side or at the trusted policy boundary, never only in the client or generated UI. Define an explicit permission model with resources, actions, and roles, and deny by default for unmatched requests.
- Separate coarse organizational roles from fine-grained resource roles. Minimum reference roles might include member/viewer, operator, approver, auditor, and administrator, but actual role names must be configurable and mapped to organization policy rather than assumed universal.
- Enforce separation of duties for sensitive actions (for example, deployment approval, role assignment, secret policy change, audit export). A single user must not be able to both request and approve a high-risk action where policy requires dual control.
- Validate every authorization decision against current role assignments and policy version. Do not trust role claims embedded in a client token without server-side verification against the organization's identity/policy source.
- Role and permission changes must be audited with actor, approver (if any), target, before/after role, reason, and timestamp. Emergency/break-glass access must be time-bounded, alerted, and reviewed.
- Protect against privilege escalation through object ownership changes, tenant identifiers in requests, mass assignment, and missing authorization on background jobs or admin endpoints. Tests must cover horizontal and vertical access abuse.

### Identity federation

- Treat identity federation as an external organization-owned service, not something the template hosts. Support standards-based integration points such as OIDC and SAML for authentication, with SCIM or equivalent directory synchronization as an optional adapter where needed.
- Validate issuer, audience, signature, nonce/state, expiry, clock skew, and redirect allowlists. Disable implicit or unsafe flows. Do not accept unsigned tokens or arbitrary issuer metadata.
- Map external groups/attributes to local roles through an explicit, reviewable policy. Group names and claims are untrusted input; prevent automatic admin elevation from arbitrary IdP attributes unless an explicit mapping says so and high-risk mappings require approval.
- Support organization/tenant isolation: identity issuer, membership, and roles must be scoped to the correct organization. Prevent cross-tenant account linking, invitation takeover, and shared-domain confusion.
- Require MFA/strong authentication according to organization policy and support session expiry, revocation, and logout propagation. The template must handle IdP unavailability with clear error states, not fall back to local passwords.
- A local development identity provider is allowed only with explicit local-only configuration, fake identities, no production secrets, and startup refusal when `NODE_ENV=production` or equivalent production mode is detected.

### Secrets management

- Generated projects must reference secrets by logical name or secret-manager path, never embed values in source, build artifacts, template files, `.env` defaults, logs, or diagnostics. Placeholder values must be visibly invalid and non-functional.
- Production secrets should be retrieved at runtime from an organization-managed secret manager, HSM, or KMS-backed service through a narrow adapter. The template defines an interface and a local-only development adapter; it must not become a secret storage product.
- Minimize secret exposure: retrieve per service/scope, keep secrets in memory only as long as needed, avoid passing them through command-line arguments, and never serialize them into config dumps, error payloads, or telemetry.
- Define rotation and revocation hooks. Services must tolerate credential reload/rotation without requiring source changes or indefinite downtime. Break-glass and recovery procedures belong to the organization's secret-management policy.
- Private keys for signing or privileged operations must use HSM/KMS or equivalent approved custody where required, not files in the generated project. The template must not generate and keep production signing keys locally.
- Secret access and denied access attempts should produce redacted audit events (secret name/path and outcome, not value). Tests must verify redaction across errors, logs, traces, and generated artifacts.
- Local development uses an explicit local adapter with fake values and prominent warnings. Production startup must fail closed if only the local adapter is configured, if required secret references are missing, or if forbidden inline secret values are detected.

### Audit logs

- Define a structured audit event schema with event ID, timestamp (trusted clock), actor identity/service, organization/tenant, action, resource, outcome, policy version, correlation ID, and redacted metadata. Audit events are distinct from debug logs and application metrics.
- Audit records must be append-only from the application's perspective and forwarded to an organization-owned tamper-evident store/SIEM. The template should emit reliably with durable buffering where appropriate, but it does not provide the production audit retention platform.
- Sensitive values, secrets, tokens, raw PII, and full request bodies must never be written to audit events. Use stable resource identifiers and redacted summaries; access to detailed evidence remains controlled in source systems.
- Audit privileged and security-relevant events at minimum: authentication success/failure, authorization denial, role/policy changes, secret retrieval denial, deployment/approval actions, configuration changes, break-glass use, audit export, and data deletion/retention actions.
- Protect audit integrity: application credentials should not allow arbitrary deletion or rewriting of audit records in the destination. Define backpressure and failure behavior—privileged actions should fail closed if durable audit logging is required and unavailable.
- Define retention, legal hold, export, and privacy handling with the adopting organization. Provide correlation IDs for investigations and document clock synchronization requirements.

### Policy enforcement

- Policy decisions must be made at a trusted server-side enforcement point before the protected action occurs. Client-side checks are usability aids only.
- Represent policy as explicit, versioned, reviewable rules (policy-as-code or equivalent configuration) with deny-by-default behavior, typed inputs, bounded evaluation, and deterministic results. Do not use arbitrary dynamic code evaluation from untrusted policy input.
- Support policy hooks for authorization, deployment promotion, environment restrictions, data handling, and privileged operations. The template provides interfaces and reference rules; organizations supply industry-specific policy.
- Validate policy at startup and on change. Invalid policy, unavailable policy engine, or conflicting rules must fail closed for protected actions. Cache only with bounded TTL and explicit invalidation.
- Changes to policy or role mappings are high-risk actions requiring audit, approval, and where supported a review/diff workflow. Include policy version in authorization/audit records for reproducibility.
- Do not bundle vendor-specific compliance rules as universal defaults. Clearly separate security baseline defaults from organization-defined policy, and document that compliance remains the organization's responsibility.

### Observability

- Emit structured logs, metrics, and traces with consistent correlation IDs and bounded cardinality. Default to redaction of secrets, tokens, credentials, PII, and sensitive business identifiers.
- Define explicit allowlist-based telemetry fields rather than relying on ad hoc redaction. Errors must not serialize raw config, environment dumps, request bodies, or third-party SDK payloads that may contain secrets.
- Support organization-owned telemetry pipelines/exporters via adapter configuration. Sampling, retention, access control, and data residency are organization-specific infrastructure responsibilities.
- Provide meaningful health/readiness signals that distinguish live process from dependency readiness without exposing internal topology or secrets. Dependency outages should surface as degraded/unavailable states rather than false success.
- Bound metric label values, log event sizes, and trace attributes to prevent resource exhaustion and cost amplification. Do not log high-cardinality user input as labels.
- Security-relevant observability (auth failures, policy denials, secret denials, audit sink failures, unexpected privileged changes) should be alertable. Alert routing and on-call ownership belong to the adopting organization.

### Deployment environments

- The template must model at least local/development, test/staging, and production as distinct configurations with separate identity providers, secrets, data stores, audit destinations, and credentials. Cross-environment reuse of production secrets is forbidden.
- Environment selection must be explicit and validated at startup. Production mode must disable local auth mocks, local secret stores, sample data, debug endpoints, permissive CORS, and development error traces.
- Provisioning and deployment must use organization-owned infrastructure-as-code/CI/CD with least-privilege, short-lived credentials (OIDC federation to cloud where possible), protected branches, and approval gates for production. The template provides checked configuration examples/adapters, not production credentials or cloud accounts.
- Separate state and data boundaries: tenant/organization identifiers, databases, buckets, queues, and encryption keys must be isolated according to organization policy. Prevent accidental cross-environment data flows and unsafe preview deployments accessing production data.
- Environment promotion should be reproducible and auditable: a reviewed artifact/config version moves through stages with policy checks. Configuration drift and rollback procedures must be documented; rollback must not bypass schema/data migration safety.
- Production deployments must have explicit rollback/incident procedures, migration compatibility checks, and clear ownership. The template must not auto-deploy to production or default to Mainnet.

### Long-term support

- An enterprise template creates an implicit support expectation. Before release, name the maintaining team, supported Node/OS/runtime versions, security-patch and dependency-update cadence, deprecation policy, and compatibility window.
- Define an LTS-style support matrix for the template and its adapters: which versions receive security fixes, how long, how breaking changes are announced, and how users migrate. Follow the repository's release/versioning process where applicable.
- Track upstream identity, secrets, observability, and framework dependencies; provide timely security advisories and a coordinated disclosure path. Unmaintained adapters must be marked deprecated and removed or handed to a named owner.
- Separate template code support from organization infrastructure support and third-party vendor support. StellarForge maintainers do not operate the adopter's IdP, KMS/HSM, SIEM, cloud, or on-call rotation.
- Document an upgrade path and testing matrix across supported environments. A narrow reference template should be maintainable; if support expectations exceed capacity, do not ship it.

### Reusable template versus organization-specific infrastructure

| Capability | Belongs in reusable template | Belongs to adopting organization / external provider |
| --- | --- | --- |
| Application skeleton and contracts | Generic service structure, validated configuration schema, environment guards, adapters/interfaces, reference tests, documentation. | Organization-specific business logic, branding, data models beyond generic patterns, industry policy. |
| Authentication and identity | OIDC/SAML client integration, claim validation, session/revocation handling, local-only mock IdP, role-mapping hooks. | IdP selection and operation, user lifecycle, MFA policy, SCIM source of truth, organizational groups, identity support. |
| Authorization and policy | Server-side enforcement middleware/hooks, permission model interfaces, deny-by-default baseline, policy validation, tests. | Role definitions, approvals, policy content, access reviews, separation-of-duties policy, exception management. |
| Secrets and keys | Secret-provider interface, runtime retrieval pattern, redaction guards, local fake adapter disabled in production, rotation hooks. | Secret manager/HSM/KMS, secret values, key custody, rotation schedule, recovery/break-glass procedures, access policies. |
| Audit logs | Structured event schema, required event coverage, redaction, correlation IDs, delivery adapter/retry/backpressure behavior. | Tamper-evident audit store/SIEM, retention/legal hold, monitoring/alerting, investigation workflow, auditor access. |
| Observability | Structured logging/metrics/tracing interfaces, redaction defaults, bounded fields, health/readiness endpoints. | Telemetry backend, sampling/retention, dashboards, alert routing, on-call, cost and data-residency decisions. |
| Deployment environments | Environment config schema, production safety guards, example IaC/CI integration patterns, promotion/rollback documentation. | Cloud accounts/projects, networks, databases, encryption keys, CI/CD trust policies, approvals, runtime operations. |
| Support and compliance | Documented template support matrix, security update process, upgrade guidance, control mapping suggestions. | Production support/SLA, incident response, business continuity, audits, certifications, legal/privacy obligations, risk acceptance. |

### Maintenance-cost estimate

This is a provisional planning estimate, not a commitment. Assumptions: one narrow reference template with 2–3 adapter interfaces (identity, secrets, telemetry/audit), local mocks, production guards, documentation, and a cross-platform test matrix—not a hosted platform or vendor-specific stack.

| Cost area | Initial estimate | Ongoing estimate | Notes |
| --- | --- | --- | --- |
| Template, config validation, production guards, local adapters | 4–6 engineer-weeks | 0.15–0.25 engineer/year | Scaffolding, startup checks, environment isolation, error/redaction paths. |
| Identity federation adapter and authorization/policy hooks | 4–7 engineer-weeks | 0.2–0.35 engineer/year | OIDC/SAML validation, role mapping, tests, upstream library changes; SCIM/vendor variants add cost. |
| Secrets adapter, redaction, rotation hooks, audit schema/delivery | 3–5 engineer-weeks | 0.15–0.25 engineer/year | Interfaces and tests; real provider variants and HSM/KMS integrations may need community or organization contributions. |
| Observability adapters, test matrix, docs, threat model updates | 2–4 engineer-weeks | 0.1–0.2 engineer/year | Redaction tests, examples, upgrade/support documentation. |
| Security review, release hardening, issue triage | 2–4 engineer-weeks initial review | 0.2–0.4 engineer/year | Independent review recommended; incident/advisory response can spike beyond baseline. |
| **Indicative total** | **15–26 engineer-weeks** | **0.8–1.45 engineer/year** | Plus organization-side IdP/KMS/SIEM/cloud operations and any vendor adapters they require. |

If multiple IdPs, cloud providers, policy engines, or observability vendors are supported in-tree, both initial and ongoing costs grow substantially and require named adapter owners. A smaller documentation-only deliverable would cost far less but would not provide executable secure defaults.

### Demo-only versus production-critical functions

| Function | Demo-only minimum | Production-critical requirement |
| --- | --- | --- |
| Local mock identity provider and test users | Allowed only in local mode with fake identities; startup blocked in production. | Organization IdP federation, claim validation, MFA/session/revocation policy, tenant isolation, identity operations ownership. |
| In-memory or local fake secret store | Allowed with visibly fake values and no network exposure. | External secret manager/HSM/KMS, least-privilege retrieval, rotation/recovery, redaction verification, organization custody. |
| Local audit file/SQLite sink | Allowed for development with synthetic events. | Tamper-evident organization-owned audit store/SIEM, durable delivery/backpressure policy, retention/legal hold, alerting. |
| Static role table / allow-all dev policy | Allowed only in local mode with explicit production refusal. | Server-side deny-by-default authorization, mapped roles, separation of duties, policy change review/audit. |
| Console logging / local metrics | Allowed with fake data and redaction tests. | Redacted structured telemetry to organization backend, bounded cardinality, alerting/on-call, retention. |
| Single local environment file | Allowed with fake local values. | Separate environments, org-owned IaC/CI, short-lived credentials, isolated secrets/data, production approval/rollback. |
| Sample deployment scripts | Allowed with test/local targets and warnings. | Reviewed deployment boundary, environment promotion, least privilege, Mainnet/production approval, incident procedures. |

### Safe failure states

- Identity provider unavailable or signing keys invalid: reject new authentication and privileged sessions; do not fall back to local passwords or accept stale/unverified tokens. Existing sessions follow bounded expiry/revocation policy.
- Secret manager unavailable or rotation in progress: fail closed for actions requiring the secret; do not substitute defaults, cached plaintext from disk, or environment dumps. Surface a sanitized dependency error.
- Audit sink unavailable when durable audit is required: block the protected privileged action and queue only within bounded durable limits; never claim success without required audit evidence.
- Policy engine unavailable or policy invalid: deny protected actions by default. Allow only explicitly documented unaffected reads if organization policy permits, with clear degraded status.
- Authorization source stale/inconsistent after role change: revalidate critical actions at decision time and invalidate cached grants. Revoke sessions/tokens where supported; log the denied action.
- Partial deployment or rollout failure: stop promotion, keep prior stable version serving where possible, verify data migrations are backward-compatible, and surface rollback instructions. Do not auto-rollback across destructive schema changes.
- Cross-tenant access suspicion: deny the request immediately, log correlation/audit evidence without leaking the other tenant's data, isolate affected credentials/tenant, and escalate to organization incident response.
- Telemetry/export failure: keep core service safe with bounded local buffering, avoid unbounded disk/memory growth, and preserve required audit/security signals over lower-priority debug telemetry.
- Production guard misconfiguration (local mock adapter appears in production): refuse startup rather than silently continuing. Operators must correct environment/config explicitly.

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md). Any future implementation must update those documents before release.

| Threat | Mitigation and residual risk |
| --- | --- |
| Broken access control or privilege escalation | Server-side deny-by-default authorization, object/tenant checks, separation of duties, negative tests, role-change audit; authorization bugs remain a primary application risk. |
| Token forgery, replay, issuer mix-up, or redirect hijack | Validate signature/issuer/audience/nonce/state/expiry, strict redirect allowlists, short-lived sessions, revocation; compromised IdP or client remains a dependency. |
| Local mock auth or dev secrets enabled in production | Explicit production guards that refuse startup, no fallback auth, CI/config checks, clear warnings; operator misconfiguration outside detected guards remains possible. |
| Secret leakage through code, logs, diagnostics, telemetry, or build artifacts | References/placeholders only, runtime retrieval, allowlist telemetry fields, redaction tests, secret scanning; memory dumps or compromised runtime still expose secrets. |
| Secret manager/KMS compromise or over-broad access | Least-privilege per-service identities, scoped paths, rotation, access audit, HSM-backed keys; provider compromise and insider misuse remain organizational incidents. |
| Audit tampering, deletion, or missing events | Append-only emission to organization-owned store, restricted app permissions, integrity/correlation, fail-closed privileged actions; destination compromise or misconfigured policies can still lose evidence. |
| Policy bypass or fail-open behavior | Trusted enforcement point, deny by default, policy validation/versioning, unavailable-engine denial, tests for every route/job; policy errors can deny legitimate work or miss novel paths. |
| Cross-tenant data access or leakage | Tenant-scoped queries, authorization on every object/bulk endpoint, isolated stores/keys when required, audit correlation, negative tests; shared infrastructure misconfiguration remains a risk. |
| Telemetry privacy leak, PII exposure, or data residency violation | Minimize/redact by allowlist, bounded fields, organization-owned export/retention, data-flow documentation; traces/logs can still re-identify users through metadata. |
| Environment escape or production data in local/test | Explicit environment config, separate credentials/stores, production startup guards, no prod secrets locally, isolated previews; human process errors remain possible. |
| Supply-chain compromise in identity/secrets/observability dependencies | Minimal dependencies, pinned/locked versions, update cadence, SBOM/provenance, review; upstream compromise can affect all adopters until patched. |
| Denial of service or resource exhaustion | Bounded inputs, rate limits, timeouts, page limits, cardinality/size limits, queue backpressure; external IdP/policy outages can still block access. |
| Support expectation mismatch or unmaintained template | Named owner, LTS matrix, patch cadence, deprecation policy, migration guides; resource constraints or security incidents can exceed capacity. |
| False compliance claims or misunderstood shared responsibility | Explicit documentation that template is not certification; control mapping only as suggestions; organization retains audits, policies, training, and risk acceptance. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, configuration, deployment, or generated project behavior changes. Any future reference must be a separately controlled template and must not alter v1 template contracts or default deployment targets.
- **Maintenance-cost estimate:** See the indicative table above: approximately 15–26 engineer-weeks initial and 0.8–1.45 engineer/year ongoing for a narrow adapter-based reference, excluding organization-side IdP/KMS/SIEM/cloud operations and vendor-specific adapters. A full vendor stack or hosted control plane would cost substantially more and is out of scope.
- **Rollout:** No rollout is authorized. If approved later, begin as an opt-in experimental template with local mocks only in local mode, production startup guards, adapter interfaces, and documentation. Gather adopter feedback on a single supported baseline before adding vendor adapters or broader environment support.
- **Maintenance ownership:** Template maintainers own scaffolding, adapters, tests, and support policy; security maintainers own threat model and security review; a named enterprise support/maintenance owner is required to commit to LTS cadence and triage. The adopting organization owns its IdP, secrets infrastructure, audit store, cloud/CI, telemetry, policy content, compliance, and production support. Unassigned maintainership blocks release.
- **Rollback:** This ADR changes no runtime behavior. Templates can be deprecated for future generation, but generated projects are user-owned. A future template must document version upgrades and backward-compatible migration guidance; deployment rollback and data migration safety belong to organization-owned release procedures. Never claim a template update can roll back organization infrastructure or compliance state.

## Open Questions

These block an implementation proposal:

1. Is a reusable enterprise reference template valuable enough to justify an ongoing maintenance and support commitment, or should StellarForge provide only documentation and adapter contracts?
2. Which exact adapter boundaries are in the first release (for example, one OIDC-compatible identity interface, one secret-manager interface, one audit/telemetry exporter), and which standards/vendors are explicitly out of scope?
3. What is the reference language/framework and deployment assumption, and how can the template remain framework-appropriate without becoming an opinionated platform?
4. Which authorization model and policy representation should the reference demonstrate, and how are roles mapped from IdP groups safely?
5. What minimum audit event set, delivery guarantees, and fail-closed behavior are required when the audit sink is unavailable?
6. What production startup guards and configuration validation are sufficient to prevent local auth/secret mocks from reaching production?
7. How many environments are modeled, how is promotion/approval represented, and what organization-owned IaC/CI integrations are documented?
8. What is the supported LTS window, security-patch SLA/cadence, Node/runtime/OS matrix, deprecation policy, and named owner/team for the template?
9. Who funds or contributes provider-specific adapters and test infrastructure, and what is the policy for unmaintained adapters?
10. How will maintainers clearly communicate shared responsibility and avoid implying compliance certification or production SLA?
11. What telemetry redaction/privacy baseline and data-residency documentation are required before any example exporter is shipped?
12. Which security review, penetration test, and dependency/update process are required before an experimental template is promoted?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope, whether an enterprise reference is approved post-v1, and its supported scope.
- **Architecture maintainers:** own template boundary, adapter contracts, identity/policy integration model, environment separation, and compatibility.
- **Security maintainers:** own threat model updates, authorization/secrets/audit/observability review, production guards, and security release gates.
- **Template maintainers:** own scaffolding, adapter implementations, tests, documentation, and deprecation.
- **Enterprise support/maintenance owner (not yet assigned):** must commit to LTS cadence, triage, security updates, and adopter support boundaries before release.
- **Adopting organization:** owns its identity provider, secret manager/HSM/KMS, audit store/SIEM, cloud/CI/CD, telemetry backend, policy content, access reviews, incident response, compliance audits, and production support.

Maintainers must record their decision in this ADR before opening any implementation issue. Architecture and security review are required because the domain touches authentication, authorization, secrets, audit integrity, production isolation, and long-term support expectations. Unassigned support/maintenance ownership is a blocker to release, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain no enterprise template in v1; if separately approved post-v1, build only a narrow adapter-based reference with server-side authorization/policy hooks, federated identity, external secrets, tamper-evident audit events, redacted observability, strict environment guards, local mocks disabled in production, and a named long-term support owner. This proposal is not accepted until maintainers record their architecture, security, and support-ownership review here.
