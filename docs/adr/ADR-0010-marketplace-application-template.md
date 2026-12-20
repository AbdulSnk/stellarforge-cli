# ADR-0010: Marketplace Application Template Research Brief

- **Status:** Proposed — maintainer architecture and security review required
- **Date:** 2026-12-19
- **Issue:** #505 (SW-249)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers; legal/compliance owner (not yet assigned)
- **Decision scope:** Research and architecture direction only; no marketplace template, escrow contract, or transaction workflow is authorized by this ADR

## Problem

Marketplace application template families are explicitly post-v1. The current controlled template set provides starter projects, not a marketplace-specific listing or transaction workflow. A marketplace template is attractive because buying and selling is a common Stellar use case, but a generator cannot safely ship a "marketplace" by supplying only screens and a token transfer. Real marketplaces involve custody of value, irreversible settlement, fraud and abuse, personal data, disputed performance, and legal obligations that vary by asset, jurisdiction, and business model.

The difficult question is not whether a listing can be represented. It is where authority and value sit at every transition: who may create, edit, delist, accept, fund, cancel, deliver, release, refund, freeze, or resolve a listing; what is recorded on-chain versus off-chain; and what the application does when a transaction is ambiguous, a party disappears, or a moderator or operator is compromised. Treating those decisions as demo defaults would create unsafe production behavior.

This ADR records a decision-ready research brief and recommendation. It does not authorize a marketplace template or a live escrow implementation.

## Constraints

- Preserve the v1 command surface, controlled template set, release process, deployment trust boundary, and existing project contracts.
- Do not add marketplace code, contracts, dependencies, credentials, network calls, templates, or runtime behavior in this research issue.
- Treat listing content, offers, asset identifiers, transaction memos, off-chain metadata, evidence, and operator configuration as untrusted input.
- Never place private keys, wallet secrets, personal data, or dispute evidence on-chain or in routine diagnostics.
- A template cannot by itself establish legal custody, licensing, consumer-protection compliance, tax treatment, or marketplace operator obligations.
- Any future implementation requires a separate maintainer-approved issue, architecture/security review, and an explicit supported-asset and settlement boundary.
- The default must be non-custodial from the CLI's perspective: StellarForge must not hold user funds, sign for users, or become a marketplace operator by generating a project.

## Non-goals

