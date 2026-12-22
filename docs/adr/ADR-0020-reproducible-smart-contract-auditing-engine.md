# ADR-0020: Reproducible Smart-Contract Auditing Engine

- **Status:** Proposed  
- **Date:** 2026-09-15
- **Decision owners:** StellarForge Core Team
- **Related:** ADR-0004 (Security Baseline), v1 Readiness Contract

## Context

Smart-contract auditing engine implementation is explicitly outside v1 scope in `docs/contributing/wave-architecture.md`. The repository currently validates build artifacts and runs contract/toolchain checks but does not implement a full audit engine.

As Stellar's Soroban platform matures and more high-value contracts are deployed to Mainnet, the risk of vulnerabilities in smart contracts increases. Common vulnerability classes include:
- **Reentrancy attacks**: Malicious contracts call back into the victim before state is finalized.
- **Integer overflows/underflows**: Arithmetic operations produce unexpected results.
- **Access control bugs**: Privileged functions are callable by unauthorized accounts.
- **Denial of service**: Unbounded loops or storage growth exhaust resources.
- **Logic errors**: Incorrect business logic leads to loss of funds or corrupted state.
- **Dependency vulnerabilities**: Third-party crates contain known CVEs.

Manual code review catches many issues, but automated auditing tools provide:
- **Consistency**: Same codebase always produces the same findings.
- **Coverage**: Analysis tools explore code paths that might be missed in manual review.
- **Speed**: Scans complete in minutes, not days.
- **Reproducibility**: Findings are actionable and verifiable.

This ADR defines the architecture, tooling ecosystem, severity policy, and operational boundaries for a future auditing engine capability in StellarForge CLI.

## Problem Statement

Enable StellarForge developers to automatically scan their Soroban smart contracts for vulnerabilities, dependency risks, and code quality issues before deployment, while ensuring:
- **Reproducibility**: The same codebase and tool versions produce identical findings.
- **Actionable findings**: Each finding includes severity, location, description, and remediation guidance.
- **Bounded false positives**: The engine distinguishes between advisory findings (potential issues) and critical findings (highly probable bugs).
- **Evidence retention**: Scan results are archived for audit and compliance purposes.
- **Non-blocking workflow**: Advisory findings do not block development; critical findings can be promoted to blocking based on project policy.

## Non-Goals (Out of Scope)

- **v1 implementation**: This ADR defines the architecture for a post-v1 feature. No auditing engine is built or shipped with v1.
- **Automatic vulnerability fixing**: The engine identifies issues but does not automatically patch code (though it may suggest fixes).
- **Security certification**: The engine provides advisory findings, not formal security certification or guarantees.
- **Runtime monitoring**: The engine analyzes contract source and WASM before deployment, not runtime behavior on-chain.
- **Third-party audit replacement**: Automated tools complement, but do not replace, professional security audits for high-value contracts.

## Constraints and Requirements

### Tool Selection and Integration

1. **Static analysis**: The engine integrates static analyzers that scan Rust source code for:
   - Unsafe code patterns (`unsafe` blocks, raw pointers).
   - Known vulnerability patterns (e.g., unchecked arithmetic, missing access control).
   - Code quality issues (unused variables, dead code).
   - Soroban-specific anti-patterns (unbounded storage growth, missing panic handling).

2. **Dependency scanning**: The engine checks `Cargo.lock` for:
   - Known CVEs in dependencies (via RustSec Advisory Database).
   - Outdated dependencies with available security patches.
   - Unmaintained or abandoned crates.

3. **WASM analysis**: The engine inspects compiled WASM bytecode for:
   - Unexpected imports or exports (potential backdoors).
   - Deviation from expected Soroban SDK patterns.
   - Binary size and complexity metrics.

4. **Fuzzing integration** (optional): The engine can invoke fuzzers (e.g., `cargo-fuzz`, Echidna-style property testing) to discover:
   - Panics or crashes from unexpected inputs.
   - Violations of contract invariants.

