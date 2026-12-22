# ADR-0018: Security Gates for Future Mainnet Deployment Automation

- **Status:** Proposed
- **Date:** 2026-09-15
- **Decision owners:** StellarForge Core Team
- **Related:** ADR-0004 (Security Baseline), v1 Readiness Contract

## Context

The v1 MVP of StellarForge CLI deliberately excludes Mainnet deployment automation as an explicitly gated post-v1 feature. Current deployment support is Testnet-only and uses named Stellar CLI identity aliases stored locally by the user.

Mainnet deployment introduces significantly elevated security, operational, and financial risks:
- **Irreversible transactions**: Mainnet operations involve real assets and cannot be rolled back through tooling alone.
- **Signing material exposure**: Private keys or seed phrases must remain outside project configuration, logs, and error messages.
- **Network selection risk**: Mainnet must never be selected by silent fallback, misconfiguration, or unintentional default behavior.
- **Transaction simulation**: Complex contracts require pre-flight validation before submission.
- **Fee economics**: Unbounded or miscalculated fees can drain accounts.
- **Operational visibility**: Deployment status, failure recovery, and audit trails are critical.

This ADR defines the security architecture, threat model, operational constraints, and decision framework required before Mainnet deployment can be safely automated.

## Problem Statement

Enable safe, auditable, human-supervised Mainnet deployment automation for Stellar smart contracts and dApps built with StellarForge CLI, while preventing:
- Accidental Mainnet transactions from Testnet-intended commands
- Exposure of signing material in configuration, logs, CLI output, or error messages
- Unbounded transaction fees or resource consumption
- Silent failures or deployment state ambiguity
- Replay attacks or nonce/sequence mismanagement
- Deployment to Mainnet without explicit, informed human confirmation

## Non-Goals (Out of Scope)

- **v1 implementation**: This ADR defines the architecture for a post-v1 feature. No Mainnet capability, flag, or configuration is added to v1.
- **Testnet changes**: The existing `stellarforge deploy` Testnet implementation is unchanged.
- **Automated key generation**: The CLI will not generate or manage private keys. Users provide signing capabilities through external tooling (Stellar CLI identities, hardware wallets, or secure enclaves).
- **Custodial services**: No hosted key management or signing service integration.
- **Multi-network state management**: Mainnet and Testnet state remains logically separate.
- **Deployment rollback**: Smart contract state is immutable. The CLI may support deployment of corrective contracts but not contract state rollback.

## Constraints and Requirements

### Security Constraints
1. **Explicit network selection**: Mainnet must be explicitly and unambiguously selected by the user. No default, fallback, or inferred Mainnet selection.
2. **Signing material isolation**: Private keys, seed phrases, and mnemonic phrases never appear in:
   - `stellarforge.config.json` or any project configuration file
   - Terminal output, logs, or error messages
   - Command history or shell environment variables persisted to disk
   - Debug output or verbose modes
3. **Pre-flight validation**: Transactions must be simulated before submission to detect:
   - Insufficient balance
   - Failing invocations
   - Unexpected state changes
   - Resource limit violations
4. **Human confirmation gate**: Every Mainnet transaction requires explicit human confirmation of:
   - Target network (Mainnet)
   - Transaction type and parameters
   - Estimated fees and resource consumption
   - Destination accounts or contract IDs
   - Simulated outcome summary
5. **Audit trail**: All Mainnet deployments must produce:
   - Timestamped deployment record
   - Transaction hash and final status
   - Network and account identifiers (but NOT private keys)
   - Contract WASM hash and deployed contract ID

### Operational Constraints
1. **Fee bounds**: The CLI must enforce configurable fee caps and reject transactions exceeding user-defined limits.
2. **Idempotency and retries**: Deployment commands must be safely retryable without causing duplicate state or wasted fees.
3. **Status reconciliation**: The CLI must reliably determine whether a transaction succeeded, failed, or is pending, and present that status to the user.
4. **Failure recovery**: The CLI must guide users through common failure scenarios (insufficient balance, nonce conflicts, network unavailability) without exposing sensitive data.
5. **Hardware wallet support**: The architecture must accommodate hardware wallets and secure enclaves that sign transactions externally.