- Shipping any marketplace template, Soroban contract, indexer, backend, frontend, or escrow service.
- Supporting arbitrary assets, issuers, networks, or real-money settlement by default.
- Defining a universal fee schedule, dispute policy, moderation rule, or legal framework.
- Replacing wallets, regulated custodians, payment processors, marketplaces, or dispute-resolution providers.
- Treating a testnet demo listing, mock asset, or local postgres row as evidence of production readiness.
- Changing the deployment trust boundary or adding Mainnet deployment automation.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists "domain-specific payment, identity, marketplace, DAO, RWA, or enterprise template families" as explicitly gated post-v1 architecture.
- The [architecture overview](../architecture/overview.md#mvp-boundaries) and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) keep domain-specific application families out of the v1 scope.
- The [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) require untrusted input handling, bounded resources, secret-safe output, and explicit network/deployment boundaries.
- The current controlled templates are starter projects; none establishes a listing state machine, asset allowlist, escrow authority, fee accounting, dispute process, moderation policy, or settlement reconciliation.
- The CLI currently treats generated projects as user-owned files and does not operate a hosted marketplace backend, custody service, or transaction indexer.
- Stellar provides native asset and transaction primitives, but choosing an asset issuer, custody model, wallet flow, indexer, and legal operator remains an application-specific integration decision. A template must not imply that those choices are interchangeable or production-ready.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No marketplace template in v1 — current behavior** | Keep marketplace guidance out of the controlled template set and let teams build bespoke applications. | Lowest security, legal, and maintenance burden; no implied custody or escrow endorsement; no fake production defaults. | Users repeat listing, acceptance, settlement, and dispute plumbing; inconsistent security practices; less guidance for Stellar-specific pitfalls. |
| **Documentation and reference architecture only** | Publish this ADR, threat checklist, state-machine diagrams, and integration guidance without executable product code. | Reviewable and framework-neutral; separates legal/operator decisions from technical scaffolding; no runtime attack surface. | Still requires each team to design and test funds handling; no reusable validation harness; risk of divergent implementations. |
| **Demo-only marketplace template** | Generate a testnet/local demo with mock listings, test assets, simulated fulfillment, and an in-memory or labeled test database. | Demonstrates Stellar payment and listing flows; low blast radius if clearly non-production and network-restricted. | Demo shortcuts can be copied into production; mock assets and simulated delivery hide ambiguity and dispute behavior; needs prominent restrictions and no real-value defaults. |
| **Non-custodial reference marketplace template — recommended only after separate approval** | Bundle a small reference application with explicit wallet signing, on-chain commitment/state anchors, off-chain listing metadata, adapter boundaries for custody and settlement, and a reconciled outbox/inbox. | Teaches a defensible separation of on-chain and off-chain responsibilities; users retain keys; replaceable settlement/indexer adapters; testable state machine. | Significant design, audit, and maintenance work; still not a production marketplace or legal compliance package; indexer reorg/lag and ambiguous transaction handling must be solved. |
| **Full custodial or native escrow marketplace platform** | Ship contracts, backend, custody, dispute admin, and payment operations as one product. | Integrated experience; can enforce platform policies in one place. | Highest custody, regulatory, security, insolvency, and incident-response burden; becomes an operator product rather than a CLI template; strongly rejected for StellarForge. |

## Decision

**Recommendation: keep marketplace templates out of v1 and ship no marketplace product or live escrow implementation from this research issue. If maintainers separately approve a post-v1 implementation, start with a narrow, clearly labeled non-custodial reference application and documentation—not a production escrow or custodial marketplace—with explicit network and asset allowlists, wallet-owned signing, adapter boundaries for settlement/indexing, fail-closed ambiguity handling, and a manual dispute/support path before any automation.**

The recommendation does not approve implementation. Maintainers must first choose whether a reference template is worth its security and maintenance cost, define the supported asset/network boundary, and assign legal/compliance and operator ownership for any dispute or moderation feature.

### Listing lifecycle

- Model listings as an explicit state machine, not boolean flags. At minimum distinguish: `draft`, `published`, `offer_pending`, `reserved`, `funded`, `fulfilled`, `cancelled`, `expired`, `disputed`, and `closed`, with allowed transitions documented and invalid transitions rejected server-side.
- A listing version must be immutable once published. Edits create a new version or require no active offers; otherwise a buyer can accept terms different from those reviewed. Store asset ID, amount, quantity, delivery terms, expiry, fee terms, and dispute policy as structured fields plus bounded descriptive content.
- Expiry and delisting must be evaluated against an explicit clock and state, not only client display. Delisting must not erase obligations for an already funded or disputed trade.
- Listing creation, edits, state transitions, and administrative actions must produce an append-only audit event with actor, prior/next state, correlation ID, and redacted metadata. Audit logs must not contain secrets or unnecessary personal data.
- Deleting content must respect retention obligations for active disputes and financial records; define whether deletion tombstones metadata or removes off-chain blobs while preserving minimal transaction evidence.

### Offer acceptance

- Accepting an offer is a commitment transition, not a UI click alone. Define whether acceptance reserves a listing, creates a payment obligation, or both, and record the exact accepted version and terms.
- Prevent double acceptance and stale acceptance with optimistic concurrency on the listing version and a unique constraint or on-chain nonce/commitment where settlement is on-chain. The first valid, fully funded commitment wins; losing concurrent attempts must fail closed without transferring value.
- Distinguish offer expiry, listing expiry, and payment-window expiry. Use server-observed time for off-chain enforcement and explicit ledger/time bounds for on-chain steps; never rely solely on client clocks.
- Reject partial, over-funded, wrong-asset, wrong-issuer, wrong-network, and replayed payments unless an explicitly designed and tested partial-fill/refund flow exists. Memo or transaction-hash matching is an idempotency aid, not proof of delivery or payer intent.
- If terms, price, fees, or asset issuer change between review and acceptance, invalidate the approval and require re-review.

### Escrow boundaries

- StellarForge itself must not hold keys, act as escrow agent, or operate a pooled wallet. If a template references escrow, the template must call an external, explicitly identified escrow/custody contract or provider rather than silently creating custodial behavior.
- Document whether funds move directly between parties, are held by a smart contract, or are held by a regulated/licensed third party. For each model, name who can release, refund, freeze, or seize funds, which keys or quorum control that authority, and what happens on key loss.
- The default reference direction should be non-custodial wallet signing with no template-held secrets. Any native contract escrow requires a separate audited design covering reentrancy, authorization, token behavior, fee-on-transfer or unusual asset semantics, rounding, and upgrade authority.
- Do not assume every Stellar asset behaves like a simple fungible token. Validate asset code, issuer, network passphrase, decimals/amount representation, authorization requirements, and clawback/freeze behavior where relevant.
- Escrow release must be tied to an explicit, auditable fulfillment condition. "Marked delivered" and "buyer clicked received" are different proofs; if the condition is subjective, route to dispute handling rather than auto-release.

### Fees

- Fee terms must be shown before commitment and recorded with the accepted listing version. Specify payer, recipient, asset, basis points or fixed amount, rounding rule, minimum/maximum, and whether fees are deducted from settlement or collected separately.
- Fee arithmetic must use integer smallest-unit amounts, reject overflow/negative/ambiguous rounding, and reconcile platform fees against settlement transactions. Changing fee configuration must not alter existing funded trades.
- Fee recipient keys and treasury operations are production-critical. A template must not embed a maintainer or example treasury address as a real default; placeholders must be visibly invalid or testnet-only.
- Refunds and disputes must define whether fees are refunded, retained, split, or separately claimed. A fee refund that depends on operator discretion must be documented as such.

### Dispute handling

- Provide a safe manual path before automation: pause release, preserve evidence, notify parties, and require an authorized human or external arbitration provider to resolve. Automated resolution is allowed only for objectively verifiable conditions.
- Treat evidence as sensitive untrusted content. Encrypt or restrict access, bound uploads and types, strip active content, separate storage from public listing data, log access, and define retention/deletion. Never publish dispute evidence on-chain or in diagnostics.
- Name the adjudicator, conflict-of-interest policy, appeal path, timeouts, and default outcome if a party or adjudicator becomes unavailable. An unavailable adjudicator must not cause silent auto-release to the other party.
- A dispute resolution must be idempotent and auditable: record the decision, covered transaction(s), refund/release split, fee treatment, and operator identity. The application must not claim completion if the settlement transaction failed or is ambiguous.
- No template should grant a unilateral operator power to seize user funds unless that power is explicit in the product contract, disclosed before funding, and legally reviewed.

### Moderation

- Separate listing/content moderation from payment settlement. Removing a listing must stop new offers but must not erase funded obligations or create a second source of truth for balances.
- Define prohibited-content policy, reporting channel, appeal, emergency takedown, and who may act. Moderation decisions should be logged with reviewer identity and reason codes while minimizing stored personal data.
- Moderation must fail safe: if a moderation service is unavailable, new publication can be held for review while existing funded trades retain their documented cancellation/dispute path.
- Do not build covert surveillance or blockchain-analysis surveillance into the template. Any sanctions, KYC, or transaction-screening integration is an operator/compliance decision with its own provider, retention, and privacy review.

### Payment settlement

- Support explicit network and asset allowlists. Default examples must use testnet and unmistakably labeled test assets; Mainnet deployment is out of scope and requires a separate boundary decision.
- Settlement handling must be idempotent and reconcilable. Persist intent before submission, track submitted transaction hashes, and reconcile against ledger/indexer state. A timeout or RPC error is `unknown`, not `failed` or `succeeded`.
- Define finality expectations, ledger bounds, fee-bump or sponsored-fee behavior, sequence-number management, and who pays transaction fees. A template must not share a single operator signing key across users.
- On-chain data should be minimized: commitments, amounts/asset identifiers, state, hashes of agreed terms, or nullifiers as required. Raw names, addresses, delivery details, messages, and dispute evidence stay off-chain unless a reviewed privacy model says otherwise.
- If an off-chain database and on-chain state disagree, stop automated transitions, show an explicit reconciliation state, and preserve evidence. Never "repair" balances by guessing.

### On-chain and off-chain data responsibilities

| Data or action | Preferred location | Responsibility and privacy boundary |
| --- | --- | --- |
| Listing title, description, images, search index | Off-chain | Untrusted user content; bounded, moderated, access-controlled, not treated as proof of asset ownership. |
| Listing price, asset, issuer, quantity, expiry, accepted version hash | Off-chain canonical record; minimal commitment on-chain where settlement requires it | Must reconcile with settlement transaction; no personal data needed on-chain. |
| Wallet addresses and signatures | Wallet/client edge and settlement layer | Pseudonymous but linkable; minimize correlation and avoid exposing address books or analytics publicly. |
| Delivery details, messages, dispute evidence, KYC data | Off-chain, access-controlled, encrypted where appropriate | Never on-chain, never in logs, minimize retention and define deletion/legal hold. |
| Funds custody | User wallet or explicitly chosen external escrow/custodian | Not held by CLI/template maintainers; authority and recovery are explicit integration decisions. |
| Payment/settlement transaction | Stellar ledger via user/wallet or declared adapter | Idempotent intent, reconciliation, and ambiguity handling required before state advances. |
| Moderation and audit events | Off-chain append-only store | Actor, reason, timestamp, redacted metadata; restrict access and retention. |

### Demo-only versus production-critical functions

| Function | Demo-only minimum | Production-critical requirement |
| --- | --- | --- |
| Listing CRUD and sample images | Allowed with mock data and testnet-only labeling | Input validation, moderation workflow, immutable published versions, abuse handling, accessibility. |
| Test asset and seeded wallet | Allowed on testnet/local, never pre-funded with real value | Explicit network/issuer allowlist, wallet-owned signing, no embedded real treasury keys. |
| Simulated payment status | Allowed if clearly labeled and cannot advance real settlement | Idempotent settlement, ledger reconciliation, unknown-state handling, refunds, fee accounting. |
| Mock fulfillment toggle | Allowed only as a non-production teaching example | Evidence policy, release conditions, dispute route, audit trail, no auto-release on unverifiable claims. |
| Static happy-path dispute button | Allowed as UI demonstration | Named adjudicator, evidence confidentiality, timeouts, appeal, reconciliation, legal review. |
| Local fixture moderation queue | Allowed with test accounts | Authenticated reviewer roles, separation of duties, audit log, emergency takedown, appeal process. |
| Local database and fake indexer | Allowed with no real personal data | Backup/restore, migrations, access control, retention, monitoring, tenant-safe queries, reorg/lag handling. |

### Safe failure states

- Unknown transaction outcome, indexer lag, or database/settlement mismatch: mark `reconciliation_required`, block release and new transitions for the affected trade, and permit retry/reconciliation only after state is verified.
- Double acceptance or conflicting funding: accept at most one valid commitment; mark losers `cancelled_conflict` or refund per a deterministic documented rule, never both fulfilled.
- Payment received for wrong asset, issuer, network, amount, or expired terms: do not mark paid; quarantine for explicit refund/manual handling and preserve transaction evidence.
- Dispute opened after a release race: freeze further automated actions, record the state at detection time, and require adjudicated reconciliation; do not reverse by silently debiting an unrelated account.
- Moderation unavailable: hold new publication for review; existing funded transactions remain in their state with a documented pause/dispute path.
- Operator or adjudicator key compromise: pause privileged actions, rotate credentials, preserve logs, disclose per incident policy, and require multi-party recovery. No template default should have a single all-powerful operator key.
- Storage full or partially failed write: stop accepting transitions that require durable evidence, avoid deleting existing records, and surface a recoverable error rather than a success response.

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md). Any future implementation must update those documents before release.

