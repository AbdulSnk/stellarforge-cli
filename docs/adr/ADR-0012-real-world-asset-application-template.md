# ADR-0012: Real-World-Asset Application Template Research Brief

- **Status:** Proposed — maintainer architecture, security, and legal/regulatory review required
- **Date:** 2026-12-19
- **Issue:** #507 (SW-251)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers; legal/regulatory owner and regulated partner/sponsor (not yet assigned)
- **Decision scope:** Research and architecture direction only; no RWA template, asset issuance, custody, or compliance implementation is authorized by this ADR

## Problem

Real-world-asset (RWA) application template families are explicitly post-v1. The current CLI does not ship asset issuance, custody, or RWA lifecycle templates. RWA tokenization is a common Stellar use case because Stellar supports issued assets and smart contracts, but an RWA application is not merely a token with an extra metadata field. It represents claims on off-chain assets and depends on issuers, custodians, transfer agents, auditors, legal agreements, and regulatory regimes.

Technical architecture and legal/regulatory determinations must be kept separate. A template cannot decide whether an asset is a security, who may hold it, which transfer restrictions apply, how records must be retained, or which jurisdiction's law governs. Those are determinations for qualified legal counsel, regulators, and the regulated entities operating the arrangement. Engineering can only provide mechanisms that express, enforce, and audit those determinations with explicit authority, fail-closed behavior, and clear boundaries between on-chain records and off-chain truth.

This ADR records a decision-ready research brief and recommendation. It does not authorize an RWA template or any asset issuance implementation.

## Constraints

- Preserve the v1 command surface, controlled template set, release process, deployment trust boundary, and existing project contracts.
- Do not add RWA code, contracts, dependencies, credentials, network access, templates, or runtime behavior in this research issue.
- Treat asset metadata, issuer configuration, attestations, transfer rules, investor records, and lifecycle events as untrusted input until validated by an authorized source.
- Never place personal data, identity documents, accreditation details, account holdings, or legal agreements on-chain or in routine diagnostics.
- Do not encode legal conclusions as universal technical defaults. Jurisdiction, asset class, investor eligibility, transfer restrictions, custody, tax, and reporting requirements are external determinations.
- Any future implementation requires a separate maintainer-approved issue, architecture/security review, and explicit legal/regulatory and regulated-operator ownership.
- The default must be non-custodial from StellarForge's perspective: the CLI must not hold asset reserves, custody keys, or investor funds.

## Non-goals