### Compatibility Constraints
1. **Stellar CLI interop**: Leverage existing Stellar CLI tooling for transaction construction, signing, and submission where practical.
2. **Network configuration**: Use Horizon/Soroban RPC endpoints consistently with Stellar ecosystem conventions.
3. **Future extensibility**: The architecture should accommodate multisig and time-locked deployments without redesigning core flows.

## Proposed Architecture

### High-Level Flow

```
┌──────────────────────────────────────────────────────────────┐
│ 1. User invokes: stellarforge deploy --network mainnet     │
└────────────────────────┬─────────────────────────────────────┘
                         │
                         ▼
      ┌──────────────────────────────────────────────┐
      │ 2. CLI validates project and configuration   │
      │    - Ensure build artifacts exist            │
      │    - Verify network selection is explicit   │
      │    - Reject if Mainnet is default/inferred   │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 3. CLI constructs unsigned transaction        │
      │    - Load WASM bytecode                      │
      │    - Determine deployment parameters         │
      │    - Fetch source account sequence number    │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 4. CLI simulates transaction                 │
      │    - Call Soroban RPC simulateTransaction    │
      │    - Check for invocation failures           │
      │    - Estimate fees and resource limits       │
      │    - Surface any warnings or errors          │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 5. CLI presents confirmation prompt          │
      │    Network: Mainnet                          │
      │    Action: Deploy contract                   │
      │    Estimated fee: 0.0012 XLM                 │
      │    Source account: GCDT...                   │
      │    Proceed? [yes/NO]:                        │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 6. User confirms (types 'yes')               │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 7. CLI delegates signing to external tool    │
      │    - Stellar CLI identity alias              │
      │    - Hardware wallet                         │
      │    - Secure enclave                          │
      │    - User never sees raw private key         │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 8. CLI submits signed transaction            │
      │    - POST to Horizon                         │
      │    - Poll for confirmation                   │
      │    - Handle retries/failures                 │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 9. CLI writes deployment record              │
      │    - Transaction hash                        │
      │    - Final status                            │
      │    - Contract ID (if deploy succeeded)       │
      │    - Timestamp and network                   │
      └────────────────────┬─────────────────────────┘
                           │
                           ▼
      ┌──────────────────────────────────────────────┐
      │ 10. CLI presents outcome to user             │
      │     ✓ Contract deployed to Mainnet           │
      │       Contract ID: CCRE...                   │
      │       Transaction: d4f8...                   │
      └──────────────────────────────────────────────┘
```

### Network Selection

**Rule**: Mainnet is NEVER selected by:
- Default configuration
- Environment variable fallback
- Inferred network from other settings
- Silent upgrade from Testnet

**Implementation**:
- `stellarforge.config.json` has no `defaultNetwork` field that could silently select Mainnet.
- `stellarforge deploy` without `--network` flag defaults to Testnet and prints a notice.
- `stellarforge deploy --network mainnet` requires the user to type the word "mainnet" (case-insensitive) in full. Abbreviations or aliases are rejected.
- The confirmation prompt repeats the network name in a visually distinct format (color, bold, or uppercase).

### Signing Material Isolation

**Rule**: Private keys remain in external custody. The CLI never reads, stores, or logs them.

**Implementation**:
- The CLI constructs an unsigned `Transaction` XDR.
- Signing is delegated to:
  - **Stellar CLI** (`stellar keys sign --network mainnet --source IDENTITY_NAME`)
  - **Hardware wallet** (Ledger via Stellar SDK or external flow)
  - **Secure enclave** (platform-specific, e.g., macOS Keychain, TPM)
