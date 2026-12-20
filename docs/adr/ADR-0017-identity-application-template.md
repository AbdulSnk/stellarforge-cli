# ADR-0017: Identity Application Template Research Brief

- **Status:** Proposed — maintainer architecture, security, and privacy review required
- **Date:** 2026-12-20
- **Issue:** #504 (SW-248)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers; privacy/data-protection owner (not yet assigned)
- **Decision scope:** Research and architecture direction only; no identity template, identity provider integration, credential flow, personal-data collection, dependency, or credential is authorized by this ADR

## Problem

Identity template families are explicitly gated post-v1 architecture. The current CLI supports general starter templates and named Stellar CLI identity aliases for deployment; it does not provide an application identity system. A deployment identity alias is a local name for a signing identity used by surrounding Stellar tooling, not a proof of personhood, account ownership, authorization, or recovery authority.

An identity template cannot be made safe by mapping a Stellar address to a user record. Stellar addresses and transaction memos are public, pseudonymous, and linkable; they are not personal data by themselves, but they can become personally identifying when combined with off-chain records. Proof models, account linking, authentication, key custody, recovery, privacy, data minimization, and revocation all determine whether users can be impersonated, locked out, over-correlated, or falsely attested.

This ADR records a decision-ready research brief and recommendation. It does not authorize an identity template, personal-data collection, or use of deployment identities as application identities.

## Constraints

- Preserve the v1 command surface, controlled template set, release process, configuration contract, deployment trust boundary, and existing project contracts.
- Do not add identity code, providers, schemas, dependencies, credentials, network calls, templates, or runtime behavior in this research issue.
- Distinguish on-chain identifiers from personal data. Do not place names, email addresses, phone numbers, government identifiers, documents, birth dates, physical addresses, device identifiers, or other personal data on-chain or in diagnostics.
- Collect no personal data in this research or in any demo derived from it. Use synthetic personas and local fixtures only.
- Treat identity proofs, attestations, credentials, profile metadata, issuer lists, recovery answers, and external provider responses as untrusted input.
- StellarForge must not hold user keys, seed phrases, recovery secrets, or act as an identity provider, wallet, custodian, or KYC authority by generating a project.
- Named Stellar CLI identity aliases remain deployment-only configuration and must not be presented as application login identities, recovery secrets, or proof of control over a user account.
- Any future implementation requires a separate maintainer-approved issue, architecture/security/privacy review, explicit proof-model boundary, and a named privacy/data-protection owner for any personal-data flow.
- Legal and regulatory questions are unresolved. This ADR must not be read as legal, privacy, identity-assurance, or compliance advice.

## Non-goals

