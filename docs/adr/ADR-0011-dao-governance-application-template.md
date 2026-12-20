# ADR-0011: DAO Governance Application Template Research Brief

- **Status:** Proposed — maintainer architecture and security review required
- **Date:** 2026-12-19
- **Issue:** #506 (SW-250)
- **Decision owners:** StellarForge Core Team; architecture, security, and template maintainers; governance/legal advisor (not yet assigned)
- **Decision scope:** Research and architecture direction only; no DAO template, governance contract, or treasury implementation is authorized by this ADR

## Problem

DAO governance template families are explicitly post-v1. No governance-specific template exists in the current controlled template set. A DAO template could help teams create proposals, vote, delegate, and execute decisions on Stellar, but governance is a security-critical system where subtle defaults can transfer control of treasury assets or upgrade authority to an attacker.

The difficult questions are authority, time, and participation: who is eligible to propose or vote, how voting power is snapshotted, how quorum and thresholds are calculated, how delegation composes, when voting opens and closes, how execution is delayed and authorized, and who can upgrade the rules. A generated template that ships an upgradeable treasury with simple token voting and instant execution would be a high-risk default even if it looks like a useful demo. Low turnout, vote buying, flash-loaned voting power, last-minute votes, compromised delegates, and privileged execution are expected conditions, not edge cases.

This ADR records a decision-ready research brief and recommendation. It does not authorize a DAO template or governance contract implementation.

## Constraints

- Preserve the v1 command surface, controlled template set, release process, deployment trust boundary, and existing project contracts.
- Do not add DAO code, contracts, dependencies, credentials, network access, templates, or runtime behavior in this research issue.
- Treat proposal content, calldata/actions, voter identity, vote receipts, delegation records, and off-chain discussion metadata as untrusted input.
- Never embed private keys, treasury keys, admin secrets, or real governance addresses as template defaults.
- A template cannot establish legal existence, fiduciary duties, securities compliance, tax treatment, or enforceable organizational governance.
- Any future implementation requires a separate maintainer-approved issue, architecture/security review, and a named governance/legal owner.
- The safest default is no treasury custody, no upgrade authority, and no immediate execution; any privilege must be explicit, delayed, bounded, and auditable.

## Non-goals

- Shipping a DAO template, governance smart contract, token, treasury, or frontend.
- Defining a universal governance model, voting mechanism, legal wrapper, or token distribution.
- Providing production-ready token voting, delegation, or multisig infrastructure by default.
- Treating test tokens, sample proposals, or local fixtures as production governance.
- Replacing audited governance protocols, multisig providers, legal counsel, or organizational bylaws.
- Changing v1 deployment boundaries or enabling Mainnet automation.

## Evidence and Current State