- The signed transaction XDR is returned to the CLI for submission.
- If signing fails, the CLI aborts without exposing key material in error output.

### Transaction Simulation

**Rule**: Every Mainnet transaction must be simulated before the confirmation prompt.

**Implementation**:
- Call Soroban RPC `simulateTransaction` with the unsigned transaction.
- Check the response for:
  - `status`: must be `"SUCCESS"`
  - `results`: ensure no invocation errors
  - `cost`: parse `resourceFee` and `feeAmount` to show the user
  - `footprint`: verify read/write ledger entries are as expected
- If simulation fails, the CLI prints the diagnostic and aborts before the confirmation prompt.
- Simulation results are presented in the confirmation prompt: "Estimated fee: 0.0012 XLM (simulation passed)".

### Human Confirmation

**Rule**: The user must type a confirmation keyword before any Mainnet transaction is submitted.

**Implementation**:
- After successful simulation, the CLI prints a confirmation prompt:
  ```
  ┌──────────────────────────────────────────────────────┐
  │ MAINNET DEPLOYMENT CONFIRMATION                       │
  ├──────────────────────────────────────────────────────┤
  │ Network:         Mainnet (LIVE NETWORK)              │
  │ Action:          Deploy smart contract               │
  │ Contract WASM:   target/wasm32-unknown-unknown/...   │
  │ WASM hash:       8f4a...                              │
  │ Source account:  GCDT...                             │
  │ Estimated fee:   0.0012 XLM                          │
  │ Simulation:      ✓ Passed                            │
  ├──────────────────────────────────────────────────────┤
  │ This operation will submit a transaction to Mainnet. │
  │ Fees are non-refundable. Contract state is immutable.│
  │                                                       │
  │ Type 'yes' to proceed, or anything else to cancel:   │
  └──────────────────────────────────────────────────────┘
  ```
- The CLI reads user input.
- Only the exact string "yes" (case-insensitive) proceeds. Any other input (including Enter, "y", "ok") cancels.
- Confirmation prompts are NEVER bypassed by flags like `--yes` or `--force` for Mainnet.

### Fee Limits and Resource Bounds

**Rule**: Users define maximum acceptable fees. Transactions exceeding this limit are rejected before submission.

**Implementation**:
- `stellarforge.config.json` supports a `deployment.maxFeeStroops` field (optional, in stroops).
- If not set, the CLI uses a sensible default (e.g., 10 XLM).
- After simulation, the CLI compares estimated fee against the limit.
- If over, the prompt shows: "Estimated fee (1.2 XLM) exceeds limit (1.0 XLM). Adjust contract or increase limit."
- Users can override the limit via CLI flag: `stellarforge deploy --max-fee 20000000` (stroops).

### Status Reconciliation and Failure Recovery

**Rule**: The CLI must determine and report the final transaction status even if submission or polling fails.

**Implementation**:
- After submission, the CLI polls Horizon for the transaction by hash.
- Possible outcomes:
  - **Success**: Transaction included in a ledger. CLI prints contract ID and transaction hash.
  - **Failure**: Transaction failed during application. CLI prints the failure reason from Horizon `result_xdr`.
  - **Pending**: Transaction not yet confirmed. CLI waits up to a configurable timeout (default 60s), then prints: "Transaction submitted but not confirmed. Check status: stellar tx STATUS_HASH --network mainnet".
  - **Network error**: CLI cannot reach Horizon. It prints: "Submission succeeded but status unknown. Transaction hash: HASH. Verify manually."
- The CLI writes a deployment record even for failed transactions, marking status as "submitted" or "failed".
- Users can retry deployment with `--resume DEPLOYMENT_ID` if the transaction was not confirmed and the sequence number was not consumed.

### Multisig and Hardware Wallet Support

**Rule**: The signing flow must accommodate signers that cannot inline-sign (e.g., hardware wallets, multisig quorums).

