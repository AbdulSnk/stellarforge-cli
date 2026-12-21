# ADR-0016: Payment Application Template Research Brief

- **Status:** Proposed — maintainer architecture, security, and legal/compliance review required
- **Date:** 2026-12-20
- **Issue:** #503 (SW-247)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers; legal/compliance owner (not yet assigned)
- **Decision scope:** Research and architecture direction only; no payment template, dependency, credential, network call, or live funds flow is authorized by this ADR

## Problem

Payment template families are explicitly gated post-v1 architecture, and the current controlled template set contains general starter projects only. A payment application cannot be made safe by adding a transfer screen and a Stellar SDK call. The hard questions are which network and asset are being moved, who signs, how a payment intent is identified across retries, when a submitted transaction becomes a settled payment, who pays fees, what happens when the ledger and application disagree, and where the fraud and compliance boundary sits.

A generator that omits those decisions would produce a demo that looks production-ready while leaving unresolved custody, reconciliation, and legal obligations. This ADR records a decision-ready research brief and recommendation. It does not authorize a payment template or live payment flow.

## Constraints

- Preserve the v1 command surface, controlled template set, release process, configuration contract, deployment trust boundary, and existing project contracts.
- Do not add payment code, contracts, dependencies, credentials, network calls, templates, or runtime behavior in this research issue.
- Use synthetic/demo data only. Do not use live funds, real customer data, real issuer assets, Mainnet assets, or production credentials in any future demo derived from this research.
- Treat payment requests, destinations, memos, asset identifiers, issuer addresses, amounts, RPC responses, and operator configuration as untrusted input.
- Never place private keys, seed phrases, secrets, personal data, or unnecessary transaction metadata in generated files, logs, diagnostics, or on-chain data.
- StellarForge must not hold funds, sign for users, act as a payment processor, or become the operator of a payment service by generating a project.
- Any future implementation requires a separate maintainer-approved issue, architecture/security review, defined asset and network boundary, and a named legal/compliance owner for any real-value use.
- Legal and regulatory questions are unresolved. This ADR must not be read as legal, tax, AML/KYC, sanctions, licensing, or compliance advice.

## Non-goals

