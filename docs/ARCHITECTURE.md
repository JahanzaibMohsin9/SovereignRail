# Architecture and operator guide

## Browser walkthrough

The static app talks directly to Stellar Testnet. It implements fee sponsorship using a fresh, disposable sponsor for each browser session. The issuer, sponsor and recipient are simulated roles on one device. No shared server has access to a recipient key, a proving witness or the operator's treasury in this flow.

1. **Enrollment.** The browser creates a random synthetic credential and a fresh program identifier. A 256-leaf tree has one enrolled household in this walkthrough. The [worker](../web/src/proof.worker.js) calls the [Rust prover](../zk-prover/src/browser.rs) with local entropy. The private values are removed from the persisted session once the proof has been built. This is a demonstration of the claim protocol. A real issuer must vet people, prevent duplicate enrollment and securely deliver individual paths.
2. **Account and sponsor.** Friendbot funds the separate sponsor. The sponsor deploys an [account](../contracts/passkey-account/src/lib.rs) whose constructor sets the P-256 public key, vault, origin and RP ID hash. The recipient smart account needs no XLM. Browser-key mode uses a non-exportable WebCrypto signing key. Passkey mode checks the WebAuthn assertion including the challenge, relying party, origin, user presence and verification flags. It expects the standard limited-verification JSON prefix. These are separate account modes. Delegated keys have expiry, use count and vault checkout restrictions.
3. **Funding.** The [browser client](../web/src/ledger.js) creates a program in the [vault](../contracts/sovereign-vault/src/lib.rs). It uses the CAP-84 muxed contract address with an explicit `fund_program_muxed` invocation. A transfer alone does not credit a program. The USDC path adds a trustline and performs a strict-receive payment for five test dollars at a maximum of 50 test XLM. The [Testnet issuer](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) is pinned. Programs use a single asset. Never combine raw XLM and USDC global totals into a monetary amount.
4. **Claim.** Soroban verifies a BN254 Groth16 proof with the root, nullifier, program/epoch/denomination hash and recipient hash as public inputs. A spent nullifier stops repeat claims per credential and epoch. The vault accepts only the reduced 32-byte encoding of a nullifier, because larger encodings of the same field element would verify too. Merkle nodes and nullifiers use circom-compatible Poseidon. The vault credits a fixed voucher. Proof generation timing is distinct from network confirmation.
5. **Checkout.** A simulation checks the requested amount and merchant category. A rejection at this stage consumes no fee and has no transaction hash. For an eligible payment the client checks the invocation, obtains recipient authorization, simulates the signed entry in enforcement mode and sends the sponsored transaction. The merchant receives the program asset directly. A ledger confirmation precedes the success message.
6. **Evidence.** `/?receipt=PROGRAM_ID` reads `get_program` from Stellar RPC using a public simulation source. Program state supplies the token, policy, expiry, governance threshold and totals. Unclaimed = funded − claimed − returned. Outstanding = claimed − settled. The check is an accounting identity over the contract state. Transaction links in the live session and saved runs offer additional evidence. Exported JSON omits recipient records.

## Privacy and limitations

- The public ledger exposes addresses, amounts, timestamps, program identifiers and claim markers. A single household in a demonstration pool is readily linkable. The protocol avoids submitting the underlying household registry. It does not hide payment metadata or guarantee anonymity.
- The browser stores one Testnet session in IndexedDB, including the disposable sponsor key. A reload can recover it. Clearing browser data or starting another session can permanently lose access. Other tabs on the same origin share that session. Use separate browser profiles for independent demos.
- One operator generates the Groth16 parameters from system randomness that is never saved. Anyone holding that randomness could forge proofs, so this still trusts the operator. It cannot be reproduced, so the public parameters are committed with each deployment. Before real use, run a multi-party ceremony and use independently audited contracts, enrollment, key custody and setup before considering a real deployment.
- The first Testnet vault (`CCAAII6G…NBEH`) accepted altered nullifiers and forgeable eligibility proofs. It is superseded. The current vault rejects altered nullifiers, and its circuit replaces the reversible hash and published setup seed.
- This implementation tracks ledger time in seconds. Only unclaimed funds are eligible for the expiry clawback. The operator demonstrates the 2-of-3 ML-DSA-87 policy with locally held keys. Independent organizational custody remains future work.
- The program creator and merchant registry are distinct roles. Any Testnet user can make a demo program. A receipt confirms recorded contract activity and does not authenticate the organizer or certify that goods changed hands.
- The current Testnet can reset and persistent data can expire. The static evidence tab includes dated results and the recording. A real rollout needs lifecycle management, issuer authentication, audits and field testing.

## Optional operator tools

The read-only process runs on loopback and reads public state without operator keys.

```sh
npm ci --prefix relayer
npm start --prefix relayer
# GET http://127.0.0.1:8787/api/health
# GET http://127.0.0.1:8787/api/state?program=1001
```

Funding and emergency actions are operator CLI commands. Only use them with your own Testnet configuration. The HTTP API cannot sign transactions.

```sh
npm run operator --prefix relayer -- fund 1001 10000000
npm run operator --prefix relayer -- pause 1001
npm run operator --prefix relayer -- resume 1001
```

To create a separate Testnet fixture in a clean checkout, install Stellar CLI 30, Rust and Node 24. These commands create Testnet accounts, deploy contracts, exercise a baseline classic-account flow, upload the new account code and provision merchant trustlines. They replace the local deployment manifest and browser configuration. The browser tests then create fresh smart-account flows. Saved evidence refers to the original public deployment.

```sh
rustup target add wasm32v1-none wasm32-unknown-unknown
stellar contract build --package sovereign-vault
stellar contract build --package passkey-account
cargo build --release -p zk-prover
npm ci --prefix relayer
npm run deploy:testnet --prefix relayer
npm ci --prefix web
npm run dev --prefix web
```

Keep `.env.relayer.json`, `.env.judge-guardians.json` and `relayer/data/pk.bin` out of version control. Publish only the reviewed static output of `npm run build --prefix web`. Deployment writes the public proving parameters to `web/public/parameters.bin`. Commit that file with `web/src/judge.json`, `relayer/data/vk.json` and `deployment.testnet.json`. The browser build fails if they do not match the circuit. No treasury keys or operator endpoints belong in the hosting project.
