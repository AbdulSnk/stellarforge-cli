---
'@diginodes/stellarforge-cli': patch
---

Harden deployment artifact validation and document Testnet prerequisites: fingerprint all supported Cargo and toolchain build inputs (including optional `rust-toolchain`, `rust-toolchain.toml`, `Cargo.lock`, `.cargo/config`, and `.cargo/config.toml`) so stale artifacts are rejected even when timestamps are preserved or coarse; validate artifacts offline with the built-in WebAssembly engine plus the Soroban metadata sections emitted for `wasm32v1-none` so generic Wasm modules are rejected; and add a Testnet identity and funding prerequisites guide linked from Quick Start, troubleshooting, and the smart-contract template.