| Threat | Mitigation and residual risk |
| --- | --- |
| Fake, counterfeit, or unexpected asset/issuer | Allowlist network and asset issuers; display issuer and asset clearly; validate on-chain asset authorization behavior; fraud reporting and delisting cannot recover funds already sent to a malicious counterparty. |
| Double acceptance, replay, or nonce reuse | Versioned listing terms, unique constraints/nonces, wallet signatures bound to domain/network/expiry, idempotent settlement records; cross-system races remain a reconciliation problem. |
| Escrow or operator key compromise | Non-custodial default, no embedded treasury keys, separation of duties, multisig/timelocks for any privileged contract action, rotation and monitoring; a compromised external custodian remains an operator incident. |
| Dispute evidence leaks personal data or malware | Access control, encryption, type/size limits, content disarmament or safe download handling, separate storage, retention policy, no evidence in logs; incident response must cover accidental disclosure. |
| Marketplace used for fraud, stolen goods, or prohibited content | Clear policy, reporting, moderation queue, takedown, appeal, and law-enforcement process; moderation cannot reliably prevent all off-platform fraud. |
| Malicious listing or message content attacks operators/buyers | Treat all content as untrusted, escape output, sanitize rich content, avoid automatic link previews fetching internal URLs, enforce CSP and upload limits. |
| Fee manipulation or rounding theft | Immutable accepted fee terms, integer arithmetic, capped/validated fees, transparent recipient, reconciliation tests, independent review of contract and ledger code. |
| Transaction ambiguity wrongly releases funds or duplicates refunds | Persist intent, reconcile ledger state, distinguish unknown/failed/succeeded, idempotent actions, block on mismatch, human recovery path; chain or provider failures can delay resolution. |
| Sybil review manipulation or moderator capture | Rate limits, identity/account controls proportional to risk, separation of moderation and payments, audit logs, appeal, transparency reports; decentralized or paid review still has capture risk. |
| Off-chain database breach exposes users and trades | Minimize PII, encrypt sensitive fields, separate evidence storage, least-privilege access, retention/deletion, audit access, key rotation; wallet addresses remain linkable. |
| Denial of service through huge listings, uploads, or event floods | Bounded sizes/counts/depth, pagination, upload limits, rate limits, queue backpressure, timeouts, resource quotas; availability of external indexer/settlement providers remains a dependency. |
| Template defaults copied directly into production | Label test networks, mock assets, and in-memory storage clearly; refuse unsafe production config; provide checklist and prominently mark demo-only functions; users can still remove safeguards. |
| Sanctions/KYC scope creep or illegal surveillance | Keep compliance integrations pluggable and operator-owned; document data flows and legal basis; require privacy/legal review before enabling identity or transaction surveillance. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, configuration, deployment, or generated project changes. A future marketplace reference template must be a separate controlled template ID and must not alter `new`, `dev`, `test`, or `deploy` semantics for existing templates.
- **Maintenance-cost estimate:** Research-only cost is documentation review. A narrow non-custodial reference implementation would likely require an initial 8–14 engineer-weeks across template, frontend/backend reference, settlement adapter, tests, threat review, and documentation, plus roughly 0.5–1.0 engineer per year for dependency/security updates, Stellar protocol changes, wallet/indexer adapter maintenance, and issue triage. A full escrow/custodial marketplace would materially exceed that and requires specialist security, legal, and operations staffing; these are provisional planning ranges, not commitments.
- **Rollout:** No rollout is authorized. If approved later, begin as an opt-in experimental template outside the default v1 set, with testnet-only defaults, clear non-production warnings, and a review gate before any Mainnet example.
- **Maintenance ownership:** Template maintainers own scaffolding and adapters; security maintainers own threat review and secrets/key handling; a named legal/compliance owner is required before any dispute, moderation, or custody feature ships. Unassigned ownership blocks implementation.
- **Rollback:** This ADR changes no runtime behavior. A future template can be deprecated or removed from the generator, but already generated user projects remain user-owned and cannot be forcibly recalled. Settlement and off-chain records need their own migration/export/retention plan; rollback must never silently reverse on-chain transfers or delete dispute evidence.

