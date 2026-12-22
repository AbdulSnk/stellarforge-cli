# {{projectName}}

Generated with the StellarForge `smart-contract` template.

This is an intentionally small, non-custodial Soroban starter. It does not manage assets, balances, authorization, or deployment credentials.

## Compatibility contract

This workspace is validated against the following toolchain contract:

- Rust 1.84.0 (minimum supported toolchain; recorded as `rust-version` in `Cargo.toml`);
- Cargo 1.84.0 (shipped with Rust; enforced by `stellarforge doctor`);
- Rust edition 2021;
- soroban-sdk 26.x from `[workspace.dependencies]`;
- Wasm target `wasm32v1-none`;
- Stellar CLI >=27.1.0, the baseline checked by `stellarforge doctor`.

Compatibility with toolchains or CLI releases outside this contract has not been validated. Building the Wasm artifact requires no secret material, signing identity, or network credentials.

## Requirements

- Rust 1.84.0 or newer (minimum validated: 1.84.0)
- Cargo 1.84.0 or newer (shipped with Rust)
- `wasm32v1-none` target
- Stellar CLI >=27.1.0

Check the versions and installed target:

```bash
rustc --version
cargo --version
stellar version --only-version
rustup target list --installed
```

Install the Rust target when needed:

```bash
rustup target add wasm32v1-none
```

## Test

```bash
cargo test
```

## Build

From the workspace root, run the Stellar CLI contract build:

```bash
stellar contract build
```

That command compiles the `stellarforge-starter-contract` crate for the `wasm32v1-none` target using the release profile in `Cargo.toml`. The generated artifact is written to:

```text
target/wasm32v1-none/release/stellarforge-starter-contract.wasm
```

`stellarforge deploy` requires this prebuilt artifact and verifies that exact path before invoking the Stellar CLI; it does not build the contract for you. The artifact must be a valid WebAssembly module carrying the Soroban contract metadata emitted by this `wasm32v1-none` build, not a generic Wasm module.

## Testnet identity and funding prerequisites

Deployment is Testnet-only. StellarForge accepts only a named Stellar CLI identity alias in `stellarforge.config.json` or `--source`. Create and fund a local identity on Testnet, then verify its public address:

```bash
stellar keys generate <local-identity> --network testnet --fund
stellar keys fund <local-identity> --network testnet
stellar keys address <local-identity>
```

Replace `<local-identity>` with an alias matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, such as `deployer`. `stellar keys address` prints the public `G...` Testnet address. Keep enough Testnet XLM for fees and contract storage; Friendbot is Testnet-only.

Never put secret keys (`S...`), seed phrases, or private key material in `stellarforge.config.json`, README files, logs, issues, chat, or shell commands. Do not paste seed phrases into any shared channel. If an identity is missing or unfunded, fund it with Testnet Friendbot and retry; if an alias is rejected, use a named alias rather than a raw key or path. If a deployment network is rejected, use `--network testnet`. For the full safe remediation sequence, see the repository's Stellar Testnet identity and funding prerequisites guide.

## Testnet deployment

Build first, then deploy the generated Wasm with an identity you created outside this repository. Choose an alias that is valid for your local Stellar configuration; `my-contract` is used below only as an example.

```bash
stellar contract deploy \
  --wasm target/wasm32v1-none/release/stellarforge-starter-contract.wasm \
  --source <local-identity> \
  --network testnet \
  --alias my-contract
```

Invoke the starter after deployment:

```bash
stellar contract invoke \
  --id my-contract \
  --source <local-identity> \
  --network testnet \
  -- hello --name StellarForge
```

## Troubleshooting

- Missing target: `rustup target add wasm32v1-none`, then verify with `rustup target list --installed`.
- Missing or unsupported Rust toolchain: install Rust 1.84.0 (for example with `rustup toolchain install 1.84.0`), verify with `rustc --version`, and run `stellarforge doctor`.
- Missing or unsupported Stellar CLI: install or update to 27.1.0 or newer, then verify with `stellar version --only-version`.
- Missing or stale artifact after source changes: run `stellar contract build` again and confirm `target/wasm32v1-none/release/stellarforge-starter-contract.wasm` exists and is fresher than `Cargo.toml`, `Cargo.lock`, `rust-toolchain`, `rust-toolchain.toml`, `.cargo/config`, `.cargo/config.toml`, and the files under `contracts/`. StellarForge checks both timestamps and a bounded content fingerprint of these build inputs, so changes are detected even when timestamps are preserved or coarse.
- Incompatible Wasm artifact: a generic valid Wasm module is rejected. Rebuild with `stellar contract build` so the artifact contains the Soroban metadata sections produced for `wasm32v1-none`.
- Unfunded or missing identity: create and fund a Testnet identity with `stellar keys generate <local-identity> --network testnet --fund` (or `stellar keys fund <local-identity> --network testnet`), and verify the public address with `stellar keys address <local-identity>` without exposing secret keys or seed phrases.
- The Wasm artifact path must be a regular file inside this workspace; do not replace it with a symbolic link or an arbitrary filesystem path.

## Dependency and lockfile policy

This starter does not ship a `Cargo.lock`; the first build creates one. Review and commit lockfile changes with dependency updates. Change the Soroban SDK requirement only after checking it against the Rust target, Wasm target, and Stellar CLI versions above.

Do not commit private keys, secret seeds, signing credentials, or production deployment material. Use locally managed Stellar identities or your approved secret-management workflow.

This starter targets Stellar Testnet only; it does not configure or claim Mainnet or hosted deployment support.

## Offline smoke coverage

The `rustup`, `cargo`, and `stellar` commands in this README require locally installed external tooling and are exercised with safe command mocks; no contract is built or deployed by the offline smoke test. Testnet deployment and invocation require a configured Stellar identity and live Testnet access, so those commands are not executed against a network by the smoke test. No credentials are used or stored.