**Implementation**:
- The CLI outputs the unsigned transaction XDR to a file or stdout: `stellarforge deploy --network mainnet --output-tx unsigned.xdr --no-submit`.
- The user signs the XDR externally (Ledger, multisig coordinator).
- The user submits the signed transaction: `stellarforge deploy --network mainnet --submit-signed signed.xdr`.
- The CLI validates that the signed transaction matches the expected source account and network, then submits it.

### Replay Protection and Nonce Handling

**Rule**: Transactions must not be replayable on Testnet or other Mainnet accounts.

**Implementation**:
- Transactions include the source account sequence number and network passphrase.
- The CLI fetches the latest sequence number from Horizon before constructing the transaction.
- If submission fails with `tx_bad_seq`, the CLI informs the user: "Sequence number conflict. Another transaction may be pending."
- Retries fetch the latest sequence number again rather than reusing stale state.

### Audit Trail and Deployment Records

**Rule**: Every Mainnet deployment attempt is recorded locally for audit and troubleshooting.

**Implementation**:
- The CLI maintains a `.stellarforge/deployments.json` file (or similar) with entries:
  ```json
  {
    "deployments": [
      {
        "id": "deploy-20260915-173042",
        "timestamp": "2026-09-15T17:30:42Z",
        "network": "mainnet",
        "action": "deploy_contract",
        "source_account": "GCDTQ...",
        "contract_wasm_hash": "8f4a2b...",
        "contract_id": "CCREO...",
        "transaction_hash": "d4f8a1...",
        "estimated_fee_stroops": 1200000,
        "final_fee_stroops": 1198500,
        "status": "success",
        "simulation_passed": true
      }
    ]
  }
  ```
- This file is git-ignored by default (may contain account identifiers).
- Users can query deployment history: `stellarforge deployments --network mainnet`.

## Alternatives Considered

### Alternative 1: Automatic Mainnet with `--confirm` Flag

**Description**: Allow `stellarforge deploy --network mainnet --confirm` to skip the interactive prompt.

**Rejected**: Too easy to script or alias dangerously. Mainnet confirmation must be interactive and deliberate.

### Alternative 2: CLI-Managed Key Storage

**Description**: The CLI stores encrypted private keys locally and decrypts them at deployment time.

**Rejected**: Increases attack surface. Key management belongs in specialized tools (Stellar CLI, hardware wallets). The CLI should delegate, not custody.

### Alternative 3: Testnet-to-Mainnet Promotion Flag

**Description**: Add `stellarforge promote --to-mainnet` to "upgrade" a Testnet deployment.

**Rejected**: Implies Mainnet is a natural progression from Testnet, reducing friction when friction is a safety feature. Network selection must be explicit each time.

### Alternative 4: Simulation-Only Mode Without Confirmation

**Description**: Allow `stellarforge deploy --network mainnet --dry-run` to simulate without confirmation, then require a separate submit command.

**Accepted as complementary**: This is useful for CI/CD pipelines. The `--dry-run` or `--simulate` flag runs simulation and prints the result without submission. A separate invocation with `--submit-signed` or interactive confirmation completes the deployment.

## Security and Threat Analysis

### Threats Mitigated
- **T1: Accidental Mainnet transaction**: Explicit network selection, confirmation prompt, and no default Mainnet prevent unintended submissions.
- **T2: Signing material exposure**: Delegation to external tools and no inline key storage keep private keys out of the CLI's trust boundary.
- **T3: Unbounded fees**: Fee limits and simulation prevent runaway costs from bugs or misconfiguration.
- **T4: Transaction replay**: Network passphrase and sequence number binding prevent cross-network or duplicate replay.
- **T5: Silent deployment failures**: Status reconciliation and audit trail ensure visibility into every deployment attempt.
- **T6: Phishing or social engineering**: Confirmation prompt includes full transaction details, allowing users to detect unexpected parameters.