## Open Questions

These must be resolved before any implementation proposal:

1. Is a reference marketplace template valuable enough to justify ongoing security maintenance, or is documentation and a small validation library/harness sufficient?
2. What is the supported template boundary: a UI-only non-custodial frontend against an external backend, a full local reference stack, or only architecture documentation?
3. Which network(s) and asset classes are in scope, and how are issuer identity, authorization, clawback, and frozen assets presented to users?
4. Should the reference support direct peer-to-peer settlement, external contract escrow, or pluggable custody, and who owns any deployed escrow contract?
5. Who is the named operator/legal entity for moderation, dispute resolution, sanctions/KYC, tax, and consumer protection, and in which jurisdictions?
6. What is the minimum production dispute policy, adjudicator independence, appeal path, and evidence retention/deletion rule?
7. What operational proof of reconciliation is required before a trade can be shown as complete or refunded?
8. How will the template prevent demo shortcuts, test assets, and placeholder keys from being promoted to production without review?
9. What accessibility, localization, and content-safety requirements apply to listing and messaging surfaces?
10. Which maintainer owns template support, wallet/indexer adapter updates, and retirement, and what support commitment is acceptable?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope and whether any marketplace template is approved post-v1.
- **Architecture maintainers:** own template boundary, state-machine contract, on-chain/off-chain split, and template compatibility.
- **Security maintainers:** own threat model updates, wallet/key boundaries, settlement ambiguity, evidence handling, and security review.
- **Template maintainers:** own template authoring, adapter maintenance, and deprecation commitments once assigned.
- **Legal/compliance owner (not yet assigned):** must review and own marketplace operator, custody, moderation, dispute, privacy, consumer-protection, sanctions/KYC, and tax determinations before any real-value or production workflow is approved.
- **Operations/support owner (not yet assigned):** must define incident response, dispute staffing, reconciliation support, and service expectations before any hosted component is proposed.

Maintainers must record their decision in this ADR before opening any implementation issue. Architecture and security review are required because the domain combines value transfer, irreversible settlement, third-party content, personal data, and potential custody. Unassigned legal/compliance, operator, or support ownership is a blocker to implementation, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain no marketplace template in v1; if separately approved post-v1, build only a narrow, explicitly labeled non-custodial reference application with adapter boundaries and fail-closed reconciliation, never a custodial or live escrow product bundled by default. This proposal is not accepted until maintainers record their architecture, security, and any required legal/compliance review here.