5. **Symbolic execution** (optional, future): Advanced tools (e.g., KLEE, Manticore) explore code paths symbolically to find:
   - Unreachable code.
   - Assertion violations.
   - Logic errors in conditional branches.

### Severity and Classification

1. **Severity levels**:
   - **Critical**: High confidence that this is a vulnerability leading to loss of funds, unauthorized access, or contract bricking. Example: "Unchecked arithmetic overflow in token transfer."
   - **High**: Likely vulnerability with significant impact, but may have false positives. Example: "Missing access control check on admin function."
   - **Medium**: Potential vulnerability or code quality issue. Example: "Unbounded loop over user-provided array."
   - **Low**: Code smell or best-practice violation. Example: "Unused function parameter."
   - **Informational**: No vulnerability, but worth noting. Example: "Contract uses experimental SDK feature."

2. **Classification taxonomy**:
   - **CWE mapping**: Findings are mapped to Common Weakness Enumeration IDs (e.g., CWE-190: Integer Overflow).
   - **OWASP Smart Contract Top 10**: Findings are tagged with OWASP categories where applicable.
   - **Custom Soroban categories**: Stellar-specific issues (e.g., "Soroban-001: Missing authorization check").

3. **False positive handling**:
   - Developers can mark findings as false positives or accepted risks with a comment in `stellarforge-audit.toml`:
     ```toml
     [[suppressions]]
     id = "CLIPPY-001"
     reason = "Safe in this context because input is validated earlier"
     expires = "2026-12-31"
     ```
   - Suppressions are reviewed periodically and expire to prevent stale exceptions.

### Report Format and Evidence Retention

1. **Report formats**:
   - **JSON**: Machine-readable format for CI/CD integration.
   - **HTML**: Human-readable report with syntax highlighting and navigation.
   - **SARIF**: Static Analysis Results Interchange Format for GitHub Code Scanning integration.
   - **Markdown**: Lightweight text format for PR comments or documentation.

2. **Report contents**:
   - Executive summary: Total findings by severity.
   - Detailed findings: Each includes:
     - Unique ID
     - Severity
     - CWE/OWASP classification
     - File, line number, and code snippet
     - Description and impact analysis
     - Remediation guidance
   - Dependency report: CVEs, outdated packages, and license compliance.
   - Metrics: Lines of code, cyclomatic complexity, test coverage.

3. **Evidence retention**:
   - Scan reports are saved to `.stellarforge/audits/` with timestamps.
   - Git-ignored by default (may contain sensitive code paths).
   - Optionally uploaded to a secure artifact store (e.g., S3, GitHub Artifacts) for long-term retention.
   - Reports include:
     - Git commit SHA
     - Tool versions
     - Timestamp
     - Scan configuration

### Reproducibility and Determinism

1. **Pinned tool versions**: The audit engine uses specific versions of all tools:
   - `cargo-clippy` (Rust linter)
   - `cargo-audit` (Dependency vulnerability scanner)
   - `cargo-fuzz` (Fuzzing harness)
   - Custom Soroban analyzers
   - Lock file: `stellarforge-audit-lock.json` pins tool versions.

2. **Docker/container isolation**: The audit engine runs in a reproducible container environment (e.g., Docker) to ensure:
   - Consistent Rust toolchain version.
   - No interference from host system state.
   - Same results across developer machines and CI.

3. **Deterministic analysis**: Static analyzers produce identical findings for the same input, regardless of execution order or parallelism.

### Integration and Workflow

1. **CLI commands**:
   - `stellarforge audit` — Run full audit and print summary.
   - `stellarforge audit --report html --output audit-report.html` — Generate HTML report.
   - `stellarforge audit --severity critical --fail-on critical` — Exit with error if critical findings exist (CI gate).
   - `stellarforge audit --diff` — Show only new findings since last scan.