- Shipping any RWA template, token contract, issuance platform, custody service, transfer-agent system, or compliance engine.
- Determining whether any asset is a security, commodity, money-market instrument, fund interest, or other regulated product.
- Defining KYC/AML, accreditation, sanctions, tax, data-residency, or record-retention policies for all jurisdictions.
- Replacing legal counsel, regulated custodians, transfer agents, auditors, or regulated market infrastructure.
- Treating a testnet token with mock attestations as production-ready or legally meaningful.
- Changing v1 deployment boundaries or enabling Mainnet automation.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists domain-specific RWA template families as explicitly gated post-v1 architecture.
- The [architecture overview](../architecture/overview.md#mvp-boundaries) and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) keep domain-specific application families outside v1.
- The [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) require explicit authority boundaries, untrusted input validation, bounded resources, secret-safe diagnostics, and no implied production readiness.
- The current controlled templates are starter projects; none defines asset representation choices, issuer/custodian roles, transfer restrictions, attestation freshness, lifecycle events, audit trails, or jurisdiction boundaries.
- Stellar supports issued assets with issuer controls and Soroban smart contracts, but it does not by itself establish legal title, enforce off-chain agreements, perform KYC, or determine regulatory classification.
- The existing project configuration and provenance marker do not carry legal-entity identity, regulated-role assignments, compliance attestations, or custody authority.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No RWA template in v1 — current behavior** | Keep RWA families out of the controlled template set and provide guidance only. | Lowest legal, custody, and security burden; no implied regulatory compliance or asset issuance endorsement. | Teams build bespoke issuance/lifecycle integrations; inconsistent safeguards; Stellar-specific pitfalls repeated. |
| **Architecture research brief and integration blueprint only** | Publish this ADR, role/data-flow models, threat checklist, and questions for counsel/custodians without executable code. | Clearly separates technical mechanisms from legal determinations; no runtime attack surface; framework-neutral. | No reusable validation harness; implementation quality varies; does not reduce integration effort directly. |
| **Testnet-only reference RWA token and lifecycle demo — recommended only after separate approval** | Generate a clearly labeled synthetic-asset demo with pluggable compliance/custody/attestation interfaces, mock identity/attestation providers, and testnet-only defaults. | Demonstrates role separation, lifecycle events, transfer-hook boundaries, and audit logging without real assets or personal data; keeps legal determinations external. | Demo shortcuts may be copied; mock compliance can create false confidence; interface design and invariant tests add maintenance cost; no real-world legal validity. |
| **Permissioned token template with built-in KYC and custody rules** | Bundle token controls, allowlists, identity registry, freeze/seize rules, and issuer admin flows. | More production-like starting point; common RWA feature set. | Encodes jurisdiction-specific legal/policy conclusions as defaults; high risk of regulatory, privacy, and key-compromise failures; issuer admin/seizure powers are dangerous defaults. Strongly rejected for StellarForge. |
| **Full issuance, custody, and compliance platform** | Ship token contracts, custody, investor onboarding, transfer agent, reporting, and admin operations. | Integrated regulated product experience. | Becomes a regulated financial/technology operator with custody, licensing, capital, audit, and incident obligations; outside CLI template scope; rejected. |

## Decision

**Recommendation: keep RWA templates out of v1 and ship no asset issuance, custody, or compliance implementation from this research issue. If maintainers separately approve a post-v1 implementation, limit it to an educational testnet-only synthetic-asset reference and integration blueprint that clearly separates technical mechanisms from legal/regulatory determinations, uses mock attestations and explicit adapter boundaries for identity, custody, and compliance, and has no real-value or production defaults. Any real-world RWA deployment requires qualified legal/regulatory counsel, regulated operating partners, independent assurance, and a separate reviewed implementation.**

The recommendation does not approve implementation. Maintainers must decide whether a synthetic reference is worth the cost and must not accept it as evidence of legal or regulatory readiness.

### Asset representation

- Make representation choices explicit: Stellar issued asset, Soroban token/contract, or a wrapper representing an off-chain claim. Document what the token legally represents (or does not represent), who is the issuer/obligor, and what off-chain records establish title or beneficial ownership.
- Clearly distinguish a token's on-chain identity (asset code, issuer account/contract, network, decimals/units) from the underlying asset's legal identity (ISIN/CUSIP or equivalent, jurisdiction, governing documents, valuation source). Do not invent identifiers or imply that a token identifier proves legal ownership.
- Supports should not assume arbitrary divisibility or fungibility. Define minimum units, rounding, subscription/redemption denomination, accrued interest or distributions, and how fractions are represented without losing value.
- Issuance controls must be explicit: who can mint, burn, freeze, unfreeze, claw back, or seize, under what authority and legal process, and whether those powers are renounced, time-locked, or held by a regulated role. Do not ship silent issuer backdoors as defaults.
- Wrapped or bridged representations require a separate trust model for the bridge/custodian and proof of reserves; a template must not imply that a wrapper is risk-equivalent to the underlying asset.
- Any asset contract or issued asset should have deterministic initialization, authority assignment, and upgrade rules. A single deployer key with permanent admin/upgrade power is not an acceptable default.

### Issuer roles and authority

- Define explicit roles and separation of duties. A minimum model distinguishes: issuer/obligor, token admin, compliance/transfer-restriction operator, custodian, transfer agent/registrar, attestation provider, auditor, and emergency/incident authority. One person or key must not silently hold all roles.
- Map each role to concrete allowed actions, authorization requirements (multisig, timelock, dual control), and audit obligations. Document which roles can freeze or seize assets and what evidence is required before such action.
- Privileged roles must be held by named accountable entities, not template defaults, and must have recovery/rotation procedures. Emergency powers must be time-bounded, logged, and reviewed.
- Initialization must be protected against front-running or uninitialized takeover. Admin transfers/renunciations must be explicit and verifiable.
- Role changes are high-risk lifecycle events: validate caller, target role, delay where appropriate, and emit audit events. Off-chain legal authority can change independently of on-chain roles; define who is responsible for reconciling them.

### Custody

- Separate on-chain representation from off-chain custody. Identify the regulated custodian or qualified custodian holding the underlying asset, the account/control arrangement, segregation, reconciliation frequency, and proof/attestation of reserves.
- StellarForge and its templates must not act as custodian, hold reserve keys, or pool client assets. Any custody integration is an external adapter to a named regulated provider with its own legal agreements, audits, and incident obligations.
- Define authority over custody keys separately from token admin keys and compliance keys. Use HSMs, multisig, dual control, and geographic/organizational separation where the custodian requires it; do not store key material in generated project files or environment defaults.
- Redemption or withdrawal must verify both on-chain token state and off-chain custody/ledger records. If they disagree, halt automated redemption and require reconciliation; never issue or release assets to "repair" a mismatch.
- Custody insolvency, provider failure, or key loss must have an explicit legal/operational contingency owned by the regulated operator. A template cannot guarantee recovery of underlying assets.

### Transfer restrictions and investor eligibility

- Transfer restriction rules are jurisdiction- and asset-specific legal determinations. A reference template may provide hooks/interfaces to express allowlists/denylists, lockups, eligibility credentials, holder caps, and transfer windows, but must not hard-code a universal securities-law rule.
- If transfer restrictions are enforced on-chain, define whether checks happen on every transfer, on mint, or through a contract hook; ensure the chosen mechanism covers peer-to-peer transfers, DEX/contract interactions, and wrappers where required by the legal design.
- Eligibility attestations should minimize on-chain data. Prefer status/credential proofs or registry commitments with an explicit trusted issuer rather than publishing identity documents or personal data on-chain. Public chain data can leak holdings and relationships even when identity is off-chain.
- Denylists, freezes, and forced transfers must follow documented legal process and separation of duties. False positives and due-process/appeal handling need an operational owner.
- Revalidate eligibility on a defined schedule and before restricted actions. Stale or revoked attestations must block restricted transfers where required; define grace periods and fail-closed behavior.

### Attestations and off-chain evidence

- Define every attestation's issuer, subject, schema, issuance time, expiry, revocation mechanism, signature domain, and verification rules. Attestations must be tamper-evident and replay-resistant.
- Distinguish factual attestations (reserve balance, NAV, compliance status, audit completion) from legal conclusions. An oracle or attestor signature proves only that a key signed a statement under a defined process; it does not independently prove truth.
- Proof-of-reserves, audits, and NAV reports need freshness bounds, provider independence, and clear disclosure of methodology and limitations. Stale, missing, or inconsistent attestations must fail closed for affected operations.
- Attestation providers are a trusted dependency and potential single point of failure/collusion. Support multiple providers or manual review for high-value actions where feasible, and define rotation/revocation.
- Never store raw identity documents, bank details, or investor PII in on-chain metadata, logs, or public attestations. Store minimal commitments and keep detailed evidence in access-controlled off-chain systems.

### Lifecycle events

- Model lifecycle events explicitly and idempotently: issuance/subscription, transfer, lockup/vesting, distribution/coupon, valuation/NAV update, freeze/unfreeze, remediation/forced transfer, redemption/maturity, cancellation, and closure. Each event must validate current state, authorized actor, preconditions, and postconditions.
- Events must bind to a unique operation ID and be safe against replay/duplication. A failed or unknown transaction must not advance lifecycle state; reconcile chain and off-chain records before retrying.
- Subscriptions and redemptions must address settlement lag, insufficient reserves, partial fills, payment asset/issuer mismatches, and refunds. Define how pending subscriptions/redemptions are represented and how they are cancelled or reconciled.
- Distributions/interest calculations must specify day-count, record date, ex-date, rounding, currency, and tax-withholding boundary. Do not encode financial calculations without a named product/legal owner and deterministic tests.
- Maturity, redemption, or wind-down must define final supply, reserve release, unclaimed proceeds, and record retention. On-chain finalization cannot erase legal obligations or audit needs.
- Emergency events (freeze, clawback, seizure) need explicit authorization evidence, notification, audit trail, and appeal/legal review. Avoid single-key emergency powers.

### Auditability

- Provide append-only, tamper-evident records of privileged actions, lifecycle transitions, role changes, attestation updates, and transfer-restriction decisions. Records should include actor/role, operation ID, timestamp, prior/next state, and redacted references to evidence.
- On-chain events provide public verifiability but limited privacy; off-chain records provide detail and PII but need access control, integrity, and retention. Define which record is authoritative for which fact and how conflicts are reconciled.
- Audit logs must be queryable by authorized auditors and retained per legal/regulatory requirements. Define retention, legal hold, deletion, and export policies with the legal owner; do not store secrets or unnecessary PII.
- Access to audit data must itself be logged and role-restricted. Separation of duties should prevent an operator from silently altering or deleting the only record of its own privileged action.
- Routine diagnostics must redact identities, balances where sensitive, attestation details, and file paths; support controlled disclosure only through explicit, audited channels.

### Technical architecture versus legal/regulatory determinations

| Topic | Technical architecture can provide | Legal/regulatory determination and external owner must provide |
| --- | --- | --- |
| Asset classification | Token representation, metadata schema, immutable terms hash, transfer hooks. | Whether the asset is a security/commodity/fund interest or other regulated product; applicable exemptions; disclosure obligations. Qualified counsel and, where required, regulator engagement. |
| Issuer/obligor identity | On-chain issuer role, signed terms commitment, role registry, audit events. | Legal entity, binding obligations, prospectus/offering documents, governing law, enforceability, corporate authority. Issuer and counsel. |
| Investor eligibility (KYC/AML/accreditation) | Adapter interface, attestation verification, allowlist/credential status, revocation checks. | Who must be verified, what evidence suffices, sanctions/AML program, privacy notices, data residency, retention. Compliance officer and counsel. |
| Transfer restrictions | Configurable policy hooks, lockups, allowlists, failure modes, audit trail. | Which restrictions apply to which holders/transfers/jurisdictions and how they are enforced; exemptions and reporting. Counsel and compliance owner. |
| Custody and reserves | Non-custodial interfaces, multisig/HSM references, reserve attestation verification, reconciliation states. | Qualified custodian selection, custody agreements, segregation, insurance, insolvency treatment, proof-of-reserves methodology. Regulated custodian and counsel. |
| Attestations/proofs | Signature verification, schema validation, freshness/revocation, trusted-provider configuration. | Required disclosures, auditor independence, valuation standards, liability for inaccurate attestations. Auditor, counsel, and issuer. |
| Lifecycle/distributions | Deterministic state machine, event logs, calculation engine with specified inputs, idempotency. | Tax withholding, record dates, distribution obligations, solvency limits, redemption rights, wind-down duties. Issuer, tax advisor, counsel, transfer agent. |
| Audit/record retention | Append-only logs, access controls, retention tooling, export, integrity checks. | Required records, retention periods, legal hold, auditor access, privacy rights, reporting to regulators. Counsel/compliance and records owner. |
| Market/venue operations | Adapter boundaries, order/transfer integration points, failure states. | Licensing, market conduct, investor solicitation, listing rules, best execution, conflicts of interest. Regulated operator and counsel. |

### External assurance dependencies

Any real-world RWA deployment depends on external parties and evidence that a template cannot substitute for or certify:

- **Qualified legal counsel:** classification, offering/exemption analysis, transfer restrictions, disclosure, custody, and enforceability opinions in each relevant jurisdiction.
- **Regulatory engagement/licensing:** registrations, exemptions, licenses, or approvals required for issuance, custody, trading, or distribution, owned by the regulated operator.
- **Regulated custodian and/or transfer agent:** qualified custody, segregation, recordkeeping, and transfer-agent obligations with independent audits and controls.
- **Independent auditor / attestor:** audits of reserves, financial statements, NAV, or controls under recognized standards, with defined scope and independence.
- **Compliance program owner:** KYC/AML, sanctions screening, transaction monitoring, privacy, complaints, and suspicious-activity reporting as applicable.
- **Security assurance:** independent audit of smart contracts and integration code, key-management review, penetration testing, and incident response.
- **Insurance/capital and contingency arrangements:** as required by the regulated activity and counterparties, including custody failure or operational error coverage where applicable.
- **Tax and accounting advisors:** withholding, reporting, record dates, valuation, and treatment of distributions/redemptions.

Absence of any required external assurance is a blocker to production use, not a task a generated template can resolve.

### Demo-only versus production-critical functions

| Function | Demo-only minimum | Production-critical requirement |
| --- | --- | --- |
| Synthetic test asset and mock trust | Allowed on testnet with clearly fake asset identifiers and no real-world claim. | Explicit asset representation, issuer/obligor legal identity, governing terms, authorized issuance controls, independent legal/security review. |
| Mock KYC/eligibility adapter | Allowed with fake identities and clear "not compliance" labels. | Contracted KYC/AML provider, privacy notice, sanctions screening, eligibility evidence, revocation, retention, audit access, compliance ownership. |
| Mock reserve attestation | Allowed as static fixture, never presented as proof of reserves. | Independent auditor/custodian attestation with freshness, methodology, scope, revocation, conflict handling, and disclosure. |
| Role/admin simulation | Allowed with local test keys and no real value. | Named accountable entities, multisig/HSM/timelock, separation of duties, rotation/recovery, monitoring, audit logging. |
| Transfer restriction hook | Allowed to demonstrate deny paths and audit events. | Legal policy mapping, coverage of all transfer paths, due-process/appeal, fail-closed revocation, operational support. |
| Lifecycle and distribution simulation | Allowed with synthetic dates/amounts and no real obligations. | Audited calculations, legal record dates, reserve/solvency checks, tax/reporting integration, reconciliation, wind-down plan. |
| Local audit log and export | Allowed with synthetic data. | Tamper-evident access-controlled retention, legal hold, auditor access, privacy controls, backup/DR, retention schedule. |
| Testnet deployment scripts | Allowed with testnet-only defaults and warnings. | Separate governed deployment boundary, Mainnet-specific approval, key management, monitoring, incident response, insurance/legal sign-off. |

### Safe failure states

- Stale, missing, revoked, or conflicting attestation: pause the affected transfer/issuance/redemption path, mark `attestation_invalid`, preserve evidence, and require authorized resolution. Do not use the last known-good value indefinitely unless the legal policy explicitly defines a bounded grace period.
- Transfer eligibility/restriction service unavailable or ambiguous: fail closed for restricted transfers; allow only clearly unrestricted operations if legally approved. Never bypass restrictions because a provider timed out.
- Token state and custody/off-chain ledger mismatch: halt automated issuance, redemption, and distributions for affected assets, mark `reconciliation_required`, and require dual-authorized reconciliation. Do not silently mint/burn to close the gap.
- Issuer/admin key loss or compromise: pause privileged actions, activate incident response and key rotation/recovery, preserve logs, notify governed parties as required. A single compromised key must not be able to drain reserves or rewrite records invisibly.
- Legal/regulatory hold or court order: provide an authorized, logged process to freeze or restrict transfers with legal evidence; do not build hidden backdoors for arbitrary seizure without oversight.
- Redemption liquidity or reserve shortfall: stop new redemptions if obligations cannot be met under the governing documents, disclose per legal requirements, and escalate to the issuer/operator. Do not claim redemption success without verified release.
- Data breach involving investor PII: isolate affected stores, preserve evidence, follow incident/privacy notification obligations owned by the operator, rotate credentials. Keep PII out of chain and diagnostics so blast radius is minimized.
- Partial deployment or contract initialization failure: do not expose the asset as active; verify all roles and initialized state before activation, and provide controlled recovery/redeployment per legal/operational plan.

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md). Any future implementation must update those documents and complete legal/regulatory review before release.

