# Stellar Testnet Identity and Funding Prerequisites

This guide covers the local Stellar CLI identity and Testnet funding prerequisites for `stellarforge deploy`.

`stellarforge deploy` is **Testnet-only**. The exact supported network is `testnet`; Mainnet, Futurenet, local, and all other network values are rejected. Do not configure or deploy to Mainnet.

## Exact Testnet contract

StellarForge delegates signing and Testnet submission to Stellar CLI. For the supported deployment path:

- Stellar CLI version: `>=27.1.0` (checked by `stellarforge doctor`);
- Network name passed by StellarForge: `testnet`;
- Stellar Testnet network passphrase: `Test SDF Network ; September 2015`;
- Stellar Testnet Horizon endpoint: `https://horizon-testnet.stellar.org`;
- Stellar Testnet Friendbot endpoint: `https://friendbot.stellar.org`.

The project configuration stores only a named identity **alias**, never key material. The alias must match `^[A-Za-z][A-Za-z0-9_-]{0,63}$`. Public account addresses (`G...`) and secret keys (`S...`) are not valid aliases and are rejected by StellarForge.

## Identity and secret boundaries

| Value | Safe to share? | Use |
| --- | --- | --- |
| Named identity alias (for example `deployer`) | Yes, in `stellarforge.config.json` and `--source` | Tells Stellar CLI which local identity to use |
| Public Testnet account address (`G...`) | Yes, for funding and verification | Identifies the Testnet account |
| Secret key (`S...`) or seed phrase | **Never** | Stays in local Stellar CLI identity management only |

Do not paste seed phrases or secret keys into project configuration, issues, pull-request comments, logs, chat, or shared terminals. StellarForge never asks for them; it invokes `stellar contract deploy --source-account <alias> --network testnet` and lets Stellar CLI load the local identity.

## 1. Check prerequisites

```bash
stellarforge doctor
stellar version --only-version
rustup target list --installed
```

Confirm that Stellar CLI is `27.1.0` or newer, Rust is `1.84.0` or newer, and the `wasm32v1-none` target is installed. If the target is missing, run:

```bash
rustup target add wasm32v1-none
```

## 2. Create and fund a local Testnet identity

Choose a local alias that matches StellarForge's alias grammar. Generate an identity on Testnet and request Testnet funds in one step:

```bash
stellar keys generate deployer --network testnet --fund
```

If your installed Stellar CLI supports generating and funding separately, or the identity already exists but is unfunded, fund it with Testnet Friendbot funds:

```bash
stellar keys fund deployer --network testnet
```

Testnet funding requires an active Testnet account on Soroban-enabled Testnet. Keep enough Testnet XLM for transaction fees and contract storage; Friendbot provides a starter balance. Friendbot is for Testnet only and must never be used with Mainnet accounts or keys.

## 3. Verify without exposing secrets

Print the alias's public address:

```bash
stellar keys address deployer
```

The command prints a public `G...` Testnet address, not a secret. You can verify its Testnet balance from the public Horizon endpoint by replacing `<public-address>` with that printed address:

```bash
curl -s "https://horizon-testnet.stellar.org/accounts/<public-address>"
```

Only the public address belongs in this request. Do not include secret keys or seed phrases in URLs, shell history, issues, or logs. An account-not-found response means the identity has not been funded or does not exist on Testnet.

Add only the alias to `stellarforge.config.json` at the project root:

```json
{
  "version": 1,
  "network": "testnet",
  "identity": "deployer"
}
```

Then optionally validate the local deployment inputs without contacting Stellar or starting the deployment subprocess:

```bash
stellarforge deploy --network testnet --source deployer --preflight
```

StellarForge `--preflight` is local-only; it verifies the alias grammar, Testnet-only network, project layout, and generated Wasm artifact, but it does not prove the account is funded on-chain.

## Safe failure remediation

- **Identity rejected:** use a named alias such as `deployer`. Do not pass an `S...` secret key, `G...` public key, seed phrase, filesystem path, or option-like value.
- **Account not found or unfunded:** verify `stellar keys address deployer` returns the expected Testnet address, then run `stellar keys fund deployer --network testnet` or `stellar keys generate deployer --network testnet --fund`. Never paste the secret key while troubleshooting.
- **Wrong network or Mainnet rejection:** use `--network testnet` with a Testnet identity. StellarForge rejects Mainnet and Futurenet by design; do not relax or bypass that boundary.
- **Friendbot or Testnet connectivity failure:** retry later and verify access to `horizon-testnet.stellar.org` without printing environment dumps or credentials. Timeout does not confirm whether a transaction reached Testnet; check the result manually before retrying.
- **Secret accidentally exposed:** remove it from project files and history where possible, rotate or replace the key through your local Stellar CLI identity workflow, and follow [SECURITY.md](../../SECURITY.md) for vulnerability reporting. Never repeat the secret in a follow-up comment or issue.

## Related documentation

- [Quick Start](quick-start.md)
- [Troubleshooting](../reference/troubleshooting.md#deployment-identity-is-rejected)
- [Configuration Reference](../reference/configuration.md)
- [Command Reference](../reference/commands.md#stellarforge-deploy)
- [Installation](installation.md)
- [Security Policy](../../SECURITY.md)