2. **CI/CD integration**:
   - GitHub Actions workflow:
     ```yaml
     - name: Run StellarForge Audit
       run: stellarforge audit --report sarif --output audit.sarif --fail-on high
     - name: Upload SARIF to GitHub
       uses: github/codeql-action/upload-sarif@v2
       with:
         sarif_file: audit.sarif
     ```

3. **Pre-deploy gate** (optional):
   - `stellarforge deploy` can require a passing audit: `stellarforge deploy --require-audit`.
   - If audit findings exceed a threshold, deployment is blocked with: "Deployment blocked: 2 critical findings. Run `stellarforge audit` to review."

### Security and Trust Boundaries

1. **Toolchain trust**: The audit engine relies on trusted upstream tools:
   - Rust official toolchain (rustc, cargo)
   - RustSec Advisory Database (community-maintained)
   - Clippy (official Rust linter)
   - Custom Soroban analyzers (StellarForge-maintained)

2. **No code execution during audit**: The audit engine NEVER executes untrusted contract code on the host. WASM analysis is static only.

3. **Privacy**: Audit reports may contain sensitive code snippets. Users must control where reports are stored and who has access.

4. **Supply chain**: The audit engine verifies:
   - Lock file integrity (`Cargo.lock` matches `Cargo.toml`).
   - Dependency hashes against known-good registries (crates.io, vendored crates).

## Proposed Architecture

### High-Level Components

```
┌─────────────────────────────────────────────────────────────┐
│          Developer invokes: stellarforge audit               │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ▼
        ┌──────────────────────────────────────────┐
        │  Audit Coordinator                       │
        │  - Load project configuration            │
        │  - Resolve tool versions                 │
        │  - Run scanners in parallel              │
        │  - Aggregate findings                    │
        └──────────────┬───────────────────────────┘
                       │
           ┌───────────┼───────────────────┐
           │           │                   │
           ▼           ▼                   ▼
    ┌────────────┐ ┌────────────┐ ┌──────────────┐
    │  Clippy    │ │ Cargo      │ │  WASM        │
    │  Scanner   │ │ Audit      │ │  Analyzer    │
    │            │ │            │ │              │
    │  - Lints   │ │  - CVEs    │ │  - Imports   │
    │  - Unsafe  │ │  - Outdated│ │  - Size      │
    │    code    │ │    deps    │ │  - Patterns  │
    └────────────┘ └────────────┘ └──────────────┘
           │           │                   │
           └───────────┼───────────────────┘
                       │
                       ▼
        ┌──────────────────────────────────────────┐
        │  Finding Aggregator                       │
        │  - Deduplicate findings                   │
        │  - Apply suppressions                     │
        │  - Classify severity                      │
        │  - Enrich with remediation guidance       │
        └──────────────┬───────────────────────────┘
                       │
                       ▼
        ┌──────────────────────────────────────────┐
        │  Report Generator                         │
        │  - Render JSON / HTML / SARIF / Markdown │
        │  - Save to .stellarforge/audits/         │
        │  - Print summary to terminal             │
        └──────────────┬───────────────────────────┘
                       │
                       ▼
        ┌──────────────────────────────────────────┐
        │  Exit Code                                │
        │  - 0: No critical findings                │
        │  - 1: Critical or high findings (if gated)│
        └───────────────────────────────────────────┘
```

### Scanner Implementations

#### Clippy Scanner

**Purpose**: Catch common Rust code smells and unsafe patterns.

**Command**: `cargo clippy --message-format json -- -W clippy::all -W clippy::pedantic`

**Parsing**: Parse JSON output and map findings to our schema:
```json
{
  "id": "CLIPPY-001",
  "severity": "medium",
  "file": "src/lib.rs",
  "line": 42,
  "column": 10,
  "message": "This function is too complex",
  "code": "clippy::cognitive_complexity",
  "suggestion": "Consider refactoring into smaller functions"
}
```

#### Cargo Audit Scanner