- Shipping any payment template, frontend, backend, indexer, payment API, wallet, contract, or settlement service.
- Supporting arbitrary assets, issuers, networks, currencies, payment rails, or real-money settlement by default.
- Providing regulated money transmission, custodial wallet, payment processor, remittance, or stablecoin issuance functionality.
- Defining a universal fee schedule, refund policy, dispute process, or compliance framework.
- Replacing wallets, regulated custodians, payment processors, banks, issuers, or legal counsel.
- Treating a testnet transfer, mock asset, or synthetic ledger entry as evidence of production readiness.
- Adding Mainnet deployment automation or changing the deployment trust boundary.
- Implementing recurring payments, escrow, marketplaces, payroll, or mass payouts as part of this research.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists "domain-specific payment, identity, marketplace, DAO, RWA, or enterprise template families" as explicitly gated post-v1 architecture.
- The [architecture overview](../architecture/overview.md#mvp-boundaries) and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) keep domain-specific application families out of v1 scope.
- The [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) require untrusted input handling, bounded resources, secret-safe output, and explicit network/deployment boundaries.
- [ADR-0015](ADR-0015-domain-specific-template-family-criteria.md) identifies payment and identity as missing per-family research briefs and defines the shared admission bar for any future domain-specific template family.
- The current [command reference](../reference/commands.md) provides general project generation, development, testing, validation, and guarded Testnet deployment; it does not define a payment intent, settlement, reconciliation, or refund workflow.
- The current [configuration contract](../reference/configuration.md) and [template generation contract](../reference/template-generation.md) describe general project configuration and generated files; they do not establish asset allowlists, issuer trust, idempotency keys, fee policy, or payment state machines.
- Stellar provides account, asset, transaction, and memo primitives, but asset issuance, trust, custody, wallet signing, fee sponsorship, indexer choice, reconciliation, and legal operator responsibility remain application-specific decisions.
- No network access, credentials, deployment, or product behavior changes are part of this research issue.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No payment template in v1 — current behavior** | Keep payment guidance out of the controlled template set and let teams build bespoke applications. | Lowest security, legal, and maintenance burden; no implied settlement endorsement; no fake production defaults. | Users repeat payment plumbing and may implement idempotency, reconciliation, and asset validation inconsistently; less Stellar-specific guidance. |
| **Documentation and reference architecture only (recommended now)** | Publish this ADR with flow models, state machines, data boundaries, and review gates, without executable product code. | Reviewable and framework-neutral; separates unresolved legal decisions from technical scaffolding; no runtime attack surface. | Each team must still design and test money movement; no reusable validation harness; risk of divergent implementations. |
| **Demo-only payment template** | Generate a Testnet/local demo with synthetic accounts, test assets, simulated merchants, and labeled mock settlement. | Demonstrates Stellar payment mechanics with low blast radius if clearly non-production and network-restricted. | Demo shortcuts can be copied into production; mock status can teach false assumptions about finality; requires prominent restrictions and no real-value defaults. |
| **Non-custodial payment reference template — possible only after separate approval** | Bundle a narrow, opt-in reference application with wallet-owned signing, exact asset/network allowlists, idempotent intents, reconciliation, fee limits, and explicit failure states. | Teaches defensible payment mechanics while preserving user custody and replaceable wallet/indexer adapters. | Significant design, audit, and maintenance work; still not a regulated payment product; Mainnet, real assets, and production operations require separate ownership and review. |
| **Custodial or full payment-processor platform** | Ship hosted custody, settlement orchestration, compliance tooling, and operations as a CLI template. | Integrated experience and centralized policy enforcement. | Highest custody, regulatory, security, insolvency, and incident-response burden; becomes a financial product rather than a CLI template; strongly rejected for StellarForge. |

## Decision

**Recommendation: keep payment templates out of v1 and ship no payment product or live funds flow from this research issue. Publish this ADR as the reference architecture and admission bar. If maintainers separately approve a post-v1 implementation, begin with a narrow, opt-in, clearly labeled Testnet/local demo using synthetic data only, non-custodial wallet signing, exact asset/network allowlists, idempotent payment intents, fee caps, explicit reconciliation states, and fail-closed handling of ambiguous outcomes. Do not authorize Mainnet, real assets, live funds, or production settlement defaults.**

This recommendation does not approve implementation. Maintainers must first choose the reference boundary, assign owners, and record an architecture/security decision here. A legal/compliance owner must be assigned before any real-value or regulated workflow is considered.

### Fit against ADR-0015 Admission Criteria

- **Named owners:** listed below, with legal/compliance explicitly unassigned and therefore blocking real-value work.
- **Demo/production function table:** provided below.
- **Family-specific threat model:** provided in `Security and Privacy Analysis`.
- **Non-custodial default:** StellarForge holds no funds and signs no transactions.
- **Compatibility statement:** no v1 command, template, configuration, or deployment changes are authorized.
- **Maintenance cost and ownership:** estimated below; ownership remains a decision gate.
- **Opt-in rollout:** any future template starts outside the default v1 set with Testnet/local defaults.
- **Rollback/deprecation:** generator removal is possible; already-generated user projects cannot be recalled.

### Payment Flows

- Model a payment as an explicit application intent before any transaction is built. Minimum lifecycle: `draft`, `validated`, `awaiting_signature`, `submitted`, `pending_confirmation`, `confirmed`, `failed_terminal`, `unknown_reconciliation_required`, `refund_requested`, `refunded`, and `cancelled`.
- A transfer request must bind the payer, destination, asset, amount, network, memo policy, fee payer, and idempotency key. Changing any of those fields creates a new intent rather than mutating one already submitted.
- Direct payment, refund, and payout are distinct flows with distinct authority. A refund must reference the original confirmed payment and must not be inferred from a failed or unknown transaction.
- Recurring, scheduled, batched, marketplace escrow, and mass-payout flows require their own review because they add authorization, replay, partial-failure, and reconciliation complexity.
- Business fulfillment and ledger settlement are separate states. A confirmed Stellar transaction is not proof that goods, services, or off-chain entitlements were delivered.

### Asset and Network Selection

- The network must be selected by exact passphrase and validated against an allowlist. Demo defaults must be Testnet or local only; Mainnet and Futurenet must be rejected unless separately approved.
- An issued asset must be identified by both code and issuer account, never by code alone. Native XLM and issued assets are separate cases with different balance and trustline behavior.
- A demo allowlist must contain only unmistakably synthetic test assets. It must not imply endorsement of an issuer, asset quality, redeemability, or regulatory status.
- Validate asset precision, minimum amount, maximum amount, trustline state, authorization requirements, clawback/freeze behavior where relevant, and destination account existence.
- Do not enable arbitrary path payments, multi-hop swaps, anonymous asset discovery, or user-supplied issuer allowlist expansion by default.
- Destination and memo semantics must be explicit. A memo is routing metadata, not a secret, proof of identity, or sole basis for crediting an account.

### Transaction Idempotency and Replay Control

- Generate a stable idempotency key for each payment intent and persist the intent before signing or submission. Use a unique constraint so concurrent or repeated requests return the existing intent rather than creating a second transfer.
- Do not assume a retry has the same transaction hash. Sequence number, fee, time bounds, or operation changes produce a different envelope; blind resubmission can duplicate payment.
- Record the submitted transaction hash, envelope classification, network, and signed-at time without recording secrets. Treat the hash as evidence for reconciliation, not as the idempotency key by itself.
- Retry only after checking local intent state and external ledger state. If state remains unknown, return `unknown_reconciliation_required` rather than creating a new payment.
- Bind signatures to domain, network, intent, amount, asset, destination, expiry, and idempotency key where the chosen signing protocol supports it. Never ask a user to sign opaque data for payment convenience.
- Sequence-number management must be single-owner and auditable. Shared signing keys or concurrent submitters require a separately reviewed design.

### Confirmation and Reconciliation

- Distinguish `submitted`, `included in a ledger`, `successful transaction result`, and `application-confirmed`. An RPC/Horizon acceptance response is not final settlement.
- Reconcile transaction hashes and result codes against a configured Stellar service. Parse and classify transaction and operation results; do not treat every HTTP success as payment success.
- Define a finality threshold and handling for service lag, outages, partial responses, ledger forks, or mismatched local and external state.
- If the ledger says success and the application record is missing or inconsistent, create a reconciliation task and preserve evidence. If the ledger says failure, mark `failed_terminal` only after the result is unambiguous.
- Unknown outcomes must remain non-crediting and non-refunding until reconciled. Do not silently repair balances by guessing.
- Any future indexer integration is an adapter, not an implicit trust boundary change. It requires failure-mode documentation, lag detection, and a manual reconciliation path.

### Fees

- Define who pays the base fee, any resource fees, and any fee bump; never assume the recipient or StellarForge pays.
- Expose maximum fee and expiry before signing. Use integer smallest-unit arithmetic for amounts and fees, reject overflow, and display the exact amount the user authorizes.
- Fee sponsorship and fee bump are separate flows requiring explicit opt-in, authority checks, and audit records. A fee bump must not create a second payment intent.
- Simulated fee estimates are allowed in demos only when labeled as estimates. Production fee policy remains an unresolved operator decision.

### Safe Failure States

| Condition | Required state or action |
| --- | --- |
| Invalid asset, issuer, amount, network, destination, or memo policy | Reject before signing; no transaction is created. |
| User cancels or signing fails | `cancelled`; preserve a redacted audit event only. |
| Submission times out or RPC returns an ambiguous result | `unknown_reconciliation_required`; do not resubmit blindly. |
| Transaction fails on-ledger with a terminal result code | `failed_terminal` after reconciliation; expose a safe reason code. |
| Duplicate request with the same idempotency key | Return the original intent state; do not create a transfer. |
| Insufficient balance, missing trustline, authorization failure, freeze, or clawback-related failure | Fail closed with a redacted, user-safe explanation; never retry automatically without explicit policy. |
| Sequence conflict | Pause the signing path, reconcile account state, and require a fresh intent; do not race another submitter. |
| Ledger and application state disagree | Block fulfillment and refunds; open a reconciliation task with preserved evidence. |
| Refund request for a non-confirmed or unknown payment | Reject or hold for manual review; do not infer reversibility. |

### Fraud and Compliance Boundaries

- Demo data must be synthetic: test accounts, test assets, fake merchants, and non-real payment descriptions. No live customer, issuer, treasury, or recipient data may be collected or displayed as a demo fixture.
- Show the exact network, asset code and issuer, amount, destination, memo, fee, and expiry before signing. Make Testnet/local status visually unmistakable.
- Do not present a test asset as money, a testnet balance as value, a successful transaction as compliance, or a generated template as audited.
- Fraud controls that depend on identity, sanctions screening, AML/KYC, transaction monitoring, or risk scoring are not part of this reference design. They require a named operator, legal basis, provider review, privacy assessment, and separate approval.
- No template should include covert surveillance, address-book harvesting, or analytics that correlate users with on-chain activity.
- Any payments involving real value require named legal/compliance ownership before design work begins. Unresolved questions include licensing, money transmission, payment-services regulation, sanctions, AML/KYC, tax, consumer protection, issuer terms, refund obligations, recordkeeping, and custody status.

### Demo-Only versus Production-Critical Functions

| Function | Demo-only minimum | Production-critical requirement |
| --- | --- | --- |
| Synthetic accounts, assets, and merchants | Allowed on Testnet/local with explicit labels | Replace with reviewed asset issuer, network, and operator decisions; no demo fixtures. |
| Direct test payment | Allowed with user-owned Testnet keys and fee caps | Exact asset/network allowlist, wallet signing, idempotency, reconciliation, and audit trail. |
| Simulated transaction status | Allowed if clearly labeled and cannot credit real value | Ledger result parsing, finality policy, unknown-state handling, and reconciliation evidence. |
| Mock refund button | Allowed as a state transition on synthetic data | Linked refund intent, authority checks, reconciliation, fee/refund policy, and recordkeeping. |
| Local fee estimate | Allowed as labeled fake data | Reviewed fee payer, caps, bump policy, and integer arithmetic. |
| Local database or in-memory store | Allowed with no personal data | Durable storage, access control, backup, retention, and reconciliation workflow. |
| Compliance or screening integration | Not included | Named legal owner, provider review, privacy assessment, retention policy, and separate approval. |

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md), [trust boundaries](../architecture/trust-boundaries.md), and [security baseline](ADR-0004-security-baseline.md). Any future implementation must update those documents before release.