| Threat | Mitigation and residual risk |
| --- | --- |
| Unauthorized issuance, burn, freeze, clawback, or seizure | Explicit roles, separation of duties, multisig/HSM/timelock, legal-process evidence, audit events, monitoring; compromised threshold keys and insider abuse remain serious risks. |
| Counterfeit or misrepresented asset / false legal claim | Explicit representation, immutable terms hash, issuer/obligor identity, legal review, disclosure; on-chain records cannot prove off-chain enforceability or truthfulness. |
| Transfer restrictions bypassed via P2P, contracts, wrappers, or DEXs | Design hooks/allowlists across all transfer paths, test contract interactions, verify wrappers, fail closed; chain-level enforcement can conflict with composability and legal exemptions. |
| Stale/false/compromised attestations or reserve proofs | Named trusted providers, freshness/revocation, multiple sources or manual review, independent audit, conflict detection; oracle/provider collusion is residual. |
| Custody provider failure, insolvency, or key loss | Qualified regulated custodian, segregation, independent audits, contractual contingency, multi-party key controls; underlying asset loss/insolvency cannot be undone technically. |
| Holder/investor privacy leakage through public chain or metadata | Minimize on-chain PII, use commitments/status credentials, keep KYC off-chain, restrict metadata, document linkability; public transaction history remains correlatable. |
| Wrongful freeze/seizure or denial of access | Due-process policy, dual control, legal evidence, appeal/review, logged actions, named compliance owner; errors can still harm holders and create legal liability. |
| Lifecycle calculation, rounding, or distribution errors | Deterministic calculations with specified inputs, integer arithmetic, invariant/property tests, independent review, reconciliation before release; legal/tax rules can change. |
| Issuer/admin key compromise or malicious upgrade | No default single-key admin, multisig/timelock, initialization guards, least privilege, monitoring, rotation/recovery, independent review; governance/key compromise can still alter contracts if authority permits. |
| Off-chain database breach exposes investor PII or holdings | Minimize data, encrypt, segregate, role-based access, retention/deletion, audit access, incident response; regulated records may require retention and create breach exposure. |
| Regulatory non-compliance or unenforceable arrangement | Separate technical architecture from legal determinations, require counsel/regulated operator, documented compliance mapping, external assurance; no template can guarantee compliance or legal validity. |
| Jurisdiction/conflict-of-law mismatch | Explicit target jurisdictions and restrictions in legal documentation and configuration review; operations must block unsupported jurisdictions; cross-border transfers remain complex. |
| Denial of service, RPC/indexer outage, or resource exhaustion | Bounded inputs/events, rate limits, timeouts, provider redundancy, clear unavailable states, no automatic release on uncertainty; availability of external providers remains a dependency. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, configuration, deployment, or generated project behavior changes. A future RWA reference must be a separately controlled template and must not alter v1 contracts or imply Mainnet readiness.
- **Maintenance-cost estimate:** Research and ADR review are documentation-only. A testnet synthetic reference with adapter interfaces, lifecycle state machine, mock attestations, invariant tests, and documentation would likely require an initial 10–16 engineer-weeks, plus roughly 0.5–1.0 engineer per year for dependency/Stellar updates, adapter maintenance, security review, and issue triage. Production RWA work is dominated by external assurance and regulated operations—legal opinions, licensing, custodian/transfer-agent integration, independent audits, compliance staffing, and incident/insurance arrangements—and cannot be responsibly estimated as a CLI template cost. Figures are provisional planning ranges, not commitments.
- **Rollout:** No rollout is authorized. If a synthetic reference is approved, keep it opt-in, testnet-only, clearly labeled non-production, and separate from the default template set. Any real-value deployment requires a separate architecture/security/legal review, named regulated operator, and independent assurance.
- **Maintenance ownership:** Template maintainers own scaffolding and tests; security maintainers own threat review and contract/key boundaries; a named legal/regulatory owner and regulated operator/sponsor must own classification, compliance, custody, disclosures, and external assurance before any real-world use. Unassigned ownership blocks implementation.
- **Rollback:** This ADR changes no runtime behavior. Removing or deprecating a template affects only future generation; user-owned generated projects and deployed contracts/assets remain. On-chain issuance, transfers, and legal obligations cannot be silently rolled back. Any future contract migration, freeze, clawback, or wind-down must follow explicit legal and governance procedures with audit trails, not an automatic rollback claim.

