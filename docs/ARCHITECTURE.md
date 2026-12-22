# Architecture and operator guide

## Browser walkthrough

The static app talks directly to Stellar Testnet. It implements fee sponsorship using a fresh, disposable sponsor for each browser session. The issuer, sponsor and recipient are simulated roles on one device. No shared server has access to a recipient key, a proving witness or the operator's treasury in this flow.

1. **Enrollment.** The browser creates a random synthetic credential and a fresh program identifier. A 256-leaf tree has one enrolled household in this walkthrough. The [agency console](#agency-console) enrolls a whole list. The [worker](../web/src/proof.worker.js) calls the [Rust prover](../zk-prover/src/browser.rs) with local entropy. The private values are removed from the persisted session once the proof has been built. This is a demonstration of the claim protocol. A real issuer must vet people, prevent duplicate enrollment and securely deliver individual paths.
2. **Account and sponsor.** Friendbot funds the separate sponsor. The sponsor deploys an [account](../contracts/passkey-account/src/lib.rs) whose constructor sets the P-256 public key, vault, origin and RP ID hash. The recipient smart account needs no XLM. Browser-key mode uses a non-exportable WebCrypto signing key. Passkey mode checks the WebAuthn assertion including the challenge, relying party, origin, user presence and verification flags. It expects the standard limited-verification JSON prefix. These are separate account modes. Delegated keys have expiry, use count and vault checkout restrictions.
3. **Funding.** The [browser client](../web/src/ledger.js) creates a program in the [vault](../contracts/sovereign-vault/src/lib.rs). It uses the CAP-84 muxed contract address with an explicit `fund_program_muxed` invocation. A transfer alone does not credit a program. The USDC path adds a trustline and performs a strict-receive payment for five test dollars at a maximum of 50 test XLM. The [Testnet issuer](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) is pinned. Programs use a single asset. Never combine raw XLM and USDC global totals into a monetary amount.
4. **Claim.** Soroban verifies a BN254 Groth16 proof with the root, nullifier, program/epoch/denomination hash and recipient hash as public inputs. A spent nullifier stops repeat claims per credential and epoch. The vault accepts only the reduced 32-byte encoding of a nullifier, because larger encodings of the same field element would verify too. Merkle nodes and nullifiers use circom-compatible Poseidon. The vault credits a fixed voucher. Proof generation timing is distinct from network confirmation.
5. **Checkout.** A simulation checks the requested amount and merchant category. A rejection at this stage consumes no fee and has no transaction hash. For an eligible payment the client checks the invocation, obtains recipient authorization, simulates the signed entry in enforcement mode and sends the sponsored transaction. The merchant receives the program asset directly. A ledger confirmation precedes the success message.
6. **Evidence.** `/?receipt=PROGRAM_ID` reads `get_program` from Stellar RPC using a public simulation source. Program state supplies the token, policy, expiry, governance threshold and totals. Unclaimed = funded − claimed − returned. Outstanding = claimed − settled. The check is an accounting identity over the contract state. Transaction links in the live session and saved runs offer additional evidence. Exported JSON omits recipient records.

## Agency console

`/?agency` runs the same contract calls for a list of up to 256 households. It needs no contract change, because the vault stores only a Merkle root.

1. **Import.** [`roster.js`](../web/src/roster.js) parses the list in the browser and looks for repeats. An equal ID number counts as a repeat however it is punctuated, in Latin, Arabic-Indic or Persian digits. National, refugee, passport and similar ID columns are recognized by heading. Without headings, values with six or more digits are treated as IDs unless they look like a phone number or a date. Shared phones, equal references and similar spellings are hints. Two rows with different ID numbers are never matched on name alone. A person resolves every match, so nobody is dropped automatically. Numbers that Excel has shortened to `1.04E+11` are reported and not compared. ID and phone numbers are not stored.
2. **Commit.** Each household gets a random 128-bit seed. The [prover](../zk-prover/src/request.rs) derives a secret and salt from it, builds the Poseidon tree and returns one path per household. Only the root is sent to Stellar.
3. **Hand out.** A claim link holds the program number, leaf index, seed and path, all after the `#`. Empty levels of the tree are left out to keep the QR code small. Cards can be shown, printed or exported as CSV.
4. **Claim.** `/?claim#…` recomputes the root and compares it with the vault, then checks whether the marker is spent, before creating anything. The household's browser makes its own sponsor and smart account, so claims from one list do not share a fee payer. The address then drops the voucher code.
5. **Follow.** The console, the live totals page and the donor report read totals from program state and activity from contract events. Stellar RPC keeps events for about a week. The recorded run has a saved copy.
6. **Report.** `/?report=PROGRAM_ID` builds a printable donor report from the same public data. [`summary.js`](../web/src/summary.js) compares the listed payments with the vault total and says so when older entries are missing. The browser remembers events it has read, because RPC drops them after about a week. Details typed by the agency stay in its browser and are shown only there and in its printed copy.

### Assisted checkout

`/?assist` serves people without a smartphone. A staff member or shop scans the printed card, and [`card.js`](../web/src/card.js) derives a fee sponsor, a P-256 signing key and an account address from the card's seed. Any phone that scans the card therefore finds the same voucher and its remaining balance. After each payment the phone deletes its session. Camera frames are read locally.

This trades security for access. When a household claims on its own phone, a new key is made there, and the card stops working. When a card is used through assisted checkout, the card stays the key: anyone who has scanned, copied or exported it can spend what is left, only at approved shops. The checkbox confirming that the household agrees is a reminder for staff and is not enforced by the vault. Payments need a connection, because an offline shop could not tell whether a voucher was already spent. **Make a demo card** publishes a small eight-card Testnet program from the visitor's own browser, so the page can be tried alone.

Each transaction hash is saved before the transaction is sent, so publishing and claiming both resume after a closed tab.

## Privacy and limitations

- In the agency console, donors and the public see that some enrolled household claimed. They do not see which one. The agency is different: it creates the private voucher codes, so it can compute each household's marker until it clears them, and so can anyone holding a copy of a card, the CSV or an opened backup. A design where households create their own secrets at enrollment would remove this.
- Small lists, claim timing and a known wallet address can still identify a household. The console's privacy meter only reflects the size of the list: weak below ten households, good from ten, strong from fifty. It is a prompt to think and not a guarantee.
- A claim card is a bearer credential. The agency can print it again until it clears the private codes, but the lost copy keeps working and the first to use it wins. Cancelling a lost card would need a new vault function. The household list and cards live in one browser profile, unencrypted. **Save backup** exports them, with the disposable sponsor key, as a file encrypted with AES-256-GCM under a password (PBKDF2-SHA-256, 600,000 rounds). A forgotten password cannot be recovered. Anyone with the file and password can spend unclaimed cards.

- The public ledger exposes addresses, amounts, timestamps, program identifiers and claim markers. A single household in a demonstration pool is readily linkable. The protocol avoids submitting the underlying household registry. It does not hide payment metadata or guarantee anonymity.
- The browser stores one Testnet session in IndexedDB, including the disposable sponsor key. A reload can recover it. Clearing browser data or starting another session can permanently lose access. Other tabs on the same origin share that session. Use separate browser profiles for independent demos.
- One operator generates the Groth16 parameters from system randomness that is never saved. Anyone holding that randomness could forge proofs, so this still trusts the operator. It cannot be reproduced, so the public parameters are committed with each deployment. Before real use, run a multi-party ceremony and use independently audited contracts, enrollment, key custody and setup before considering a real deployment.
- The first Testnet vault (`CCAAII6G…NBEH`) accepted altered nullifiers and forgeable eligibility proofs. It is superseded. The current vault rejects altered nullifiers, and its circuit replaces the reversible hash and published setup seed.
- Shelter, education and wellness are valid categories in the vault, but this deployment has registered shops only for food, medicine, software and travel. The app shows the first shop as "Fresh Grocer". Its registered name in the vault is longer, as the deployment manifest records.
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