### Residual Risks
- **R1: Compromised signing tool**: If the external signer (Stellar CLI, hardware wallet) is compromised, the CLI cannot prevent malicious transactions. Mitigation: Encourage hardware wallet use and multisig for high-value operations.
- **R2: User error in confirmation**: Users may confirm without fully reading the prompt. Mitigation: Clear, prominent display of network and fee information.
- **R3: Network partition during submission**: The CLI may not receive transaction confirmation even if the transaction succeeded on-chain. Mitigation: Provide manual status check instructions and idempotent retry logic.
- **R4: Horizon/RPC unavailability**: Deployment cannot proceed if network services are down. Mitigation: Retry logic with exponential backoff; allow users to submit signed transactions manually via other tools.

## Implementation Roadmap

### Phase 1: Architecture and Threat Modeling (Post-V1)
- Publish this ADR for maintainer review
- Conduct security review with Stellar Foundation or external auditors
- Gather community feedback on confirmation UX and signing workflows

### Phase 2: Simulation and Confirmation Plumbing
- Implement Soroban RPC `simulateTransaction` integration
- Build confirmation prompt UX with clear Mainnet indicators
- Add fee limit validation and resource bound checking

### Phase 3: Signing Delegation
- Integrate Stellar CLI identity signing flow
- Add support for hardware wallet signing (Ledger via SDK)
- Implement unsigned transaction export and signed transaction import

### Phase 4: Status Reconciliation and Audit Trail
- Build transaction status polling and final outcome determination
- Implement deployment record persistence (`.stellarforge/deployments.json`)
- Add `stellarforge deployments` subcommand for history query

### Phase 5: Testing and Hardening
- Write integration tests against Mainnet (using funded test accounts)
- Conduct failure injection testing (network errors, bad sequences, insufficient balance)
- Perform security audit and penetration testing of confirmation flow

### Phase 6: Documentation and Release
- Write Mainnet deployment guide with security best practices
- Document hardware wallet and multisig workflows
- Release behind a feature flag initially, then promote to stable after soak period

## Decision

**Recommendation**: Approve this ADR as the architecture blueprint for Mainnet deployment automation in a post-v1 release.

**Decision Owner**: StellarForge Core Team (requires maintainer consensus before implementation begins).

**Next Steps**:
1. Maintainer review and approval of this ADR
2. Security review by Stellar Foundation or third-party auditors
3. Community RFC period for feedback on UX and signing workflows
4. Issue creation for Phase 1 implementation work

## Open Questions

1. **Multisig UX**: Should the CLI orchestrate multisig signing (collect partial signatures), or should that remain external to the CLI?
   - **Recommendation**: External initially. Multisig coordination is complex and belongs in specialized tools. The CLI can consume a fully signed XDR.
2. **Hardware wallet SDK integration**: Which Stellar SDK or library should we use for Ledger integration?
   - **Recommendation**: Use `@stellar/sdk` or `stellar-sdk-ledger` if available. Otherwise, delegate to Stellar CLI.
3. **Deployment state management**: Should the CLI track deployed contract IDs per network, or rely on user record-keeping?
   - **Recommendation**: Track locally in `.stellarforge/deployments.json` for convenience, but users own authoritative records.
4. **Fee market volatility**: Should the CLI warn if estimated fees are significantly higher than recent historical fees?
   - **Recommendation**: Yes. Add a heuristic check and warn: "Estimated fee is 3x higher than typical. Network may be congested."

## References

- [Stellar Transaction Lifecycle](https://developers.stellar.org/docs/learn/fundamentals/transactions)
- [Soroban RPC simulateTransaction](https://developers.stellar.org/docs/data/rpc/api-reference/methods/simulateTransaction)
- [Stellar CLI Documentation](https://developers.stellar.org/docs/tools/developer-tools/cli)
- ADR-0004: CLI Security Baseline
- ADR-0007: Signed Remote Template Registry (similar explicit-trust pattern)
- NIST SP 800-63B: Digital Identity Guidelines (Authentication and Lifecycle Management)