- The [contributor architecture gate](../contributing/wave-architecture.md#explicitly-gated-post-v1-architecture) lists domain-specific DAO template families as explicitly gated post-v1 architecture.
- The [architecture overview](../architecture/overview.md#mvp-boundaries) and [v1 readiness contract](../roadmap/v1-readiness.md#8-explicitly-out-of-scope-for-v10) keep domain-specific application families outside v1.
- The [threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md) require untrusted input validation, bounded resource use, secret-safe diagnostics, and explicit authority boundaries.
- The current controlled templates are starter projects; none defines proposal states, voting-power snapshots, quorum accounting, delegation, timelocks, execution permissions, or an upgrade authority model.
- The generated `.stellarforge.json` marker and configuration contracts do not carry governance identity, voting power, treasury policy, or on-chain authority.
- Stellar offers accounts, assets, Soroban contracts, multisignature accounts, and time-bounded transaction patterns, but the choice of governance mechanism, execution authority, and legal structure is application-specific and must not be implied by a starter template.

## Alternatives Considered

| Model | Description | Advantages | Risks and costs |
| --- | --- | --- | --- |
| **No DAO template in v1 — current behavior** | Keep governance out of the controlled template set and provide architecture guidance only. | Lowest security and legal burden; no implied governance defaults; no treasury or upgrade authority at risk. | Teams rebuild common proposal/voting plumbing; inconsistent safeguards; harder to teach Stellar-specific authority and timelock patterns. |
| **Research brief and manual integration guide only** | Publish this ADR, threat scenarios, state diagrams, and integration checklist without executable code. | Framework-neutral; no runtime attack surface; separates governance decisions from tooling. | No reusable test harness or demonstration; risk of divergent insecure implementations. |
| **Minimal non-treasury governance reference — recommended only after separate approval** | Generate an educational template with proposals, voting, delegation, and execution preview against a non-upgradeable, testnet-only example, with no treasury or admin privileges by default. | Demonstrates lifecycle and authority boundaries with low blast radius; wallet-owned signing; explicit adapter boundary for any real execution. | Could still be copied into production; voting/delegation complexity and governance attacks need careful design, testing, and review; limited real-world utility without treasury integration. |
| **Token-voting DAO template with treasury and upgradeable executor** | Bundle token, governor contract, treasury, timelock, and admin upgrade path. | Full-featured starting point; familiar governance pattern. | High risk of treasury capture, flash-loan voting, misconfigured quorum, upgrade-key compromise, and legal exposure; becomes a product-like governance platform with major audit/maintenance burden. Strongly rejected as a default. |
| **Integrate an existing audited governance protocol** | Provide docs and adapters pointing to an external audited governance system rather than writing governance logic. | Leverages specialized audits and tooling; reduces custom contract risk. | Adapter trust, version compatibility, provider lock-in, and transaction/authority mismatch remain; external protocol must independently approve any integration and Stellar support. |

## Decision

**Recommendation: keep DAO templates out of v1 and ship no governance contract from this research issue. If maintainers separately approve a post-v1 implementation, begin with a narrow educational, non-custodial governance reference that has no treasury custody or upgrade authority by default, uses testnet-only examples, requires explicit voting-power snapshots, timelocked execution, transparent quorum/threshold configuration, and fail-closed ambiguity handling. Any real treasury, upgrade authority, or executable privileged action requires a separate audited design and explicit governance/legal ownership.**

The recommendation does not approve implementation. Maintainers must decide whether a reference template is justified, who owns governance safety, and what execution authority—if any—can be demonstrated.

### Proposal lifecycle

- Represent proposals as an explicit state machine. At minimum distinguish `draft`, `submitted`, `deposit_pending` (if used), `active`, `defeated`, `succeeded`, `queued`, `executed`, `cancelled`, `expired`, and `vetoed` (only if a legitimate veto authority is defined). Invalid transitions must fail closed.
- A proposal must bind to immutable content: title, summary, bounded description/metadata reference, exact action list or content hash, proposer, creation time, voting window, and execution target. Editing content after submission requires cancelling and creating a new proposal ID.
- Proposal IDs must be collision-resistant and domain-separated from transaction hashes, memo fields, and off-chain database IDs. Duplicate or replayed submission must not create a second active proposal for the same action.
- Proposal creation must require an explicit threshold or sponsorship policy and rate limits to resist spam. Deposits, if used, must define refund/forfeit rules, custody, and what happens on cancellation or expired voting.
- Action lists must be bounded in count, encoded size, target types, and value. Execution must validate every action against an allowlist or explicit permission model; an opaque arbitrary-call proposal is not a safe default.
- Cancellation, expiry, and veto must be event-driven and auditable. Already executed actions cannot be un-executed by state changes; any compensating action is a new proposal.

### Voter eligibility and voting power

- Eligibility must be computed against a defined snapshot or eligibility rule, not live balances read independently at vote time. Specify snapshot timing relative to proposal submission, voting start, and voting end.
- Do not assume token balance is safe voting power. A production design must address flash loans, borrowing, exchange custody, wrapped/bridged assets, issuer-controlled balances, and multiple-account splitting. Snapshot-based checkpoints, locked/staked voting power, or identity/allowlist models each carry trade-offs.
- Voting power must be integer and saturating or explicitly overflow-checked. Rounding, decimals, and asset issuer/contract identity must be validated. One asset or issuer must not silently stand in for another.
- If voting power can be delegated or changed after the snapshot, define whether the snapshot freezes power for the entire proposal. Mid-vote transfers must not create double voting or change the outcome.
- Proposer eligibility and voter eligibility are separate rules; a proposer must not gain votes merely by submitting. Emergency or privileged roles must not have hidden extra voting weight.

### Quorum and thresholds

- Define quorum basis explicitly: total token supply, total eligible/staked supply, total votes cast, or a fixed minimum. Each has different manipulation and participation behavior; do not publish percentages without naming the denominator.
- Quorum and approval thresholds must be configuration values fixed before voting starts for that proposal. Changing governance parameters must not retroactively affect active proposals unless explicitly designed, reviewed, and timelocked.
- Define how `for`, `against`, and `abstain` votes affect quorum and approval. Abstain must not be silently counted as approval. Threshold comparisons must use integer arithmetic with clear rounding and boundary behavior.
- Low-turnout edge cases must be specified: no votes, quorum barely reached, exactly-at-threshold, and tie. A tie must not default to execution.
- Proposal spam and griefing can depress participation or exhaust execution capacity. Combine proposal deposits/rate limits with transparent cancellation and quorum rules.

### Delegation

- Delegation must be explicit, revocable, and bounded. Define whether delegation is global or per-proposal, whether it can chain, and how cycles are prevented. Cycles must be rejected or resolved deterministically without double counting.
- Prevent double voting: if a delegator votes directly, the delegate's weight for that proposal must be reduced or the direct vote rejected according to a clear rule. The same power must never vote twice.
- If delegation is transitive, specify depth limits, snapshot timing for delegation changes, and how a revoked delegation interacts with an already-cast vote. Revocation must not retroactively invalidate a valid cast vote unless the protocol explicitly and safely supports it.
- Delegation records are sensitive social graphs. Minimize on-chain/off-chain exposure, access controls, and retention. Do not expose delegation history or voter identity lists to routine diagnostics or public analytics by default.
- Compromised delegates are a core risk. Provide easy revocation, expiry/re-confirmation options, and clear UI showing who delegates to whom. Delegation must not confer proposal-creation or execution authority unless separately granted.

### Voting windows

- Voting windows must be represented with explicit start and end boundaries and an unambiguous clock source: ledger sequence and/or close time where on-chain, server-observed time only for off-chain display, never client time.
- Define boundary inclusivity (`start <= vote < end` or equivalent), minimum/maximum duration, and behavior if the network stalls or ledger time drifts. An ended vote must not be extended silently; emergency extensions require a separate authorized mechanism.
- Snapshot timing, voting start, and voting end must be ordered and validated. A proposal with zero or inverted duration must be rejected.
- Last-minute vote changes and late vote inclusion are normal. Define how late submission/reconciliation is handled: a transaction included before the close boundary is valid; one included after is not, regardless of client submission time.
- Users need clear countdowns and finality indicators, but UI display never determines eligibility or outcome.

### Execution and timelocks

- Execution should be a separate, explicit step after a successful vote and a mandatory timelock. Immediate execution from the voting contract is rejected for any privileged or treasury-affecting action.
- A queued execution must bind to the exact proposal ID, action hash, target addresses, values, calldata, and queued timestamp. Any change invalidates the queue entry and requires a new vote.
- Timelock duration must have a safe minimum and transparent configuration. Define who can cancel a queued action, who can execute it, and whether execution is permissionless once valid.
- Execution must be idempotent and replay-protected. Re-executing the same proposal must fail; if action execution is partially possible, the proposal must move to an explicit failed/partial state rather than claiming success.
- Emergency powers—pause, veto, guardian cancel, or fast-track—must be narrowly scoped, time-limited, logged, and assigned to a multisig or similarly accountable authority. An unaccountable emergency admin key should not be a default.
- Any on-chain action list must reject unauthorized targets, arbitrary contract upgrades, unbounded token transfers, and self-referential governance changes unless specifically designed, reviewed, and timelocked.

### Upgrade authority

- A template must not create an upgradeable governance contract controlled by a single deployer key. If upgradeability is offered, authority must be explicit: immutable implementation, or a named multisig/timelock/governance process with a delay and transparent proposal history.
- Distinguish upgrading governance rules from executing a passed action. Changing quorum, voting power, timelock, executor permissions, or treasury authority is a governance change that requires its own proposal, timelock, and review.
- Initialization must be atomic and protected against front-running or uninitialized-state takeover. Deployer/admin roles must be renounced, transferred to a timelock/multisig, or explicitly documented as temporary with an expiry.
- Avoid hidden upgrade backdoors, arbitrary delegatecall, and unbounded migration hooks. Any migration path must validate prior state and be tested against malicious or corrupted state.
- Upgrade authority over related treasury or asset contracts must be visible in documentation and UI. Users must understand which keys or processes can change the rules.

### Governance attack scenarios

| Attack scenario | How it works | Required mitigations and residual risk |
| --- | --- | --- |
| Flash-loan or borrowed voting power | Attacker borrows tokens around the snapshot or vote window to pass a proposal and repay after extraction. | Snapshot at a past/defined checkpoint, require locked/staked voting power, or use eligibility controls. Snapshot design must prevent borrowing before snapshot; token composability still creates risk. |
| Vote buying and bribery | Parties pay voters or delegates off-chain to vote a certain way. | Transparency, delegation revocation, anti-collusion policy, identity or reputation constraints where appropriate; off-chain bribery cannot be fully prevented technically. |
| Low turnout | Small minority passes proposals because quorum is too low or participation collapses. | Explicit quorum basis and thresholds, vote delay, guardian review, participation dashboards; quorum can still be gamed or suppress legitimate action. |
| Last-minute vote swing | Large votes are withheld until the end to obscure the outcome and prevent response. | Predictable window, vote extension only via explicit governance, UI warnings, timelock before execution; last-minute votes remain legitimate and cannot be banned safely. |
| Delegation capture | A few delegates accumulate power or a compromised delegate votes against delegators' interests. | Delegation limits, easy revocation, per-proposal delegation, transparency, conflict-of-interest disclosure; delegation concentration remains a social risk. |
| Proposal spam and governance griefing | Attackers flood proposals to exhaust reviewers, deposits, or execution capacity. | Proposal thresholds/deposits, rate limits, bounded metadata, cancellation, spam filtering; thresholds may reduce legitimate participation. |
| Privileged execution or upgrade hijack | Attacker gains executor/admin/upgrade authority and drains treasury or replaces rules. | No default treasury/upgrade admin, multisig/timelock, least privilege, key rotation, initialization protection, monitoring; compromised threshold keys remain an incident. |
| Malicious action payload | Passed proposal contains hidden arbitrary calls, unexpected targets, or excessive transfers. | Human-readable action summaries, bounded action allowlists, calldata decoding, independent review, timelock cancellation; complex payloads can still mislead voters. |
| Timelock bypass or cancellation abuse | Attacker executes before delay, extends timelock, or unauthorized party cancels queued actions. | Enforce delay in contract state, restrict/clearly define cancellation authority, monitor queue events, alert on cancellation; governance compromise can still abuse legitimate powers. |
| Treasury drain via legitimate governance | Attacker passes a seemingly benign proposal that transfers funds to themselves. | Spending limits, per-action caps, separated treasury/multisig controls, review period, independent audit, insurance/limits; legitimate majority can still authorize bad spending. |
| Sybil identity or eligibility manipulation | One entity controls many accounts or falsifies allowlist/credential membership. | Identity/credential attestations where required, rate limiting, sybil-resistant eligibility, periodic review; identity systems add privacy and centralization risk. |
| Snapshot inconsistency or double voting | Live balances, transfers, or delegation changes allow voting twice or counting stale state. | Fixed snapshot checkpoints, explicit delegation rules, integer accounting, invariant tests, reconciliation; complex token integrations can still diverge. |

## Security and Privacy Analysis

This proposal follows the [architecture threat model](../architecture/threat-model.md) and [trust boundaries](../architecture/trust-boundaries.md). Any future implementation must update those documents before release.

| Threat | Mitigation and residual risk |
| --- | --- |
| Governance takeover through misconfigured quorum, threshold, or voting power | Safe defaults, integer math, explicit denominator, validation, invariant tests, independent review; configuration changes remain a governance risk. |
| Flash-loan voting, double voting, or replay | Snapshot/checkpoint design, replay protection, one vote per eligible power unit, domain-separated proposal IDs, invariant testing; custom token behaviors can bypass assumptions. |
| Treasury or upgrade authority compromise | No default treasury/upgrade admin, multisig/timelock, scoped roles, key rotation, initialization guards, monitoring; threshold-key compromise remains possible. |
| Malicious or hidden proposal actions | Bounded action lists, allowlist or explicit target policy, decoded human-readable previews, independent review, timelock; voters can still approve malicious actions. |
| Proposal spam and resource exhaustion | Creation thresholds/deposits, rate limits, bounded descriptions/actions, pagination, resource quotas; attackers with sufficient stake can still create noise. |
| Voter/delegate privacy leakage | Minimize published identity data, access control for off-chain participation records, document public on-chain visibility, retention limits; public voting is inherently linkable. |
| Low turnout or governance capture | Quorum and timelock safeguards, transparency, emergency cancel with accountability, participation support; social capture is not fully solvable technically. |
| Compromised proposer/delegate/guardian keys | Least privilege, revocation, multisig for privileged roles, expiry, audit logs, alerting; compromised keys can still cast valid actions within their authority. |
| Off-chain discussion or metadata tampering | Content hashes tied to proposal ID, signed/authenticated submissions, access control, moderation, separate storage; availability and censorship remain concerns. |
| Legal/organizational liability mistaken as solved by code | Explicit legal disclaimer and governance/legal owner, no automatic legal entity; code cannot guarantee compliance or fiduciary duties. |
| Denial of service on RPC/indexer or UI | Multiple providers, timeouts, bounded retries, clear unavailable states, no client-side outcome finalization; infrastructure outages can delay participation. |

## Compatibility, Maintenance, Rollout, and Rollback

- **Compatibility:** No existing command, template, configuration, deployment, or generated project behavior changes. A future DAO reference must be a separately controlled template and must not alter existing template contracts or default deployment settings.
- **Maintenance-cost estimate:** This research issue is documentation-only. A narrow educational governance reference would likely require an initial 8–14 engineer-weeks for contract/reference implementation, state-machine tests, delegation/snapshot invariants, security review, documentation, and frontend integration, plus roughly 0.5–1.0 engineer per year for dependency updates, Stellar protocol changes, governance/threat review, and issue triage. Any real treasury or upgradeable executor requires an independent audit and additional specialist effort, materially increasing cost. Estimates are provisional, not commitments.
- **Rollout:** No rollout is authorized. If approved later, ship as an opt-in experimental template with testnet-only defaults, no treasury funds, no upgrade authority, and prominent warnings. Any real-value deployment requires a separate architecture/security/legal review and independent audit.
- **Maintenance ownership:** Template maintainers own scaffolding and tests; security maintainers own threat model and contract review; a named governance/legal owner must define organizational authority, proposal policy, treasury handling, and legal disclaimers before release. Unassigned ownership blocks implementation.
- **Rollback:** This ADR changes no runtime behavior. Generated projects are user-owned and cannot be recalled; removing a template stops future generation only. Future contracts must include explicit cancellation, timeouts, and incident procedures, but on-chain executed actions cannot be rolled back. A governance bug may require a separately governed migration/upgrade path, which itself is a high-risk decision.

## Open Questions

1. Is a DAO template actually justified, or is an architecture guide plus vetted external protocol integrations safer and more useful?
2. What is the minimum useful scope: proposal/vote demonstration only, delegation reference, or a full governance/treasury stack? (Default recommendation: no treasury or upgrade authority.)
3. Which voting-power model should a reference demonstrate, and how does it resist flash loans, borrowing, and multi-account splitting?
4. What snapshot/checkpoint semantics and delegation rules are supportable across Stellar assets and Soroban contracts?
5. How should quorum and approval thresholds be configured safely, and who is accountable for parameter changes?
6. What timelock duration, cancellation authority, and emergency powers are acceptable, and how are they constrained?
7. If upgradeability is ever included, who holds upgrade authority and how is it separated from everyday governance?
8. What legal entity, fiduciary duties, member rights, dispute resolution, and securities/tax considerations apply to a generated DAO, and who owns those determinations?
9. What privacy expectations apply to voter, delegate, and proposal metadata, and what must remain off-chain?
10. Which external audit, monitoring, incident-response, and support commitments are required before any real treasury or executable governance is allowed?

## Decision Owners and Review Gates

- **StellarForge Core Team:** owns v1 scope and whether any DAO template is approved post-v1.
- **Architecture maintainers:** own proposal lifecycle, snapshot/delegation contracts, timelock/execution boundaries, and template compatibility.
- **Security maintainers:** own governance attack review, authority/key boundaries, contract review, and threat model updates.
- **Template maintainers:** own template authoring, tests, adapter maintenance, and deprecation once assigned.
- **Governance/legal advisor (not yet assigned):** must review and own organizational/legal structure, member rights, treasury policy, voting rules, privacy, and securities/tax questions before any real-value or production pattern is approved.
- **Operations/monitoring owner (not yet assigned):** must define alerting, incident response, upgrade/key-compromise procedures, and support expectations before any privileged deployment is proposed.

Maintainers must record their decision in this ADR before opening any implementation issue. Architecture and security review are required because governance controls authority, time, and potentially assets. Unassigned governance/legal or operations ownership is a blocker to implementation, not an assumed responsibility of the CLI maintainers.

## Review Record

**Proposed decision:** retain no DAO template in v1; if separately approved post-v1, build only a narrow educational governance reference with no treasury or upgrade authority by default, explicit snapshot/delegation/quorum rules, timelocked execution, and fail-closed behavior. This proposal is not accepted until maintainers record their architecture, security, and required governance/legal review here.
