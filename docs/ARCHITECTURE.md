# Architecture and operator guide

## Browser walkthrough

The static app talks directly to Stellar Testnet. It implements fee sponsorship using a fresh, disposable sponsor for each browser session. The issuer, sponsor and recipient are simulated roles on one device. No shared server has access to a recipient key, a proving witness or the operator's treasury in this flow.

1. **Enrollment.** The browser creates a random synthetic credential and a fresh program identifier. A 4,096-leaf tree has one enrolled household in this walkthrough. The [agency console](#agency-console) enrolls a whole list. The [worker](../web/src/proof.worker.js) calls the [Rust prover](../zk-prover/src/browser.rs) with local entropy. The private values are removed from the persisted session once the proof has been built. This is a demonstration of the claim protocol. A real issuer must vet people, prevent duplicate enrollment and securely deliver individual paths.
2. **Account and sponsor.** Friendbot funds the separate sponsor. The sponsor deploys an [account](../contracts/passkey-account/src/lib.rs) whose constructor sets the P-256 public key, vault, origin and RP ID hash. The recipient smart account needs no XLM. Browser-key mode uses a non-exportable WebCrypto signing key. Passkey mode checks the WebAuthn assertion including the challenge, relying party, origin, user presence and verification flags. It expects the standard limited-verification JSON prefix. These are separate account modes. Delegated keys are described under [spending passes](#spending-passes).
3. **Funding.** The [browser client](../web/src/ledger.js) creates a program in the [vault](../contracts/sovereign-vault/src/lib.rs). It uses the CAP-84 muxed contract address with an explicit `fund_program_muxed` invocation. A transfer alone does not credit a program. Any account can fund any open program, and the vault [records each donor's part](#donors-and-refunds). The USDC path adds a trustline and performs a strict-receive payment for five test dollars at a maximum of 50 test XLM. The [Testnet issuer](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) is pinned. Programs use a single asset. Never combine raw XLM and USDC global totals into a monetary amount.
4. **Claim.** Soroban verifies a BN254 Groth16 proof with the root, nullifier, program/epoch/denomination hash and recipient hash as public inputs. A spent nullifier stops repeat claims per credential and epoch. The vault accepts only the reduced 32-byte encoding of a nullifier, because larger encodings of the same field element would verify too. Merkle nodes and nullifiers use circom-compatible Poseidon. The vault credits a fixed voucher. Proof generation timing is distinct from network confirmation.
5. **Checkout.** A simulation checks the requested amount and merchant category. A rejection at this stage consumes no fee and has no transaction hash. For an eligible payment the client checks the invocation, obtains recipient authorization, simulates the signed entry in enforcement mode and sends the sponsored transaction. The merchant receives the program asset directly. A ledger confirmation precedes the success message.
6. **Evidence.** `/?receipt=PROGRAM_ID` reads `get_program` from Stellar RPC using a public simulation source. Program state supplies the token, policy, expiry, governance threshold and totals. Unclaimed = funded − claimed − returned. Outstanding = claimed − settled. The check is an accounting identity over the contract state. Transaction links in the live session and saved runs offer additional evidence. Exported JSON omits recipient records.

## Agency console

`/?agency` runs the same contract calls for a list of up to 4,096 households. The vault stores one Merkle root, whatever the size of the list.

1. **Import.** [`roster.js`](../web/src/roster.js) parses the list in the browser and looks for repeats. An equal ID number counts as a repeat however it is punctuated, in Latin, Arabic-Indic or Persian digits. National, refugee, passport and similar ID columns are recognized by heading. Without headings, values with six or more digits are treated as IDs unless they look like a phone number or a date. Shared phones, equal references and similar spellings are hints. Two rows with different ID numbers are never matched on name alone. A person resolves every match, so nobody is dropped automatically. Numbers that Excel has shortened to `1.04E+11` are reported and not compared. ID and phone numbers are not stored.
2. **Commit.** Each household gets a random 128-bit seed. The [prover](../zk-prover/src/request.rs) derives a secret and salt from it, builds the Poseidon tree and returns one path per household. Only the root is sent to Stellar.
3. **Hand out.** A claim link holds the program number, leaf index, seed and path, all after the `#`. Empty levels of the tree are left out to keep the QR code small. Cards can be shown, printed or exported as CSV. Four cards fill an A4 or Letter sheet and share their cut lines. They can carry two languages, the kinds of shop, and the last day to claim once the program is published.
4. **Claim.** `/?claim#…` recomputes the root and compares it with the vault, then checks whether the marker is spent, before creating anything. The household's browser makes its own sponsor and smart account, so claims from one list do not share a fee payer. The address then drops the voucher code.
5. **Follow.** The console, the live totals page and the donor report read totals from program state and activity from contract events. Stellar RPC keeps events for about a week. The recorded run has a saved copy.
6. **Report.** `/?report=PROGRAM_ID` builds a printable donor report from the same public data. [`summary.js`](../web/src/summary.js) compares the listed payments with the vault total and says so when older entries are missing. It does the same for guardian actions, which the vault numbers. **Download full audit JSON** holds every total, donor, shop, payment and guardian action with its transaction. The browser remembers events it has read, because RPC drops them after about a week. Details typed by the agency stay in its browser and are shown only there and in its printed copy.

### Assisted checkout

`/?assist` serves people without a smartphone. A staff member or shop scans the printed card, and [`card.js`](../web/src/card.js) derives a fee sponsor, a P-256 signing key and an account address from the card's seed. Any phone that scans the card therefore finds the same voucher and its remaining balance. After each payment the phone deletes its session. Camera frames are read locally.

This trades security for access. When a household claims on its own phone, a new key is made there, and the card stops working. When a card is used through assisted checkout, the card stays the key: anyone who has scanned, copied or exported it can spend what is left, only at approved shops. The checkbox confirming that the household agrees is a reminder for staff and is not enforced by the vault. A first payment with a card needs a connection. After that, a till can take the card [offline](#payments-without-a-connection) with limits. **Make a demo card** publishes a small eight-card Testnet program from the visitor's own browser, so the page can be tried alone.

Each transaction hash is saved before the transaction is sent, so publishing and claiming both resume after a closed tab.

### Self-enrollment

With a printed card, the agency makes the secret and could follow the claim until it clears the codes. `/?enroll` avoids that. The household's phone makes the seed, keeps it ([`enrollment.js`](../web/src/enrollment.js)), and shows a code holding `Poseidon(secret, salt)` and an optional reference. The agency adds the code to its list, and the prover puts the commitment in the tree as it is. The household gets back a link with only the leaf index and sibling hashes.

The nullifier comes from the secret, so the agency cannot compute it before or after a claim. It also cannot spend, cancel or replace that voucher, and only the household's recovery code can bring a lost one back. In a small program, timing and purchases may still give a household away. Both kinds of household can share one tree.

### Guardian controls

A program has three ML-DSA-87 (FIPS 204) guardian keys. The vault stores a SHA-256 fingerprint of each public key and a threshold of two. An approval carries the full key, and the vault compares it with the fingerprint first. For each action, [`governance.js`](../web/src/governance.js) builds the message locally from the vault address, program, action, arguments and governance counter. The [prover](../zk-prover/src/request.rs) signs it in WebAssembly, and the vault rebuilds the message and checks the signature with the CAP-87 host function. The counter rises after every action, so a signature works once.

| Action | Vault function | Effect |
| --- | --- | --- |
| Pause, resume | `pqc_set_paused` | Stops or allows claims and payments |
| New round | `pqc_update_root` | Raises the epoch, so each credential has one new nullifier |
| Cancel cards | `pqc_revoke_nullifiers` | Marks up to 20 nullifiers as cancelled per call |
| Approve, rename or stop a shop | `pqc_set_merchant` | Changes which shops this program pays. |
| Close early | `pqc_close_program` | Ends claims now, so unclaimed money can be returned |

The agency chooses who holds the keys. In the quick demo one browser makes all three, which shows the cryptography and the contract rules but not independent custody. With separate devices, two other guardians make their keys at `/?guardian` and send only the public halves. A short SHA-256 fingerprint lets both sides compare a key by phone.

Separate guardians pass a signing request as a link, a file or a loop of QR codes. There is no server in between. [`packet.js`](../web/src/packet.js) defines the text, which holds the vault, program, counter, changes, message bytes and signatures so far. The receiving device ([`ceremony.js`](../web/src/ceremony.js)) does not trust it. It rebuilds the message from the changes shown on screen, reads the counter and the guardian keys from the live vault, and refuses a request whose bytes or signatures differ. It then signs, and either sends the change with its own fee account or returns the request. The program on Testnet is a demonstration: nobody has verified that the people behind three devices are independent.

### Donors and refunds

The vault keeps what each donor gave a program. After claims close, anyone can call `refund_expired`. It needs no signature because it can pay only the donors on record, and it still works while a program is paused. Guardians can bring the closing date forward, but they cannot send the money anywhere else.

A donor's share is unclaimed × given ÷ funded. Rounding every share down would strand a few units, so the vault places all gifts end to end on a line and rounds the two ends of each gift instead. Neighbours share an end, so the shares add up to exactly the unclaimed total. The products use CAP-82 256-bit checked arithmetic. A donor whose account cannot receive the asset is skipped and can be tried again.

Entries are keyed by donor and not by position, so several donors can fund one program in the same ledger. Each entry names the donor before it, which lets `get_donors` list them all without relying on events.

The donor report shows the program's CAP-84 `W…` address, a QR code that opens `/?fund`, and a **Co-fund this relief pool** panel ([`cofunding.js`](../web/src/cofunding.js)). The browser makes a Testnet account for the visitor and gives XLM or USDC through `fund_program_muxed`. A visitor with Varial can use their own Testnet account instead ([`varial.js`](../web/src/varial.js)). The library loads only when asked for, the wallet must return the exact transaction it was shown, and the app never holds its key. A shop can also register a wallet address to be paid at. The donor table shows each gift with the share that would return if claims closed now. Sending tokens straight to the `W…` address does not fund the program, and the panel says so.

### Shops and bills

Seven default shops cover every category an agency can choose. The operator registers those. Guardians can add a local shop to one program, or stop a default shop there, without affecting other programs. `MerchantRegisteredEvent` records each change.

A payment can carry a bill number, which the vault accepts once a day at most. `open_bill` posts a payment request for ten minutes under a six-digit code.

`/?merchant` is a shop's till ([`till.js`](../web/src/till.js)). **Charge voucher** shows a QR code at once and posts the six-digit code to the ledger. The customer's voucher reads the bill, takes the shop's name from the vault and not from the code, and pays with the bill number. The till polls `get_bill_payment` about every two seconds, so it turns green whoever sent the payment. A printed card is scanned from the same bill. The day's total comes from public events. Bills, like payments, are public.

**Register a local shop** in the agency console collects a name, a kind and an account, and then two guardian signatures. A shop can also make its own test account at `/?merchant` and send the agency its public details.

### Working offline

A production build registers a [service worker](../web/src/sw.js) that stores the app, the prover, its parameters and the icons. After one visit with a connection, an officer can import a list, resolve repeats, build the tree, save a backup and print cards with no connection. The cards work once the program has been created and funded online. A page is only ever read from the current build's own cache. The previous cache stays for one more build, and only its content-named files under `/assets/` are used, by tabs opened before the update. [`update.mjs`](../web/tests/update.mjs) serves two builds in turn to check this. Hosting must use HTTPS or localhost. `npm run dev` does not register the worker.

### Payments without a connection

1. While online, the till saves which key signs for each claimed voucher or pass and what is left on it.
2. Offline, the customer scans the bill. Their device signs the exact `redeem_voucher` authorization ([`offline.js`](../web/src/offline.js)): vault, program, shop, amount, bill number, nonce and expiry ledger. It shows the result as a QR code.
3. The till ([`settle.js`](../web/src/settle.js)) checks the P-256 or Ed25519 signature, the bill, the saved balance, the pass limits and approvals it has already queued. It then shows **Verified offline · Queued for settlement**.
4. Online again, **Settle all now** sends one transaction per approval. The vault checks each one again.

A signature cannot show that the voucher was not spent elsewhere meanwhile. The shop carries that risk until it settles. It is limited to what the till last saw on the voucher, or to the pass limit, and an approval lapses after 17,280 ledgers, about a day. If a pass is cancelled before settlement, the vault refuses the payment and the shop is not paid. A till cannot check a voucher that was claimed after its last update.

### Languages

The claim, voucher, pass, assisted checkout, till and enrollment pages and the printed cards are in English, Spanish, French and Arabic, with a right-to-left layout for Arabic. English text is the key in [`lang/`](../web/src/lang), and a unit test fails when a phrase is missing. Native speakers have not reviewed the translations. The agency console, donor report and evidence pages are in English.

### Independent checks

`npm run judge` and the **Verify cryptographically** panel on the evidence page run the same seven checks ([`audit.js`](../web/src/audit.js)). They read recorded transactions from Horizon and current state from the Testnet RPC, verify the Groth16 proof with `@noble/curves` and the ML-DSA-87 signatures with `@noble/post-quantum`, and add up each recorded program from its donors, claims and shops. They simulate a repeat claim and a cancelled pass to see the refusals, and send no transactions. The personal-data check and the guardian event cover the last seven days, which is as far back as the RPC keeps events.

### Storage

Measured on Testnet with a three-guardian program. An entry may hold 64 KB, a contract 128 KB, and a transaction may write 129 KB.

| Item | Size |
| --- | --- |
| Vault contract | 43 KB |
| Guardian key fingerprints, three | 0.2 KB |
| Program totals | 1.0 KB |
| One donor with one gift | 0.4 KB |

Three full guardian keys would take 7.9 KB, which was most of what a program paid to store. The fingerprints have their own entry, so claims and payments do not rewrite them.

Testnet archives an unused entry after a week by default. The vault keeps an entry for 45 days when it writes one, which covers a month of claims and two weeks of refunds. Stellar restores an archived entry when a transaction needs it. Nobody who claims or pays is charged for the contract's own code. `npm run keep:alive --prefix relayer` extends the code and every entry that the recorded evidence used, and anyone can run it.

Storage prices rise steeply when the whole network stores more than its target, as Testnet did on 22 December 2026. A normal transaction can pay about 429 XLM. Above that, the app wraps it in a fee-bump transaction ([`fees.js`](../web/src/fees.js)), which has room for a larger fee.

### Cancelled cards and spares

Changing a leaf would change the path of other households and spoil their printed cards. Each program therefore commits a few sealed spare cards with the list: one per 20 households, at least three, as long as the tree has room. A full list of 4,096 has none.

Replacing a card has two parts. The guardians cancel the lost card's nullifier, and the agency hands out a spare. The root stays the same, and a replacement looks like any other claim. The pool pays only for the vouchers it was funded for, so a spare adds no money. A donor sees every cancellation in the report but has to trust the agency's count of spares.

A nullifier belongs to one round. Before the next round opens, the console cancels lost cards for that round too. If the vault records cancellations that this browser does not know about, for example after restoring an old backup, it refuses to open the round.

Cancelling works until a card is claimed. It cannot recover money already claimed by a finder.

### Spending passes

A household can share a bounded Ed25519 key with someone who shops for them. [`grant_session_key`](../contracts/passkey-account/src/lib.rs) stores the program, one shop, a total amount, a purchase count and a deadline in the household's own account contract. `__check_auth` enforces all five on each payment and refuses any other call. `revoke_session_key` ends the pass at once. The key travels after the `#` in a link, so anyone holding that link can use the pass within its limits.

### Side-by-side view

The console can show the household, shop and donor pages in frames beside the dashboard. They are the same pages at the same addresses, with the same Testnet transactions. The hosting policy allows framing by the site itself only.

### Tree size

A deeper tree makes proving slower and the public parameters larger. On-chain verification costs the same at every depth. Measured in desktop Chrome, median of several runs:

| Depth | Households | Proof | Parameters (compressed) |
| --- | --- | --- | --- |
| 12 | 4,096 | 1.2 s | 1,143 KB |
| 16 | 65,536 | 1.7 s | 1,657 KB |

Depth 12 was chosen because each phone downloads the parameters before its first claim, and 65,536 names would strain one browser tab. A larger program can be split. With the processor slowed four times, depth 12 took 4.7 s. The previous 256-leaf circuit took 2.3 s. The faster time comes from a speed-optimized `prover` build profile and from skipping point checks on a parameter file whose SHA-256 is verified first.

## Privacy and limitations

[SECURITY.md](SECURITY.md) maps each threat to the test that covers it.

- In the agency console, donors and the public see that some enrolled household claimed. They do not see which one. The agency is different: it creates the private voucher codes, so it can compute each household's marker until it clears them, and so can anyone holding a copy of a card, the CSV or an opened backup. A design where households create their own secrets at enrollment would remove this.
- Small lists, claim timing and a known wallet address can still identify a household. The console's privacy meter only reflects the size of the list: weak below ten households, good from ten, strong from fifty. It is a prompt to think and not a guarantee.
- A claim card is a bearer credential. The agency can print it again until it clears the private codes. A lost card keeps working until two guardians [cancel it](#cancelled-cards-and-spares), and whoever claims first gets the voucher. The household list and cards live in one browser profile, unencrypted. **Save backup** exports them, with the disposable sponsor and guardian keys, as a file encrypted with AES-256-GCM under a password (PBKDF2-SHA-256, 600,000 rounds). A forgotten password cannot be recovered. Anyone with the file and password can spend unclaimed cards and sign as the guardians.
- The public ledger exposes addresses, amounts, timestamps, program identifiers and claim markers. A single household in a demonstration pool is readily linkable. The protocol avoids submitting the underlying household registry. It does not hide payment metadata or guarantee anonymity.
- The browser stores one Testnet session in IndexedDB, including the disposable sponsor key. A reload can recover it. Clearing browser data or starting another session can permanently lose access. Other tabs on the same origin share that session. Use separate browser profiles for independent demos.
- One operator generates the Groth16 parameters from system randomness that is never saved. Anyone holding that randomness could forge proofs, so this still trusts the operator. It cannot be reproduced, so the public parameters are committed with each deployment. Before real use, run a multi-party ceremony and use independently audited contracts, enrollment, key custody and setup before considering a real deployment.
- The first Testnet vault (`CCAAII6G…NBEH`) accepted altered nullifiers and forgeable eligibility proofs. It is superseded. Later vaults reject altered nullifiers, and their circuit replaces the reversible hash and published setup seed. Later versions added card cancellation, the deeper tree, donor records and guardian-approved shops.
- This implementation tracks ledger time in seconds. Only unclaimed funds are returned after claims close. Money in a claimed voucher stays with its household, even if it is never spent. The guardian keys of a demo program sit in one browser. Independent organizational custody remains future work.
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

`npm run check:vault --prefix relayer` needs no operator keys. It makes its own accounts and runs one program from start to finish on Testnet in about two minutes: three donors fund it at the same moment, two guardians approve a shop, a household pays a bill once, and every unclaimed unit returns to the donors. Build the prover first with `cargo build --release -p zk-prover`.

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

Keep `.env.relayer.json`, `.env.judge-guardians.json` and `relayer/data/pk.bin` out of version control. Publish only the reviewed static output of `npm run build --prefix web`. Deployment writes the public proving parameters to `web/public/parameters.bin`. Commit that file with `web/src/judge.json`, `relayer/data/vk.json` and `deployment.testnet.json`. Run `npm run proof --prefix web` to rebuild the browser prover. It fails if the parameters do not match the circuit. No treasury keys or operator endpoints belong in the hosting project.