- Shipping any identity template, authentication service, wallet, DID method, credential schema, verifiable-credential issuer, SSO provider, or recovery service.
- Treating Stellar addresses, memos, signatures, or deployment identity aliases as personal data, identity proof, or authorization by themselves.
- Providing KYC, AML, sanctions screening, age verification, accreditation, proof-of-personhood, or regulated identity verification.
- Defining a universal identity graph, global identifier, trust framework, or credential registry.
- Collecting, storing, correlating, or displaying real personal data in a generated demo.
- Replacing wallets, identity providers, custodians, verifiable-credential issuers, or legal counsel.
- Adding Mainnet deployment automation or changing the deployment trust boundary.
- Implementing automated account recovery or delegated signer recovery as part of this research.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists "domain-specific payment, identity, marketplace, DAO, RWA, or enterprise template families" as explicitly gated post-v1 architecture.
- The [architecture overview](../architecture/overview.md#mvp-boundaries) and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) keep domain-specific application families out of v1 scope.
- The [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) require untrusted input handling, secret-safe output, bounded resources, and explicit network/deployment boundaries.
- [ADR-0015](ADR-0015-domain-specific-template-family-criteria.md) identifies identity and payment as missing per-family research briefs and defines the shared admission bar for any future domain-specific template family.
- The current [command reference](../reference/commands.md) describes guarded Testnet deployment with a named Stellar CLI identity. That alias is used to select deployment signing behavior; it is not an application account, login credential, or recovery mechanism.
- The current [configuration contract](../reference/configuration.md) and [template generation contract](../reference/template-generation.md) do not define identity proofs, account-linking records, credential schemas, privacy notices, recovery policies, or revocation states.
- Stellar accounts, addresses, signers, memos, and transaction history are public ledger data. They can support key-control proofs but do not establish legal identity, uniqueness, or consent.
- No network access, credentials, deployment, personal-data collection, or product behavior changes are part of this research issue.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No identity template in v1 — current behavior** | Keep identity guidance out of the controlled template set and let teams build bespoke identity integrations. | Lowest privacy, security, and maintenance burden; no implied identity assurance; no personal-data handling by the CLI. | Users repeat account-linking and recovery design; implementations may confuse addresses with identities; less Stellar-specific guidance. |
| **Documentation and reference architecture only (recommended now)** | Publish this ADR with proof-model comparisons, data boundaries, threat model, and review gates, without executable product code. | Reviewable and framework-neutral; separates public key control from personal identity; no runtime attack surface or data collection. | Teams must still design and test identity flows; no reusable validation harness; risk of divergent implementations. |
| **Demo-only identity template with synthetic personas** | Generate a Testnet/local demo with fake users, local fixtures, mock attestations, and no real personal data. | Shows account-linking and revocation mechanics with low blast radius if clearly non-production. | Mock proofs can be mistaken for real assurance; demo recovery shortcuts can be copied into production; requires strict synthetic-data labels. |
| **Non-custodial identity reference template — possible only after separate approval** | Bundle a narrow opt-in reference with signed challenge linking, explicit session/key separation, synthetic data, revocation states, and adapter boundaries for external providers. | Teaches defensible key-control proof and privacy separation while preserving replaceable provider choices. | Significant design, privacy, and security work; integration with real identity providers creates legal and operational obligations. |
| **Custodial KYC/identity platform** | Ship hosted identity verification, custody, recovery, and compliance as a CLI template. | Integrated experience and centralized policy enforcement. | Highest privacy, regulatory, security, and incident-response burden; becomes an identity product rather than a CLI template; strongly rejected for StellarForge. |

## Decision

**Recommendation: keep identity templates out of v1 and ship no identity product, provider integration, or personal-data collection from this research issue. Publish this ADR as the identity-family research and admission brief. If maintainers separately approve a post-v1 implementation, begin with a narrow, opt-in, Testnet/local demo using synthetic personas only, no real personal data, non-custodial key-control proofs, explicit separation between Stellar addresses and application identities, short-lived single-use challenges, documented revocation states, and adapter boundaries for any future external identity provider. Do not treat Stellar CLI deployment aliases as application identities or recovery secrets.**

This recommendation does not approve implementation. Maintainers must first choose the reference boundary, assign owners, and record an architecture/security/privacy decision here. A privacy/data-protection owner must be assigned before any personal-data flow is considered.

### Fit against ADR-0015 Admission Criteria

- **Named owners:** listed below, with privacy/data-protection explicitly unassigned and therefore blocking personal-data work.
- **Demo/production function table:** provided below.
- **Family-specific threat model:** provided in `Security and Privacy Analysis`, focused on impersonation and account recovery.
- **Non-custodial default:** StellarForge holds no keys, recovery secrets, or application identities.
- **Compatibility statement:** no v1 command, template, configuration, or deployment changes are authorized.
- **Maintenance cost and ownership:** estimated below; ownership remains a decision gate.
- **Opt-in rollout:** any future template starts outside the default v1 set with synthetic data and no provider credentials.
- **Rollback/deprecation:** generator removal is possible; already-generated user projects cannot be recalled.

### Identity Proof Models

- **Key-control proof (recommended baseline for demo):** the user signs a short-lived, single-use, domain-separated challenge with a key they control. This proves control of a key at a moment; it does not prove personhood, uniqueness, or ownership of off-chain identity attributes.
- **Account-control proof:** verify authority over a Stellar account by requiring an appropriate signature or transaction-level proof. Exact signer thresholds, multisig, and pre-authorized transactions require a separate reviewed design.
- **External provider proof:** an OIDC/SSO or regulated identity provider may assert an application subject. Any integration is operator-owned, needs provider review and privacy assessment, and must not be bundled with credentials or default trust.
- **Verifiable credential or DID proof:** issuer trust, schema governance, status/revocation, wallet support, privacy, and portability are unresolved. Defer unless a separate ADR defines the method and trust framework.
- **Social or web-of-trust attestation:** useful for experiments but vulnerable to sybil attacks and correlation; not an assurance baseline.
- **Regulated KYC/AML proof:** out of scope. It requires legal ownership, provider due diligence, data protection, retention rules, and user consent.

Proof model selection must state what is proven, who is trusted, what is disclosed, how it can be revoked, and what it does not prove. A public address or signature must never be described as verified human identity.

### On-Chain Identifiers versus Personal Data

| Category | Examples | Boundary |
| --- | --- | --- |
| Public on-chain identifiers | Stellar addresses, account IDs, signer keys, transaction hashes, asset issuers, contract IDs | Pseudonymous and permanently linkable in public ledger data; not proof of personhood and not a safe place for personal attributes. |
| Routing metadata | Memos, reference IDs, proof hashes, commitment values | Public where written on-chain; minimize content and avoid names, emails, phone numbers, document IDs, or deterministic hashes of personal data. |
| Personal data | Names, emails, phone numbers, government IDs, documents, birth dates, physical addresses, IP addresses, device IDs, KYC artifacts | Keep off-chain, access-controlled, purpose-limited, and out of diagnostics. No personal-data collection is authorized by this ADR. |
| Derived correlation data | Linking an address to a login, session, order, support ticket, or device | Can turn pseudonymous ledger data into personal data; require explicit purpose, consent basis, retention, and privacy review before any real use. |

Hashing personal data does not make it anonymous. A deterministic hash of an email or government identifier remains a correlatable identifier. A future design must avoid on-chain profile data, public reversible mappings, and unnecessary address-to-identity links.

### Account Linking and Authentication

- Link a Stellar address or account to an application subject only after an explicit, user-initiated proof of control. Do not infer linking from address shape, profile text, transaction history, or a deployment alias.
- A challenge must bind the application identity, network, purpose, exact address or key, nonce, creation time, expiry, and requested scope. It must be single-use and rejected after expiry or replay.
- The application must separate authentication sessions from signing authority. Logging in must not request a payment signature, broad account delegation, or unlimited token approval.
- Record only the minimum link data needed: a local subject identifier, network, address/key identifier, proof reference, timestamps, and revocation state. Do not store seed phrases, private keys, raw personal documents, or unnecessary signatures.
- Allow explicit unlinking and re-linking. Define whether revoking a session revokes only authentication or also application authorization; do not conflate the two.
- Do not assume one address per user or one user per address. Multi-key accounts, shared accounts, lost keys, and privacy-preserving fresh addresses require explicit policy.
- Authentication UX must show the domain, network, purpose, and expiry of what is being signed. Hidden or opaque signing requests are a security boundary violation.

### Key Custody and Deployment Identity Aliases

- StellarForge must not generate, store, export, recover, or log user seed phrases or private keys.
- Named Stellar CLI identity aliases used by `deploy` remain local deployment configuration. They must not be reused as login identities, application account names, recovery answers, or evidence that a person controls an off-chain identity.
- A future template must keep application keys under user or wallet control and define which component signs authentication challenges, transactions, and administrative actions.
- Any multisig, timelock, signer rotation, or pre-authorized transaction design requires separate review because it changes recovery and impersonation dynamics.
- Generated files must not contain real credentials or example values that look like production secrets.

### Recovery

- Define recovery as a policy decision, not a hidden shortcut. Distinguish lost application sessions, lost signing keys, lost Stellar account authority, lost external provider access, and compromised accounts.
- A demo may include a local reset for synthetic personas only. It must not collect recovery answers, issue real credentials, or demonstrate bypassing another user's proof.
- Production recovery for real accounts requires named ownership, identity proof, separation of duties, tamper-evident audit records, user notification, rate limits, and a documented failure path.
- Social recovery, delegated signers, pre-authorized transactions, and custodial reset can create impersonation paths. Each requires its own threat model, signer-threshold decision, and maintainer approval.
- Recovery must not silently replace a user's identity or transfer account authority. Preserve an auditable chain from request to approval to key/session change.
- If recovery cannot be safely proven, fail closed and require an out-of-band operator process. Do not default to automatic recovery.

### Privacy and Data Minimization

- Demo fixtures must use synthetic personas and fake attributes only. No real or production personal data may be collected, generated from user input, or embedded in templates.
- Define data purpose, retention, access, deletion, and export before any real personal-data field is introduced. Unassigned privacy ownership blocks that work.
- Keep personal data off-chain and out of logs, telemetry, exception messages, and generated artifacts. Redact proof inputs and correlation identifiers where possible.
- Avoid unnecessary correlation across applications, sessions, wallets, and devices. Public addresses are linkable; repeated use increases disclosure.
- Do not publish identity graphs, address books, credential contents, or recovery metadata.
- Any future privacy notice, consent flow, data-subject request process, or transfer assessment is an operator/legal decision, not a CLI template default.

### Revocation

- Model revocation at each layer: application session, account link, signing key or signer authority, external provider session, credential status, and administrative role.
- Revocation must invalidate cached authorization and be checked at authorization time. A frontend-only logout is not revocation.
- On-chain signer changes require confirmed Stellar transactions and explicit authority; off-chain session revocation does not automatically change ledger signers.
- Credential revocation depends on the issuer's status mechanism and cannot be assumed from deleting a local record.
- Preserve a minimal audit record of who revoked what, when, and under which authority. Do not log personal data or raw secrets.
- A compromised key or provider session may require coordinated revocation across multiple layers. Until that is defined, the system must fail closed rather than claim complete revocation.

### Demo-Only versus Production-Critical Functions

| Function | Demo-only minimum | Production-critical requirement |
| --- | --- | --- |
| Synthetic personas and fake profiles | Allowed with local fixtures and explicit labels | Real personal data requires purpose, consent basis, retention, access control, and privacy ownership. |
| Stellar address signing proof | Allowed with Testnet/local synthetic accounts and short-lived challenges | Domain separation, replay protection, expiry, exact scope display, and reviewed signature handling. |
| Mock OIDC or attestation provider | Allowed locally with fake issuers and no credentials | Provider review, issuer trust policy, token validation, privacy assessment, and operator ownership. |
| Deployment identity alias | Allowed only for its existing deployment purpose | Must not be reused as login, identity, or recovery authority. |
| Local reset for synthetic persona | Allowed if clearly labeled and unable to affect other users | Named recovery owner, proof-of-control, separation of duties, notification, rate limits, audit, and fail-closed policy. |
| Local revocation toggle | Allowed as a state demonstration | Authorization-time checks, cache invalidation, signer/credential-specific handling, and audit record. |
| Address-to-profile mapping | Allowed only for synthetic personas | Privacy review, minimization, retention, consent/legal basis, and deletion/export process. |

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md), [trust boundaries](../architecture/trust-boundaries.md), and [security baseline](ADR-0004-security-baseline.md). Any future implementation must update those documents before release.