## Open Questions

These block an implementation proposal:

1. Is a testnet-only synthetic RWA reference valuable enough to justify maintenance, or is documentation plus external protocol/provider guidance safer?
2. Which concrete asset classes, jurisdictions, and user personas would the reference teach, and which are explicitly out of scope?
3. Which technical mechanisms should the reference demonstrate (issued asset controls, Soroban token with transfer hook, credential registry, attestation verification) without implying universal legal rules?
4. Who are the named legal/regulatory owner, regulated operator/sponsor, and compliance officer required before any real-world or production path is approved?
5. Which external assurance artifacts (legal opinion, regulatory registration/license, custodian audit, reserve attestation, smart-contract audit, insurance) are prerequisites for production and who accepts them?
6. What is the supported off-chain/on-chain data split for identity, eligibility, holdings, and legal agreements, including privacy and retention requirements?
7. What transfer-restriction, freeze, clawback, and seizure powers should the technical interface permit, and what dual-control/legal-process evidence must accompany each?
8. How should attestation freshness, revocation, provider independence, and conflicts be handled for reserves, NAV, and compliance status?
9. Which lifecycle events and calculations can be safely demonstrated with synthetic data, and who owns product/tax/accounting definitions?
10. What is the incident, reconciliation, wind-down, and investor-communication plan if custody, reserves, or on-chain state diverges?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope and whether any RWA research reference is approved post-v1.
- **Architecture maintainers:** own asset representation boundaries, lifecycle/audit interfaces, adapter contracts, and template compatibility.
- **Security maintainers:** own threat model, key/authority boundaries, attestation design, privacy review, and independent security assurance requirements.
- **Template maintainers:** own reference scaffolding, tests, adapter maintenance, and deprecation once assigned.
- **Legal/regulatory owner (not yet assigned):** must own classification, offering/exemption analysis, transfer restrictions, disclosures, privacy, tax/accounting coordination, and record-retention determinations in target jurisdictions.
- **Regulated operator/sponsor (not yet assigned):** must hold required licenses/registrations, engage qualified custodians/transfer agents/auditors, and own compliance, custody, reserves, and investor obligations.
- **External assurance providers (not yet engaged):** qualified counsel, independent auditor/attestation provider, regulated custodian/transfer agent, and smart-contract security auditor as applicable.

Maintainers must record their decision in this ADR before opening any implementation issue. Architecture, security, and legal/regulatory review are required because RWA systems represent off-chain value and create custody, privacy, disclosure, transfer-restriction, and enforceability risk. Unassigned legal/regulatory or regulated-operator ownership is a blocker to implementation, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain no RWA template in v1; if separately approved post-v1, limit work to a testnet-only synthetic reference and integration blueprint that keeps technical mechanisms separate from legal/regulatory determinations, uses external adapters and mock attestations, and has no real-value or production defaults. Any real-world deployment requires named legal/regulatory ownership, a regulated operator, and independent external assurance. This proposal is not accepted until maintainers and required legal/regulatory reviewers record their decision here.