| Threat | Mitigation and residual risk |
| --- | --- |
| Wrong network, asset, issuer, amount, or destination | Exact allowlist and pre-sign confirmation; user can still approve a mistaken request. |
| Duplicate payment through retries, refresh, or concurrent requests | Persist intent before signing, unique idempotency key, state-aware retry, no blind resubmission; cross-system races still require reconciliation. |
| False success from RPC acceptance or simulated status | Distinguish submission, inclusion, result, and finality; parse ledger results; unknown stays unknown. |
| Fee manipulation or unbounded retry cost | Fee caps, integer arithmetic, explicit fee payer, bounded retries, clear expiry; network congestion can still delay payment. |
| Secret or key disclosure | User-owned signing, no generated secret files, redacted diagnostics, no keys in logs or templates; surrounding wallet/tooling remains outside CLI control. |
| Malicious RPC response or indexer lag | Validate responses, timeouts, bounded retries, reconciliation adapter, manual path; external service compromise still has residual risk. |
| Phishing or social engineering | Show exact asset, issuer, network, destination, memo, fee, and expiry; no hidden defaults; users can still be deceived outside the app. |
| Clawback, freeze, authorization, or trustline surprises | Validate asset behavior and fail closed; asset issuer policy remains outside StellarForge control. |
| Personal-data leakage through memos, logs, or fixtures | Synthetic data only, no required personal fields, memo minimization, redaction, no analytics; transaction metadata on Stellar is public and linkable. |
| Compliance scope creep | Keep compliance decisions unresolved and operator-owned; block real-value work until legal/compliance ownership is assigned. |
| Demo shortcuts copied into production | Label Testnet/local and mock data, reject unsafe config, document production-critical table; users can remove safeguards. |
| Supply-chain compromise in future adapters | No new dependencies in this research; future adapters require dependency review and least privilege. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, configuration, deployment, or generated project changes. A future payment reference must use a separate controlled template ID and must not alter `new`, `dev`, `test`, `validate`, or `deploy` semantics for existing templates.
- **Maintenance-cost estimate:** Research-only cost is documentation review. A narrow non-custodial Testnet/local reference would likely require an initial 4–8 engineer-weeks across template, reference app, idempotency/reconciliation documentation, tests, threat review, and docs, plus roughly 0.5 engineer-year for dependency, Stellar protocol, and issue maintenance. Real-value production support would materially exceed this and requires specialist security, legal, and operations staffing. These are provisional ranges, not commitments.
- **Maintenance ownership:** Template maintainers own scaffolding; security maintainers own threat review and key/signature boundaries; a named legal/compliance owner is required before any real-value workflow. Unassigned ownership blocks implementation.
- **Rollout:** No rollout is authorized. If approved later, start as an opt-in experimental template outside the default v1 set, with Testnet/local defaults, synthetic data, no Mainnet path, and a review gate before any live-value example.
- **Rollback:** This ADR changes no runtime behavior. A future template can be deprecated or removed from the generator, but generated user projects remain user-owned and cannot be recalled. Rollback must not silently reverse on-chain transfers or delete reconciliation evidence; generated projects need their own export/migration note.