| Threat | Mitigation and residual risk |
| --- | --- |
| Impersonation through address spoofing or copied profile data | Require explicit signed challenge bound to domain, network, address/key, purpose, nonce, and expiry; still does not prove personhood. |
| Replay of authentication or linking proofs | Single-use nonce, expiry, server-side state, exact scope binding; clock or state failures require fail-closed handling. |
| Confusing deployment aliases with application identity | Document alias as deployment-only; never use it for login, recovery, or attestation; generated docs must repeat the boundary. |
| Malicious or opaque signing request | Show domain, network, purpose, expiry, and exact scope; reject opaque challenges; wallet UI remains a residual trust boundary. |
| Key or seed-phrase disclosure | No CLI-held keys or secrets, redacted diagnostics, no credentials in generated files; surrounding wallet/tooling remains outside CLI control. |
| Account-recovery social engineering | Named owner, strong proof, separation of duties, notification, rate limits, audit, and fail-closed defaults; insider or provider compromise remains residual risk. |
| Unsafe signer recovery or multisig shortcut | Separate ADR, explicit thresholds/timelocks, confirmed ledger state, and coordinated revocation; complex authority can still be misconfigured. |
| Personal-data leakage through memos, logs, profiles, or fixtures | Synthetic data only, minimization, no personal data on-chain, redaction, access control; public addresses can still be correlated with off-chain data. |
| False assurance from KYC, DID, or verifiable credentials | State exactly what each proof model proves and who is trusted; provider/issuer compromise or misstatement remains possible. |
| Revocation gaps and stale authorization | Authorization-time checks, cache invalidation, layered revocation, minimal audit; on-chain and provider revocation can lag. |
| Sybil or web-of-trust manipulation | Do not use social attestations as assurance baseline; separate review for trust framework; Sybil resistance remains unresolved. |
| Supply-chain compromise in future provider adapters | No new dependencies in this research; future adapters require dependency review and least privilege. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, configuration, deployment, or generated project changes. A future identity reference must use a separate controlled template ID and must not alter `new`, `dev`, `test`, `validate`, or `deploy` semantics for existing templates. Deployment identity alias behavior remains unchanged.
- **Maintenance-cost estimate:** Research-only cost is documentation review. A narrow synthetic-data reference would likely require an initial 6–10 engineer-weeks across template, challenge/linking reference, revocation documentation, tests, privacy/security review, and docs, plus roughly 0.5–1.0 engineer-year for dependency, Stellar tooling, provider-adapter, and issue maintenance. Real identity-provider or personal-data support would materially exceed this and requires dedicated privacy/legal/operations staffing. These are provisional ranges, not commitments.
- **Maintenance ownership:** Template maintainers own scaffolding; security maintainers own challenge, signature, key, and revocation review; a named privacy/data-protection owner is required before any personal-data flow. Unassigned ownership blocks implementation.
- **Rollout:** No rollout is authorized. If approved later, start as an opt-in experimental template outside the default v1 set, with synthetic personas, Testnet/local defaults, no provider credentials, and review gates before any real identity or personal-data example.
- **Rollback:** This ADR changes no runtime behavior. A future template can be deprecated or removed from the generator, but generated user projects remain user-owned and cannot be recalled. Rollback must not delete audit records or silently unlink identities; generated projects need their own export/migration note.