**Purpose**: Detect known CVEs in dependencies.

**Command**: `cargo audit --json`

**Parsing**: Parse JSON output from RustSec database:
```json
{
  "id": "CVE-2023-1234",
  "severity": "high",
  "package": "some-crate",
  "version": "1.2.3",
  "patched_versions": ">=1.2.4",
  "description": "Buffer overflow in some-crate",
  "url": "https://rustsec.org/advisories/RUSTSEC-2023-1234"
}
```

#### WASM Analyzer

**Purpose**: Inspect compiled WASM for unexpected patterns.

**Implementation**: Custom analyzer using `wasmparser` crate:
- Parse WASM module.
- Check imports: Ensure only Soroban SDK functions are imported.
- Check exports: Verify contract entry points match expected signatures.
- Measure binary size and complexity.
- Flag suspicious patterns (e.g., calls to `panic!` without bounds checks).

**Findings**:
```json
{
  "id": "WASM-001",
  "severity": "informational",
  "file": "target/wasm32-unknown-unknown/release/contract.wasm",
  "message": "WASM binary size is 128 KiB (consider optimizing)",
  "suggestion": "Run `wasm-opt -Oz` to reduce size"
}
```

### Finding Aggregation and Deduplication

**Problem**: Multiple scanners may produce overlapping findings (e.g., Clippy and custom analyzer both flag the same `unsafe` block).

**Solution**:
- Assign unique IDs to findings based on file, line, and rule ID.
- If two findings have the same location and category, keep the higher-severity one.
- Group related findings (e.g., "5 occurrences of CWE-190 in this file").

### Suppression Mechanism

**Configuration**: `stellarforge-audit.toml`
```toml
[[suppressions]]
id = "CLIPPY-001"
file = "src/lib.rs"
line = 42
reason = "False positive: input is validated upstream"
expires = "2026-12-31"
approved_by = "alice@example.com"
```

**Enforcement**:
- When a finding matches a suppression, it is marked as "suppressed" in the report but still listed for transparency.
- Expired suppressions are flagged: "Suppression expired; re-review required."

### Report Generation

**HTML Report Structure**:
```html
<!DOCTYPE html>
<html>
<head>
  <title>StellarForge Audit Report</title>
</head>
<body>
  <h1>Audit Report</h1>
  <h2>Summary</h2>
  <ul>
    <li>Critical: 0</li>
    <li>High: 2</li>
    <li>Medium: 5</li>
    <li>Low: 12</li>
  </ul>
  <h2>Findings</h2>
  <div class="finding critical">
    <h3>Unchecked Arithmetic Overflow</h3>
    <p><strong>Severity:</strong> Critical</p>
    <p><strong>File:</strong> src/token.rs:42</p>
    <pre><code>let total = balance + amount; // May overflow</code></pre>
    <p><strong>Description:</strong> Addition operation does not check for overflow...</p>
    <p><strong>Remediation:</strong> Use `checked_add()` or enable overflow checks.</p>
  </div>
  <!-- More findings... -->
</body>
</html>
```

## Alternatives Considered

### Alternative 1: Integrate Existing Tools (MythX, Slither, etc.)

**Description**: Use established smart-contract auditing tools from other ecosystems (Ethereum, Solana).

**Pros**:
- Battle-tested on thousands of contracts.
- Large vulnerability databases.

**Cons**:
- Not designed for Rust or Soroban.
- Would require significant adaptation.

**Decision**: Rejected for MVP. Ethereum tools target Solidity, not Rust. Soroban-specific analyzers are more effective.

### Alternative 2: Manual Review Checklist Only

**Description**: Provide a checklist of security best practices for developers to review manually.

**Pros**:
- Zero tooling overhead.
- Simple to implement.

**Cons**:
- Not reproducible.
- Easy to skip or forget items.
- No evidence trail.

**Decision**: Rejected. Manual checklists complement, but do not replace, automated auditing.

