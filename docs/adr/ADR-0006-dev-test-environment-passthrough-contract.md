# ADR-0006: Dev/Test Child-Process Environment Passthrough Contract

- **Status:** Proposed — awaiting maintainer decision (see [Decision record](#decision-record))
- **Date:** 2026-12-18
- **Decision owners:** StellarForge Core Team
- **Related work:** SW-124 / #305 (safe child environment allowlist), SW-125 / #306 (redaction of credential-like values), SW-158 / #339 (test process lifecycle), SW-279 / #535 (this decision)
- **Protected surface:** [environment.ts](../../src/dev/environment.ts) and [orchestrator.ts](../../src/dev/orchestrator.ts); command process orchestration; maintainer review required

## Context

`stellarforge dev` and `stellarforge test` never run project code directly. They resolve a child-process plan and spawn an external launcher (`npm`, `cargo`) whose own scripts then run project code. The environment those children inherit is therefore a security boundary: the CLI sits between a developer's (or CI runner's) ambient environment — which routinely holds unrelated credentials — and untrusted project scripts plus everything they spawn.

Today the CLI does **not** forward the ambient environment. It builds a child environment from a fixed allowlist, and separately collects non-allowlisted ambient values so they can be redacted from child output. That is intentional secret isolation.

The cost of the boundary is that a project cannot deliberately hand a *non-secret, project-specific* value (a service base URL, a feature flag, a non-credential port) to `stellarforge dev`/`test` through the CLI. Node templates can read a project `.env` only when the user opts in per command (for example `node --env-file=.env src/start.js` in the api-service README). Cargo and any custom command have no equivalent CLI-level mechanism.

This ADR documents the current contract, proposes an explicit opt-in for non-secret project variables, and records the security trade-offs. It is a decision document only: it does **not** authorize the implementation (see [Implementation follow-up](#implementation-follow-up)).

## Current contract (as implemented)

The behavior below is what ships today. It is the baseline any proposal must preserve.

### Base allowlist

[environment.ts](../../src/dev/environment.ts) defines `SAFE_ENVIRONMENT_KEYS`. Only these names are copied from the parent process into the child environment:

| Group | Keys |
| --- | --- |
| Executable/PATH resolution | `PATH`, `PATHEXT` |
| Windows shell/OS basics | `SystemRoot`, `ComSpec` |
| Home/temp directories | `HOME`, `USERPROFILE`, `TMPDIR`, `TMP`, `TEMP` |
| Rust/Cargo toolchain | `CARGO_HOME`, `RUSTUP_HOME`, `CARGO_TARGET_DIR` |
| Terminal/color behavior | `TERM`, `COLORTERM`, `NO_COLOR`, `FORCE_COLOR` |
| Runtime mode | `CI`, `NODE_ENV` |
| Service/network configuration | `PORT`, `API_HOST`, `API_PORT`, `BACKEND_PORT`, `STELLAR_NETWORK`, `STELLAR_HORIZON_URL`, `STELLAR_RPC_URL` |

Name matching is case-insensitive; the canonical spelling is emitted, which keeps the boundary portable across case-sensitive (POSIX) and case-insensitive (Windows) environments.

### Deterministic locale

`DETERMINISTIC_LOCALE_ENVIRONMENT` pins `LANG`, `LC_ALL`, and `LANGUAGE` after the allowlist copy, so tool output is stable regardless of the ambient locale. These values always win today and cannot be overridden.

### Why arbitrary variables are not inherited

Forwarding the whole parent environment would expose every credential present in the developer's shell or CI job (cloud tokens, registry credentials, SSH agent helpers, `*_SECRET` values) to project scripts and their descendants, and would make it more likely that a value surfaces in child output, CI logs, or a crash report. The allowlist keeps the child environment minimal and reviewable: it carries only what the supported toolchain needs to resolve executables, write temp files, and behave deterministically.

### Redaction

`collectRedactableEnvironmentValues()` collects non-allowlisted ambient values — every value of at least 8 characters, plus any value whose key matches the credential pattern (`SECRET`, `TOKEN`, `PASSWORD`, `PASSPHRASE`, `CREDENTIAL`, `PRIVATE_KEY`, `API_KEY`, `ACCESS_KEY`, `AUTH`). The orchestrator feeds those values into a line-buffered redactor so they are replaced with a placeholder before any child stdout/stderr line reaches the terminal. Complete lines are buffered before emission so a value split across stream chunks is still redacted as a whole.

### Template and script workflows

- **Node templates** read configuration from `process.env`; the generated `scripts` do not load an env file. `.env.example` documents the variables (placeholders only), and the READMEs show opt-in loading via `node --env-file=.env ...`.
- **Cargo/smart-contract** projects build and test with `cargo`; the template documents no env-file mechanism.
- **Custom commands** have no CLI-level mechanism at all.

The net effect: the allowlist covers `STELLAR_*`, `PORT`, and `API_*` service variables, but a project that needs any *other* name (its own service URL, a feature flag, a non-credential token-free setting) has no supported way to reach the child through the CLI.

## Requirements for a proposal

1. Secret-bearing variables remain excluded by default.
2. Project-specific variables require **explicit opt-in** — nothing is forwarded or loaded implicitly.
3. Precedence between ambient process environment, project env files, and command defaults is deterministic and documented.
4. Behavior is specified cross-platform (case sensitivity, path handling, line endings, encoding).
5. Redaction behavior is defined and reflected in the [threat model](../architecture/threat-model.md).
6. Code-injection-sensitive runtime flags (`NODE_OPTIONS` and equivalents) are never forwarded.
7. Credential-like values have a defined, explicit channel that is never logged.

## Proposed contract (recommended)

Adopt a project-declared opt-in with two cooperating mechanisms — an explicit **passthrough name allowlist** and an explicit **env-file list** — configured in `stellarforge.config.json` at schema **version 2**. Schema version 1 remains valid and is unchanged; it simply exposes no passthrough.

### Configuration surface

```json
{
  "version": 2,
  "network": "testnet",
  "dev": {
    "environment": {
      "passthrough": ["MY_SERVICE_URL", "FEATURE_FLAGS"],
      "envFiles": [".env.dev"]
    }
  },
  "test": {
    "environment": {
      "passthrough": ["TEST_SERVICE_URL"],
      "envFiles": [".env.test"]
    }
  }
}
```

- `dev`/`test` are optional; each is scoped to the corresponding command.
- `passthrough` is a list of variable **names** (never values).
- `envFiles` is a list of project-root-relative file paths.
- A command with no `dev`/`test` block behaves exactly as it does today.
- Because unknown fields are rejected and `version` is a compatibility guard (per [ADR-0005](ADR-0005-project-configuration.md)), adding these fields requires schema version `2`; a `1.x` CLI rejects a `2` config rather than misreading it.

### Opt-in mechanisms

1. **Passthrough allowlist** — the CLI forwards only the names listed in `passthrough`, and only if present in the parent environment. Names that are absent are silently omitted (not an error). This replaces "forward everything" with "forward this reviewed list".
2. **Env files** — the CLI reads only the files listed in `envFiles`, resolves each inside the project root, and merges its values. Nothing is auto-discovered and no `.env` is read implicitly.

### Precedence

For a given variable, the effective value is chosen highest-first. Project declarations outrank ambient environment, so a developer's shell cannot silently shadow committed project intent.

| Rank | Source | Notes |
| --- | --- | --- |
| 1 | Deterministic locale (`LANG`, `LC_ALL`, `LANGUAGE`) | Fixed; not overridable by the contract |
| 2 | Env files from `envFiles`, in listed order | Later file wins over earlier; duplicate keys **within** one file are rejected |
| 3 | `passthrough` names resolved from the parent process environment | Forwarded only when present |
| 4 | Base allowlist inherited from the parent environment (`SAFE_ENVIRONMENT_KEYS`) | Today's behavior |
| 5 | Child/command defaults | The app's own defaults; always lowest, visible only to the child |

Worked example:

| Variable | Parent env | `.env.dev` | Result |
| --- | --- | --- | --- |
| `MY_SERVICE_URL` | `https://parent.example` | `http://127.0.0.1:8080` | `http://127.0.0.1:8080` (file wins) |
| `FEATURE_FLAGS` | `off` | `on` | `on` (file wins) |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` | — | inherited via base allowlist |

### Cross-platform behavior

- **Name comparison** is case-insensitive on every platform for policy decisions (allow, deny, duplicate detection), and the declared/canonical spelling is emitted. This mirrors the existing `copySafeValue` normalization and prevents a Windows-only bypass such as `node_options` slipping past a `NODE_OPTIONS` deny rule.
- **Env-file format** is a deliberately small, CLI-defined grammar (not shell syntax): UTF-8 with an optional single leading BOM; `LF` and `CRLF` both accepted; `KEY=VALUE` lines; blank lines and `#` comments ignored; optional single or double surrounding quotes; no interpolation, no `export ` prefix, no escape processing. Unquoted values are trimmed; quoted values preserve their inner content.
- **Integrity limits**: each env file is a regular file (not a symlink, not a directory), no larger than 64 KiB (aligned with the config limit), and contains no NUL bytes. Reads reuse the config loader's inspect-then-read-on-descriptor policy so a path swapped for a symlink is rejected.
- **Path handling**: `envFiles` entries are project-root-relative POSIX-style paths. Absolute paths, `..` escapes, and any target resolving outside the project root are rejected. Two entries resolving to the same file are rejected as ambiguous (relevant on case-insensitive filesystems).
- **No shell**: env files are parsed in-process; nothing is passed to a shell, so shell quoting/expansion rules never apply.
- Windows specifics (`PATH`, `PATHEXT`, `SystemRoot`, `ComSpec`) keep their existing base-allowlist behavior and are not definable through the contract.

### Credential handling

Credential-like variables are **not** forwarded by name and are **not** accepted inline. The single defined channel is an explicitly declared env file, which should be git-ignored.

- A `passthrough` name matching the credential pattern is **rejected** at load (fail closed). Credentials are never inherited from the ambient environment by name.
- Inline `env` values in `stellarforge.config.json` are **not part of this contract**; the config surface stays non-secret as decided in [ADR-0005](ADR-0005-project-configuration.md).
- Credential-like keys **inside a declared env file** are permitted, because that is the only explicit, non-logged channel. Their values are always redacted (see below), never echoed in errors or logs, and the file is expected to be git-ignored. The CLI does not print the value or the file contents, before or after a failure.

### Denied keys

Regardless of declaration, the contract may not define or override:

- **Injection-sensitive runtime flags**: `NODE_OPTIONS`, `NODE_REPL_EXTERNAL_MODULE`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, `DYLD_INSERT_LIBRARIES`, `DYLD_LIBRARY_PATH`, `BASH_ENV`, `ENV`, `PERL5OPT`, `RUBYOPT`.
- **Toolchain, environment resolution, and terminal determinism**: `PATH`, `PATHEXT`, `SystemRoot`, `ComSpec`, `HOME`, `USERPROFILE`, `TMPDIR`, `TMP`, `TEMP`, `CARGO_HOME`, `RUSTUP_HOME`, `CARGO_TARGET_DIR`, `TERM`, `COLORTERM`, `NO_COLOR`, `FORCE_COLOR`, `CI`, and the deterministic locale keys.

The service/network keys (`STELLAR_*`, `PORT`, `API_HOST`, `API_PORT`, `BACKEND_PORT`) and `NODE_ENV` remain overridable, because they are legitimate non-secret project configuration. A denied key in `passthrough` or in an env file produces a validation error (exit code `2`) that names the variable only — never its value. The deny list is explicit and may only be extended by review, never weakened by default.

### Redaction

Redaction is extended so the contract cannot widen the environment without widening redaction:

- Every value the contract injects — from `passthrough` and from every declared env file — is added to the redaction set **regardless of length**, in addition to the existing non-allowlisted ambient capture.
- Env-file parsing never logs file contents, and validation errors name keys only.
- The existing line-buffered redactor continues to apply to child stdout/stderr, keeping the "complete line before emission" guarantee that lets a value split across chunks be redacted whole.
- A value longer than the 64 KiB line-buffer bound, or emitted on a stream that never produces a newline, remains a residual risk carried over from the current design.

## Alternatives considered

1. **Forward the entire parent environment.** Rejected: it defeats the secret-isolation boundary and hands project scripts every credential in the shell or CI job. Explicitly out of scope.
2. **Auto-load `.env` files with no declaration.** Rejected: implicit loading turns any file in the project tree into environment injection and is explicitly out of scope.
3. **Per-invocation `--env KEY=VALUE` CLI flag.** Rejected for v1: values would land in shell history and the process list, and results would not be reproducible from source control. A per-invocation `--env-file <path>` flag is a plausible future addition (explicit, not automatic) but is unnecessary while a project-declared env-file list covers the credential-and-local-value case; deferring it keeps the surface small.
4. **Inline `env` values in `stellarforge.config.json` only.** Rejected as the sole mechanism: it forces non-secret values into a tracked file (acceptable) but gives no channel for local/credential values and no Node-`--env-file`-compatible workflow. It remains deliberately excluded.
5. **Document the current contract only, defer the mechanism.** Rejected: it leaves the stated project need (custom service URLs, feature flags, non-credential configuration) unaddressed for Cargo and custom commands.

## Security review and threat model

The proposal adds a **Dev/Test Environment Passthrough** threat entry to the [threat model](../architecture/threat-model.md#devtest-environment-passthrough), covering the case where a declared passthrough name or env file smuggles credential or injection-sensitive values into project scripts, descendants, or CI logs. Baseline mitigations are: opt-in only, an explicit deny list, a credential-in-file-only rule, mandatory redaction, no shell involvement, bounded/validated env-file parsing, and fail-closed validation. The redaction behavior above is part of that entry.

The proposal does not weaken the existing `SAFE_ENVIRONMENT_KEYS` boundary; it adds a reviewed, project-scoped extension on top of it.

## Consequences

### Positive

- Projects can pass non-secret, project-specific configuration to `dev`/`test` without the CLI inheriting ambient secrets.
- The forwarded set is explicit and reviewable in source control.
- Credential-like values gain one defined, non-logged channel (a declared, git-ignored env file).
- Behavior is deterministic across platforms and reproducible from the config.

### Trade-offs

- A new, security-sensitive env-file parser and a schema version bump are introduced.
- Configuration that was previously "missing" can now be declared, so behavior depends on a new file plus an env file; both must be documented and tested.
- The deny list must be maintained as new injection vectors are identified.
- Long or newline-free secret values remain a residual redaction risk (unchanged from today).

## Decision record

The recommended decision is the contract in [Proposed contract](#proposed-contract-recommended): schema version 2 with a project-declared `passthrough` name allowlist plus an explicit `envFiles` list, credential-like variables channeled only through declared env files and always redacted.

| Item | Value |
| --- | --- |
| Decision | Recommended: versioned opt-in passthrough allowlist + explicit env files |
| Status | **Proposed** — not yet accepted |
| Decision owner | StellarForge maintainer (`@dDevAhmed`, owner of `docs/adr/` and `src/dev/`) |
| Recorded on | 2026-12-18 (proposal opened) |
| Effect | No implementation is authorized until a maintainer records Accept / Reject / Modify below |

Maintainer sign-off (required before implementation work is opened):

- [ ] Accept as written
- [ ] Accept with modifications (record below)
- [ ] Reject (record rationale below)
- [ ] Defer

Decision notes:

> _(reserved for the maintainer decision and rationale)_

## Verification evidence reviewed

- [environment.ts](../../src/dev/environment.ts): `SAFE_ENVIRONMENT_KEYS`, `DETERMINISTIC_LOCALE_ENVIRONMENT`, `buildSafeChildEnvironment`, `collectRedactableEnvironmentValues`, `isCredentialEnvironmentKey`.
- [orchestrator.ts](../../src/dev/orchestrator.ts): child environment construction and line-buffered redaction.
- [project.ts](../../src/dev/project.ts) and [project.ts](../../src/testing/project.ts): npm/Cargo dev and test process plans, which consume the shared child environment.
- Generated template scripts and examples: `templates/*/.env.example`, the Node template READMEs (opt-in `node --env-file=.env`), and the smart-contract README (Cargo workflow).
- Existing coverage: the dev/test orchestration tests and the template `.env.example` safety/drift test, which already constrain placeholder-only values and git-ignore rules.

## Example project A — Node (basic app)

A Node project that needs its own service URL and a feature flag, without leaking ambient secrets.

```text
my-node-app/
├── .env.dev                 # declared, committed (non-secret local values)
├── .env.local               # declared, git-ignored (may hold a local credential)
├── .gitignore               # .env  /  .env.*  /  !.env.example
├── package.json             # "scripts": { "dev": "node src/index.js", "test": "node --test" }
├── src/index.js             # reads process.env.MY_SERVICE_URL, process.env.FEATURE_FLAGS
└── stellarforge.config.json
```

```json
{
  "version": 2,
  "dev": {
    "environment": {
      "passthrough": ["MY_SERVICE_URL", "FEATURE_FLAGS"],
      "envFiles": [".env.dev", ".env.local"]
    }
  },
  "test": {
    "environment": {
      "passthrough": ["MY_SERVICE_URL"],
      "envFiles": [".env.test"]
    }
  }
}
```

```dotenv
# .env.dev  (committed; non-secret)
MY_SERVICE_URL=http://127.0.0.1:8080
FEATURE_FLAGS=on
```

```dotenv
# .env.local  (git-ignored; value is redacted from all output)
# DB_PASSWORD=...        # allowed here, never echoed
```

Running `stellarforge dev` from the project root spawns `npm run dev` with `MY_SERVICE_URL=http://127.0.0.1:8080`, `FEATURE_FLAGS=on`, the base allowlist values, and the pinned deterministic locale. A variable named in `passthrough` but absent from the shell is simply omitted. A `passthrough` entry such as `NODE_OPTIONS` or `DB_PASSWORD` is rejected with exit code `2`.

## Example project B — Cargo (smart contract)

A Cargo workspace that wants a non-secret test endpoint and standard Rust logging, which the current contract has no CLI-level way to provide.

```text
my-contract/
├── .env.test                # declared, committed (non-secret)
├── Cargo.toml               # [workspace]
├── contracts/hello/
│   └── src/test.rs          # reads env::var("CONTRACT_TEST_RPC_URL") for a mock endpoint
└── stellarforge.config.json
```

```json
{
  "version": 2,
  "test": {
    "environment": {
      "passthrough": ["RUST_LOG"],
      "envFiles": [".env.test"]
    }
  }
}
```

```dotenv
# .env.test  (committed; non-secret)
CONTRACT_TEST_RPC_URL=https://soroban-testnet.stellar.org
RUST_LOG=info
```

Running `stellarforge test` from the workspace root spawns `cargo test` with `CONTRACT_TEST_RPC_URL` and `RUST_LOG` merged above the base allowlist (including `CARGO_HOME`, `RUSTUP_HOME`, `CARGO_TARGET_DIR`), and the pinned deterministic locale. Declaring `LD_PRELOAD` or `DYLD_INSERT_LIBRARIES` produces a validation error naming the variable only.

## Implementation follow-up

This ADR authorizes no code change. Once the [Decision record](#decision-record) is accepted, a separate implementation issue (with its own acceptance criteria) should cover, at minimum:

- schema version 2 with the `dev`/`test` `environment` block, keeping version 1 valid;
- the env-file loader (grammar, integrity limits, containment, no-shell parsing);
- the deny list and credential-name rejection with value-free errors;
- extending redaction so all contract-injected values are redacted regardless of length;
- unit, platform, and hostile-input tests (duplicate keys, oversized/NUL/binary files, symlinks, escapes, BOM, CRLF, case collisions) plus dev/test orchestration coverage;
- reference documentation (a version 2 section in [configuration.md](../reference/configuration.md) and a `dev`/`test` note in [commands.md](../reference/commands.md)) and a `minor` changeset for the new opt-in capability.

Until that decision is recorded, `src/dev/environment.ts`, the command process orchestration, and the safe child-environment boundary remain unchanged.