## Open Questions

These must be resolved before any implementation proposal:

1. Is an identity reference template valuable enough to justify ongoing security and privacy maintenance, or is documentation plus a validation harness sufficient?
2. What is the supported boundary: challenge/linking reference, frontend-only demo, local stack, or architecture documentation only?
3. Which proof models are allowed, and what exact claim does each model support?
4. Should key-control proof be limited to Testnet/local synthetic accounts in the first reference?
5. How should account linking represent multiple addresses, multiple keys, shared accounts, and unlinking?
6. What session, signature, and authorization scopes are distinct, and how are they displayed before signing?
7. What recovery models are acceptable, and who owns approval and incident response?
8. Which privacy/data-protection owner reviews retention, deletion, export, correlation, and any future personal-data field?
9. Should verifiable credentials or DID methods be deferred to a separate ADR, and if so, which trust framework would be evaluated?
10. How will revocation be checked across sessions, signers, credentials, and external providers?
11. How will generated projects prevent deployment aliases and synthetic personas from being reused as production identities?
12. Which maintainer owns provider-adapter updates, support, and retirement?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope and whether any identity template is approved post-v1.
- **Architecture maintainers:** own template boundary, proof-model scope, account-linking model, key/session separation, and compatibility.
- **Security maintainers:** own threat model updates, challenge/replay review, signature boundaries, recovery abuse, and revocation review.
- **Template maintainers:** own reference implementation and maintenance only after a separate approved implementation issue.
- **Privacy/data-protection owner (not yet assigned):** must own retention, deletion, correlation, consent/legal basis, and privacy review before any personal-data flow.
- **Legal/compliance owner (not yet assigned):** must review KYC, AML, sanctions, regulated identity, and jurisdictional questions before any regulated provider integration.

Maintainers must record their decision in this ADR before opening any implementation issue. Architecture, security, and privacy review are required because the domain combines public identifiers, authentication, key control, recovery abuse, and potential personal-data correlation. Unassigned privacy/data-protection or legal/compliance ownership is a blocker, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain no identity template in v1; publish this ADR as the identity-family research and admission brief; if separately approved post-v1, build only a narrow, opt-in, Testnet/local reference with synthetic personas, no personal-data collection, non-custodial key-control proofs, strict separation from deployment identity aliases, replay-resistant linking, layered revocation, and no default provider or recovery shortcut. This proposal is not accepted until maintainers record their architecture, security, and required privacy/legal review here.