## Open Questions

These must be resolved before any implementation proposal:

1. Is a payment reference template valuable enough to justify ongoing security and maintenance work, or is documentation plus a validation harness sufficient?
2. What is the supported boundary: UI-only non-custodial frontend, local reference stack, or architecture documentation only?
3. Which networks and asset classes are in scope, and how are issuer trust and unusual asset behavior presented?
4. Which payment flows are allowed in v1.1+: direct payment only, refunds, payouts, or scheduled batches?
5. What finality threshold and reconciliation evidence are required before marking a payment confirmed?
6. Which wallet or Stellar CLI signing adapter is supported, and does it affect the deployment identity boundary?
7. Who owns fee policy, settlement operations, incident response, and reconciliation support?
8. What legal/compliance questions must be answered before any real-value demo, and who owns those answers?
9. What data retention, audit, and privacy rules apply to payment intents and reconciliation records?
10. How will generated projects prevent demo fixtures and Testnet defaults from being promoted to production without review?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope and whether any payment template is approved post-v1.
- **Architecture maintainers:** own template boundary, payment state model, on-chain/off-chain split, and compatibility.
- **Security maintainers:** own threat model updates, wallet/key boundaries, idempotency, reconciliation, and security review.
- **Template maintainers:** own reference implementation and maintenance only after a separate approved implementation issue.
- **Legal/compliance owner (not yet assigned):** must own licensing, money transmission, sanctions, AML/KYC, tax, consumer-protection, custody, issuer, and recordkeeping determinations before any real-value workflow.
- **Operations/support owner (not yet assigned):** must define reconciliation staffing, incident response, and service expectations before any hosted component is proposed.

Maintainers must record their decision in this ADR before opening any implementation issue. Architecture and security review are required because the domain combines value transfer, irreversible settlement, external services, and unresolved compliance obligations. Unassigned legal/compliance or operations ownership is a blocker, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain no payment template in v1; publish this ADR as the payment-family research and admission brief; if separately approved post-v1, build only a narrow, opt-in, Testnet/local, non-custodial reference with synthetic data, exact asset/network allowlists, idempotent intents, fee caps, explicit reconciliation, and no live-value defaults. This proposal is not accepted until maintainers record their architecture, security, and required legal/compliance review here.