### Alternative 3: Outsource to Third-Party Auditing Platforms

**Description**: Integrate with commercial auditing services (e.g., CertiK, OpenZeppelin Defender).

**Pros**:
- Professional-grade analysis.
- Insurance and certification options.

**Cons**:
- Adds cost and latency.
- Requires uploading code to third-party services.
- Not suitable for all projects (e.g., private contracts).

**Decision**: Accepted as complementary. StellarForge can integrate with third-party services via API, but the built-in engine should be self-hosted and free.

## Implementation Roadmap

### Phase 1: Architecture and Prototyping (Post-V1)
- Publish this ADR for maintainer review.
- Build a proof-of-concept audit engine that:
  - Runs Clippy and Cargo Audit.
  - Parses findings into a unified schema.
  - Generates a simple JSON report.

### Phase 2: WASM Analysis
- Implement custom WASM analyzer using `wasmparser`.
- Add checks for unexpected imports, large binary size, and suspicious patterns.

### Phase 3: Soroban-Specific Analyzers
- Build custom static analysis rules for Soroban contracts:
  - Missing authorization checks (`env.require_auth()`).
  - Unbounded storage iteration.
  - Panics in critical paths.

### Phase 4: Report Generation and UX
- Implement HTML and SARIF report generators.
- Add GitHub Code Scanning integration.
- Build CLI commands (`stellarforge audit`, `stellarforge audit --diff`).

### Phase 5: Suppression and Policy Management
- Implement suppression mechanism via `stellarforge-audit.toml`.
- Add expiration tracking and approval workflows.

### Phase 6: CI/CD Integration and Gating
- Write GitHub Actions workflow examples.
- Add `--fail-on` flag for severity gating.
- Integrate with `stellarforge deploy` as an optional pre-deploy check.

### Phase 7: Fuzzing and Symbolic Execution (Future)
- Integrate `cargo-fuzz` for property-based testing.
- Explore symbolic execution tools (KLEE, Manticore) for Rust.

## Decision

**Recommendation**: Approve this ADR as the architecture blueprint for a smart-contract auditing engine in a post-v1 release.

**Decision Owner**: StellarForge Core Team (requires maintainer consensus before implementation begins).

**Next Steps**:
1. Maintainer review and approval of this ADR.
2. Prototype Clippy and Cargo Audit integration to validate parsing and reporting.
3. Community RFC period for feedback on severity policy and report format.
4. Issue creation for Phase 1 implementation work.

## Open Questions

1. **Third-party tool licensing**: Are all integrated tools (Clippy, Cargo Audit) MIT/Apache-2.0 compatible?
   - **Recommendation**: Verify licenses before integration. All mentioned tools are open-source and compatible.

2. **Soroban-specific vulnerability database**: Should StellarForge maintain its own Soroban CVE database, or rely on RustSec?
   - **Recommendation**: Start with RustSec. Add Soroban-specific advisories if gaps are identified.

3. **Paid vs. free tiers**: Should advanced features (fuzzing, symbolic execution) be gated behind a paid tier?
   - **Recommendation**: No. Keep the auditing engine fully open-source and free. Advanced features can be optional plugins.

4. **Audit frequency**: Should audits run on every build, or only before deployment?
   - **Recommendation**: Developers run audits manually or in CI. Auto-audit on every build adds latency and noise.

## References

- [RustSec Advisory Database](https://rustsec.org/)
- [Clippy Lints](https://rust-lang.github.io/rust-clippy/master/)
- [SARIF Specification](https://sarifweb.azurewebsites.net/)
- [OWASP Smart Contract Top 10](https://owasp.org/www-project-smart-contract-top-10/)
- [CWE: Common Weakness Enumeration](https://cwe.mitre.org/)
- [Soroban Security Best Practices](https://developers.stellar.org/docs/learn/smart-contract-internals/security)
- ADR-0004: CLI Security Baseline
