<p align="center">
  <a href="https://sovereignrail.vercel.app/"><img src="docs/images/hero.webp" alt="An agency dashboard, a household voucher and a shop till" width="100%"></a>
</p>

# SovereignRail

**Prove where aid went. Not who received it.**

A relief agency has to show donors where a food grant went. Publishing the list of households that received it can put those people in danger.

**SovereignRail does both jobs.** A household proves it is on the list without saying which name is theirs. Only approved shops can redeem its voucher, donors reconcile every unit, and unclaimed money goes back in exact proportion.

Built on **Stellar Protocol 30 (Soroban)**:

- **CAP-80:** BN254 Groth16 proofs made in the browser by Rust WebAssembly, over a Poseidon Merkle list of up to 4,096 households
- **CAP-84:** a `W…` muxed address for each USDC or XLM pool
- **CAP-87:** FIPS 204 ML-DSA-87 post-quantum guardians on separate devices. The vault keeps 32-byte key fingerprints, so a program takes 1.2 KB
- **CAP-71:** WebAuthn passkey smart accounts with limited spending passes
- **CAP-82:** `U256` math for exact, dust-free donor refunds
- **Offline:** an installable app (PWA) and QR payments with signed Soroban authorizations
- **Tested:** 26 Rust tests, 46 unit tests, 10 browser suites on Testnet, and 7 of 7 checks in `npm run judge`

<p align="center">
  <a href="https://sovereignrail.vercel.app/"><img alt="Live demo" src="https://img.shields.io/badge/live_demo-open-075441?style=for-the-badge"></a>
  <a href="https://github.com/JahanzaibMohsin9/SovereignRail/actions"><img alt="Clean checkout build" src="https://img.shields.io/github/actions/workflow/status/JahanzaibMohsin9/SovereignRail/check.yml?branch=main&style=for-the-badge&label=clean%20checkout"></a>
  <a href="https://stellar.expert/explorer/testnet/contract/CCB6KCBQSPKHVKVOZSMDORHWTHI5F2RUNSCPFZLFIL4U63LBSWQTG3NN"><img alt="Vault on Stellar Testnet" src="https://img.shields.io/badge/stellar-testnet_vault-075441?style=for-the-badge&logo=stellar"></a>
  <a href="#how-to-run"><img alt="Tests passing" src="https://img.shields.io/badge/tests-26_rust_%C2%B7_46_unit_%C2%B7_7%2F7_judge-075441?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-566963?style=for-the-badge"></a>
</p>

<p align="center">
  <b><a href="https://sovereignrail.vercel.app/">Try it</a></b> ·
  <b><a href="https://www.youtube.com/watch?v=bgSmtkV_l60">Watch the video</a></b> ·
  <a href="https://sovereignrail.vercel.app/?agency">Run a program</a> ·
  <a href="https://sovereignrail.vercel.app/?merchant">Open a shop till</a> ·
  <a href="https://sovereignrail.vercel.app/?report=144514400250586">Read a donor report</a> ·
  <a href="https://sovereignrail.vercel.app/?replay">Verify the evidence</a> ·
  <a href="#how-to-run">Run it yourself</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a>
</p>

> [!NOTE]
> **Everything here runs live on Stellar Testnet: no wallet, no signup, and no real funds required.** The households are sample data and the money is test money. If you have the [Varial](https://varialwallet.com) wallet (formerly Freighter), you can use it to give or to be paid.

## See it work

<p align="center">
  <a href="https://www.youtube.com/watch?v=bgSmtkV_l60"><img src="docs/images/video.webp" alt="Watch the 2 minute 21 second video: a household's phone next to the proof that it is on the list, without saying which name." width="100%"></a>
  <br>
  <b>Watch the 2:21 demo:</b> <a href="https://www.youtube.com/watch?v=bgSmtkV_l60">YouTube</a> · <a href="https://sovereignrail.vercel.app/demo.mp4">MP4 file</a>
</p>

The video was filmed on the public site during one Testnet run. That program's [donor report](https://sovereignrail.vercel.app/?report=1751496517252) is live, including the pause that two guardians signed at the end. The refund scene shows the [three-donor program](https://sovereignrail.vercel.app/?report=144514400250586) below.

| Time | Start here | What you will see |
| --- | --- | --- |
| **30 seconds** | [Try to cheat](https://sovereignrail.vercel.app/) | On the first page, click to claim a voucher twice, claim without being on the list, buy a flight with grocery money or overspend. The live vault refuses each one. Each click is a simulation, so nothing is sent. |
| **3 minutes** | [Start the live demo](https://sovereignrail.vercel.app/) | Fund a program, claim a voucher, watch a second claim and an airline payment get refused, pay a grocer, then reconcile the total. |
| **5 minutes** | [Run a program as an agency](https://sovereignrail.vercel.app/?agency) | Import 24 sample households, resolve a repeated ID and issue cards. Open **Live split view** to see the household, shop and donor pages update together. |
| **Under a minute** | [`npm run judge`](#how-to-run) | Check the live deployment from your own terminal with separate cryptography libraries. |

## How to run

You need Node 24. No Rust, API keys, wallet or deployment.

```sh
git clone https://github.com/JahanzaibMohsin9/SovereignRail && cd SovereignRail
npm start
```

Open <http://localhost:5173>. The app runs on your computer and talks to the vault on Stellar Testnet.

In a second terminal, check the live deployment. It needs no keys, reads Stellar directly and never writes. The same seven checks run in the browser under [Evidence](https://sovereignrail.vercel.app/?replay).

```sh
npm run judge
```

```text
PASS  Contract code and storage
PASS  Every balance adds up
PASS  Zero-knowledge claim
PASS  Post-quantum guardians
PASS  Spending pass limits and cancellation
PASS  Many donors, exact shares
PASS  No personal data in events

7 of 7 passed, 0 failed, 0 skipped
```

Stellar's public server keeps events for about seven days, so the last check says `SKIP` when there were none in that time. A check also says `SKIP` when that server did not answer, so run it again.

To test the code:

```sh
npm run test:unit --prefix web       # lists, cards, backups, bills, offline payments, languages
npm run build --prefix web && npm run test:smoke --prefix web    # needs Google Chrome
cargo test --locked                  # needs Rust: contracts, real Groth16 proofs, ML-DSA-87
```

The compiled prover is in the repository, with a hash of the source it was built from. To build it from that source, install Rust, run `rustup target add wasm32-unknown-unknown` and then `npm run proof --prefix web`. That also checks the public parameters against the deployed verifying key. [Every push](.github/workflows/check.yml) does the same on a clean machine.

<details>
<summary><b>End-to-end tests on Testnet</b></summary>

These use installed Google Chrome with separate browser profiles, and **create new Testnet programs**. Keep the development app running, or set `BASE_URL` to another deployment. Set `CHROME=chromium` for a Playwright-managed browser.

| Command, with `--prefix web` | What it covers |
| --- | --- |
| `npm run test:live` | The demo in XLM and USDC, refusals, reloads and receipts |
| `npm run test:agency` | 24 households, printed cards, an encrypted backup and forged cards. It also checks that no request contains a name, ID, phone number or voucher code. Add `-- USDC` for dollars |
| `npm run test:guardians` | Pause, replacement, a second round, refunds, passes and 4,096 households |
| `npm run test:multi-guardian` | Guardians in separate browser profiles |
| `npm run test:till` | Till codes, scanned bills, printed cards, a new shop and an interrupted payment. A bill whose amount was lowered warns the shop |
| `npm run test:enroll` | Households that keep their own secret |
| `npm run test:cofund` | Several donors, one pool and exact refunds |
| `npm run test:wallet` | Giving and joining as a shop with a wallet. A stand-in signs with a real key, because Varial cannot be installed in a test |
| `npm run test:languages` | Four languages at four widths, with no word cut off |
| `npm run test:offline` | Cards made offline, offline payments and a pass cancelled before settlement. Needs `npm run build`, then `npm run preview` with `BASE_URL=http://localhost:4173` |

Most take `-- part` to run one part. [AGENTS.md](AGENTS.md) lists them.

</details>

## How it works

```mermaid
flowchart LR
  D(["Donors<br/>give USDC or XLM"]):::donor --> V
  A(["Relief agency<br/>commits its list as one code"]):::agency --> V
  G(["2 of 3 guardians<br/>pause, cancel cards, add shops"]):::guard --> V
  V[["Vault contract<br/>on Stellar"]]:::vault
  V -->|"private proof,<br/>one voucher"| H(["Household"]):::house
  H -->|"approves<br/>a bill"| S(["Approved shop<br/>is paid"]):::shop
  V -.->|"unclaimed money"| B(["Back to every donor<br/>in exact shares"]):::donor
  V ==>|"public totals"| R(["Anyone can<br/>reconcile"]):::open

  classDef vault fill:#075441,stroke:#ceff92,stroke-width:2px,color:#ffffff
  classDef donor fill:#daf4df,stroke:#075441,color:#142e28
  classDef agency fill:#fdf0cf,stroke:#8a6412,color:#142e28
  classDef guard fill:#e7e3fa,stroke:#5b4bb0,color:#142e28
  classDef house fill:#d8ecfb,stroke:#1d628f,color:#142e28
  classDef shop fill:#fbe0d6,stroke:#a3482a,color:#142e28
  classDef open fill:#ffffff,stroke:#142e28,color:#142e28
```

At every moment, each program satisfies one equation that anyone can check:

> **funded = unclaimed + held in vouchers + paid to shops + returned to donors**

<p align="center">
  <img src="docs/images/screens.webp" alt="Four phone screens: a voucher in Arabic, a signed offline payment as a QR code, a till that verified it offline, and a guardian reviewing a request." width="100%">
</p>

## What each person gets

| For | What they get |
| --- | --- |
| **Households** | A voucher on a phone or a printed card. No app, no seed phrase and no network fee. Passkey or browser-key approval, in English, Spanish, French or Arabic. A lost card can be replaced, and a [spending pass](docs/ARCHITECTURE.md#spending-passes) lets a relative shop within set limits. |
| **Agencies** | A [console](https://sovereignrail.vercel.app/?agency) for up to 4,096 households. It finds repeated IDs, phones and similar names, prints cut-out cards in one or two languages and saves encrypted backups. Names stay in the browser. It works offline after the first visit. |
| **Shops** | A [till](https://sovereignrail.vercel.app/?merchant) in any browser. Charge a bill by QR code, six-digit code or printed card. Take signed payments offline and settle them with one press. |
| **Donors** | A [report](https://sovereignrail.vercel.app/?report=144514400250586) built from the ledger, with every payment linked to its proof. It draws where the money is, lists the approved shops and every guardian action, and downloads as one audit file. Donors can add to the same pool, from a test account or their own Varial wallet, and see the share that would come back. |
| **Guardians** | Separate [signing devices](https://sovereignrail.vercel.app/?guardian) with post-quantum keys. Each device rebuilds the request from the live vault before anyone signs. |

## What an aid worker told us

We interviewed a humanitarian aid practitioner, anonymously and in writing, on how voucher programs run in the field today, and shaped each workflow below around the bottlenecks they described.

| What they told us | What the app does about it |
| --- | --- |
| Lists live in spreadsheets and on paper. Repeats are checked by ID number, name and phone, and spelling differences or shared phones slip through. | The console reads a spreadsheet and flags repeated IDs, shared phones and similar names before any card is made. |
| A donor report takes two to five working days. | The report is built from the ledger whenever a donor opens it. |
| Lost vouchers are cancelled and replaced after an identity check. | Two guardians cancel the lost card, and the agency hands out a new one. |
| People without a smartphone still have to be served. | A printed card works at a shop's till. |
| Shops want ordinary phones, quick checks and prompt payment, even with poor internet. | The till runs in a phone's browser, takes signed payments offline and is paid when it settles. |

They named complexity, privacy, outages, cost and accessibility as what would stop a rollout. A first pilot with two or three shops is the [next step](#path-to-production--security).

## Private by proof

The agency's list becomes one fingerprint on the ledger. The household's own browser builds the proof, and the vault checks it.

```mermaid
sequenceDiagram
  autonumber
  participant A as Agency browser
  participant H as Household browser
  participant V as Vault on Stellar
  A->>V: Commit the list as one Merkle root, then fund it
  A-->>H: Hand over a card, on paper or as a link
  Note over H: Builds a proof on this device:<br/>I am on the list, and this<br/>is my one-time marker
  H->>V: Proof, marker and a new account
  Note over V: Checks the proof, and<br/>that the marker is new
  V-->>H: Voucher issued, fee paid by a sponsor
  H->>V: Claim again
  V--xH: Refused, marker already spent
```

| Who can see it | Names on the list | Which household claimed | Amounts, shops and times |
| --- | :---: | :---: | :---: |
| **Public and donors** | No | No, only an anonymous code | Yes |
| **Agency, printed cards** | Yes | Yes, until it clears the private codes | Yes |
| **Agency, [self-enrolled](https://sovereignrail.vercel.app/?enroll) phones** | Yes | No, the secret never leaves the phone | Yes |

Small lists, timing and reused addresses can still give someone away. [What stays private](docs/ARCHITECTURE.md#privacy-and-limitations) explains the limits.

## Works when the network doesn't

```mermaid
sequenceDiagram
  autonumber
  participant C as Customer, offline
  participant T as Shop till, offline
  participant V as Vault on Stellar
  T->>V: While online, save voucher keys and balances
  Note over C,T: The connection drops
  T-->>C: Bill as a QR code
  Note over C: Signs this shop,<br/>amount and<br/>bill number
  C-->>T: Signed payment as a QR code
  Note over T: Checks the signature,<br/>balance and limits.<br/>Queued for settlement
  Note over T,V: The connection returns
  T->>V: Settle everything with one press
  Note over V: Checks every signature<br/>and balance again
  V-->>T: Paid, or refused with the reason
```

A signature cannot prove that the voucher was not spent elsewhere in the meantime. The shop carries that risk until it settles. The till says so, and the loss is capped by the voucher balance or pass limit it last saw. An approval lapses after about a day.

## Built on what is new in Stellar

| Protocol feature | What it does here |
| --- | --- |
| **BN254 host functions** · CAP-80 | The [vault](contracts/sovereign-vault/src/lib.rs) verifies each household's Groth16 proof on-chain. |
| **Muxed contract addresses** · CAP-84 | Every program has its own `W…` address inside one vault, so gifts to different programs never mix. |
| **ML-DSA-87 verification** · CAP-87 | Two of three guardians sign with FIPS 204 post-quantum keys to pause, cancel cards, open a round or approve a shop. |
| **Delegated account auth** · CAP-71 | A household's [smart account](contracts/passkey-account/src/lib.rs) limits a helper's key to one shop, an amount, a number of purchases and a deadline. |
| **Checked 256-bit math** · CAP-82 | Refund shares add up to the exact unclaimed total, with no rounding dust left behind. |

```mermaid
flowchart LR
  subgraph B["Browser · names stay here"]
    direction TB
    UI["React app<br/>works offline"]:::app
    P["Rust prover<br/>in WebAssembly"]:::rust
    UI <--> P
  end
  subgraph S["Stellar Testnet"]
    direction TB
    AC["passkey-account<br/>one per household"]:::vault
    VC["sovereign-vault<br/>all programs"]:::vault
    AC -->|authorizes| VC
  end
  B -->|"signed<br/>transactions"| S
  S -.->|"reads only"| J["npm run judge<br/>separate libraries"]:::judge

  style B fill:none,stroke:#1d628f
  style S fill:none,stroke:#075441
  classDef app fill:#d8ecfb,stroke:#1d628f,color:#142e28
  classDef rust fill:#fbe0d6,stroke:#a3482a,color:#142e28
  classDef vault fill:#075441,stroke:#ceff92,color:#ffffff
  classDef judge fill:#fdf0cf,stroke:#8a6412,color:#142e28
```

There is no application server. The static site talks to Stellar's public Testnet endpoints.

| Folder | Contents |
| --- | --- |
| [`contracts/sovereign-vault`](contracts/sovereign-vault) | Programs, proofs, vouchers, shops, bills, donors and guardians |
| [`contracts/passkey-account`](contracts/passkey-account) | Smart account with passkeys and spending passes |
| [`zk-prover`](zk-prover) | Eligibility circuit, prover and guardian signer, native and WebAssembly |
| [`web`](web) | The app, its tests and the offline worker |
| [`scripts`](scripts) | `npm run judge` |
| [`relayer`](relayer) | Optional read-only API, deployment and operator tools |

## Evidence on Testnet

| What | On Stellar Testnet |
| --- | --- |
| Vault contract | [`CCB6KCBQSPKHVKVOZSMDORHWTHI5F2RUNSCPFZLFIL4U63LBSWQTG3NN`](https://stellar.expert/explorer/testnet/contract/CCB6KCBQSPKHVKVOZSMDORHWTHI5F2RUNSCPFZLFIL4U63LBSWQTG3NN) |
| A program's own address (CAP-84), for the [three-donor pool](https://sovereignrail.vercel.app/?report=144514400250586) | `WCB6KCBQSPKHVKVOZSMDORHWTHI5F2RUNSCPFZLFIL4U63LBSWQTGAAAQNXWC7PK3KTFU` |
| USDC voucher claimed with a zero-knowledge proof (CAP-80) | [`7b6265ff1a6a2a5d354ae78feb736b402f710d6117bd4c2c1beee98a162aaf0f`](https://stellar.expert/explorer/testnet/tx/7b6265ff1a6a2a5d354ae78feb736b402f710d6117bd4c2c1beee98a162aaf0f) |
| USDC voucher spent at a shop | [`522a5a7e09e86998aae70314e69b2a86ccf46cd618f5288726e9e375a05cc974`](https://stellar.expert/explorer/testnet/tx/522a5a7e09e86998aae70314e69b2a86ccf46cd618f5288726e9e375a05cc974) |
| Program paused by 2 of 3 ML-DSA-87 guardians (CAP-87) | [`97543ccbc40b62ccd6409d62838708113c867bf7d091f230ed72b50f91df0065`](https://stellar.expert/explorer/testnet/tx/97543ccbc40b62ccd6409d62838708113c867bf7d091f230ed72b50f91df0065) |
| Helper paid 10 XLM with a spending pass (CAP-71) | [`9c3d644cc1d7be6882004627fba8f3afe48e1a30b8d433223687dc4638c41c78`](https://stellar.expert/explorer/testnet/tx/9c3d644cc1d7be6882004627fba8f3afe48e1a30b8d433223687dc4638c41c78) |
| Unclaimed money returned to three donors in proportion (CAP-82) | [`93792b1a39e3b6669799141dfa287caaeaf44d84e1b9a406f55a62bd06326af8`](https://stellar.expert/explorer/testnet/tx/93792b1a39e3b6669799141dfa287caaeaf44d84e1b9a406f55a62bd06326af8) |
| Passkey smart account WASM uploaded (CAP-71) | [`57053c777cf4d489bacf04bb8013329a25a0e419daf3ccdda6f088925b96681c`](https://stellar.expert/explorer/testnet/tx/57053c777cf4d489bacf04bb8013329a25a0e419daf3ccdda6f088925b96681c) |

Three donors gave 150 XLM ([1](https://stellar.expert/explorer/testnet/tx/86d9014207f81aa0dfb88110839d94812177e1c552c57b7577db872c3347dd0c)), 33.3333333 XLM ([2](https://stellar.expert/explorer/testnet/tx/3a533e2892b3d00e7a461befb9058481c05d42b59968196c04ae5be9ed1048b2)) and 50 XLM ([3](https://stellar.expert/explorer/testnet/tx/6b05c05738eaca0a69973051eb0bd4da5f17da10a22edb237d6274231995c862)) to one two-minute program. One household claimed 50 XLM. The other 183.3333333 XLM [went back](https://stellar.expert/explorer/testnet/tx/93792b1a39e3b6669799141dfa287caaeaf44d84e1b9a406f55a62bd06326af8) as 117.8571428, 26.1904762 and 39.2857143. The [donor report](https://sovereignrail.vercel.app/?report=144514400250586) shows every share.

### Measured on Stellar Testnet

Exact Soroban resource footprints read directly from the recorded Testnet transactions above:

| Operation | CPU instructions | Bytes written | Envelope size | Testnet fee |
| --- | ---: | ---: | ---: | ---: |
| Deploy household smart account (`passkey-account`) | 1.05M | 416 B | 912 B | 2.180 XLM* |
| Create program with 3 guardian fingerprints (`create_program`) | 2.44M | 2,732 B | 16,692 B | 42.577 XLM* |
| Zero-knowledge claim (`claim_voucher_zk`, CAP-80 BN254 Groth16) | 29.95M | 2,796 B | 1,236 B | 10.241 XLM* |
| WebAuthn passkey shop payment (`redeem_voucher`) | 5.98M | 3,280 B | 1,996 B | 7.413 XLM* |
| Bounded spending pass payment (`redeem_voucher`, CAP-71) | 3.63M | 3,784 B | 1,920 B | 0.00321 XLM |
| 2-of-3 ML-DSA-87 guardian pause (`pqc_set_paused`, CAP-87) | 10.91M | 2,500 B | 15,188 B | 0.00412 XLM |
| 3-donor exact proportional refund (`refund_expired`, CAP-82) | 2.41M | 2,852 B | 1,256 B | 0.00209 XLM |

*\*First-write operations extend new persistent storage entries for 90 days in one call (`KEEP_FOR = 90 days`), so Testnet's storage-rent pricing dominates the fee. Updating already-extended entries (guardian pause, spending pass payment, donor refund) costs 0.002–0.004 XLM. On-chain Groth16 verification stays constant at 29.95M instructions (30% of the 100M single-tx CPU limit) regardless of roster size up to 4,096 households.*

<details>
<summary><b>Claims and payments in XLM and USDC</b></summary>

| Testnet evidence from December 22, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/f804772dd8915f95d39fca76650b54596bdb2fcd14608696236aaca5d4284469) | [20 XLM](https://stellar.expert/explorer/testnet/tx/72b3ad5303e3ba45f8db4e08723b57b12e24b070401512cfb659d10b60625187) | [30 XLM](https://sovereignrail.vercel.app/?receipt=107558339145894) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/7b6265ff1a6a2a5d354ae78feb736b402f710d6117bd4c2c1beee98a162aaf0f) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/522a5a7e09e86998aae70314e69b2a86ccf46cd618f5288726e9e375a05cc974) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=208014252974192) |

</details>

<details>
<summary><b>Guardians pause, resume, replace a card and open a second round</b></summary>

The [guardian run](web/src/guardian-run.json) used one four-household program. Each action carried two ML-DSA-87 signatures made in the browser:

| Action | Result |
| --- | --- |
| [Pause](https://stellar.expert/explorer/testnet/tx/97543ccbc40b62ccd6409d62838708113c867bf7d091f230ed72b50f91df0065) | A claim was refused in simulation |
| [Resume](https://stellar.expert/explorer/testnet/tx/7afbbf40b13737ff4b537680d890b83b23cc1c0842b704ff588b052a2740c0d6) | [The same claim succeeded](https://stellar.expert/explorer/testnet/tx/2ce68f8bcc740a673b0f054630123a0148770e95fb47f2b43576f658e3407ba1) |
| [Cancel a lost card](https://stellar.expert/explorer/testnet/tx/a15c91c1116f83fb92b1436ac207c4cc25cae0bd5c6fe67f0bfd7412735a805d) | The old card was refused and [its replacement claimed](https://stellar.expert/explorer/testnet/tx/f4e4bf63344c5c17ac90d1dfafb658f9b550d70beed9d4020bad2c198d401705) |
| [Open round 2](https://stellar.expert/explorer/testnet/tx/198d904d6f5ae5ea31337b14d49cc91e45705b2f3f8dd8f7909465bc333299ea) | Two households claimed again under the new round ([first](https://stellar.expert/explorer/testnet/tx/bf00c2f4d9b0ba8e46c0dff3f175b804a1297f16dc6c5a0fdb35fea861b99896), [second](https://stellar.expert/explorer/testnet/tx/5a4ae3975d97c8fd9472d65825181f5054ec77639af327eb1a3463f0cf635559)). One reused its round 1 card |

In a separate program, a household [shared a spending pass](https://stellar.expert/explorer/testnet/tx/b6277f494478dcef109fc2cb0f75d25961068764a1fbe4704898a99b0385b770), a helper [paid 10 XLM with it](https://stellar.expert/explorer/testnet/tx/9c3d644cc1d7be6882004627fba8f3afe48e1a30b8d433223687dc4638c41c78), and the household [cancelled it](https://stellar.expert/explorer/testnet/tx/39539f3a2a8e5acccb26c95de1b85bf9e7935c468ce04d434bd1abd0cb3712aa). The [donor report](https://sovereignrail.vercel.app/?report=262739800572833) lists every guardian action.

</details>

<details>
<summary><b>24 households in one USDC program</b></summary>

The [agency run](web/src/agency-run.json) funded 24 sample households with $25.00 of test USDC each, under [one root](https://stellar.expert/explorer/testnet/tx/2b2d0c2867751b6cd4ab97af13d4d601f8f17cfa8d2cf62857f0a7f2d4350d4d). Four households claimed ([first](https://stellar.expert/explorer/testnet/tx/3cc649a1dc132cf1383ba585b79596ddffd6837f5dfa60d80fd2ff16e3a5606d), [second](https://stellar.expert/explorer/testnet/tx/6b246ef55f8635788e79127f211d5992057d4e8f90e240c1157913d32e0fb770), [third](https://stellar.expert/explorer/testnet/tx/71a1d74c8ceb04aefd7c6a2ea9f9727b4a36a7a837611e2747532f7735f0fbd7), [fourth](https://stellar.expert/explorer/testnet/tx/1b92e0095811294468adb9a78d4cbf2719b1e2bd13d256074b0eabb287573a47)). One of them used only a printed card, scanned by one shop and emptied at a second. Its [donor report](https://sovereignrail.vercel.app/?report=241967994184337) reads $500.00 + $55.00 + $45.00 + $0.00 = $600.00 USDC. The camera in this test was simulated.

</details>

<details>
<summary><b>Three donors, a shop approved by guardians, and the deployment</b></summary>

Shared funding, checked with `npm run check:vault --prefix relayer`: three donors ([first](https://stellar.expert/explorer/testnet/tx/290e486283dca116cd9911b18fc358ce0845f20f830c464c8e29963e0b4fc4a3), [second](https://stellar.expert/explorer/testnet/tx/08583d1b56ac05d2af214fabd54fc425e88dd6e5cd2d13756dcd06a362254bf4), [third](https://stellar.expert/explorer/testnet/tx/fb30c499786a43abecc888b038dda4b5dd10b9eb4e67085b0dd514544f60352e)) funded one pool in the same ledger. After a household [paid a bill](https://stellar.expert/explorer/testnet/tx/5eeb806783beb9687a4145dc5a81ab2e508b07939840df03e3925006607d3887) at a shop two guardians had [approved](https://stellar.expert/explorer/testnet/tx/50dd2aa67766e0297c74db1d0cdad3b6eaeb9b4ed27dc5e5e7f6378625051495), the unclaimed money [returned to all three](https://stellar.expert/explorer/testnet/tx/d386cf8a19980280247975b7cffab582741d0184d9f61b2c8977754c6496540b) in exact shares.

- [Smart account WASM upload](https://stellar.expert/explorer/testnet/tx/57053c777cf4d489bacf04bb8013329a25a0e419daf3ccdda6f088925b96681c) · Each visitor deploys their own instance from [this configuration](web/src/judge.json).
- [2-of-3 pause](https://stellar.expert/explorer/testnet/tx/8d0343f375970ffe2a9c4c429f62c582968af41cf33c996d99de041b8605b34e) and [resume](https://stellar.expert/explorer/testnet/tx/dd9e372b66e872d0ef843860ffee7f07d9464a34238223afa2672561e1b013e1) on aid program 1001 during deployment. The demo operator holds those test guardians.
- [Deployment manifest](deployment.testnet.json) documents the setup run with native proving and classic checkout. Current browser runs use separate accounts. Ledger history and state can disappear on Testnet reset.

</details>

## Path to production & security

SovereignRail works end to end on Stellar Testnet today. Four steps take it from there to a mainnet pilot:

1. **Independent audit** of the contracts, the circuit and the app. The code is unaudited today, so it should not hold real money yet.
2. **Multi-party Groth16 setup ceremony.** One operator generated the current proving parameters. With a ceremony, no single person could forge a proof.
3. **Field pilot with two or three shops** and one aid organization, which would be the first to use it. Cash and voucher assistance on Stellar is [an established need](https://stellar.org/case-studies/unhcr). This project covers the restricted grant that must be reconciled.
4. **Native-speaker review** of the Spanish, French and Arabic pages, then translation of the agency console, donor report and evidence page, which are in English.

<details>
<summary><b>Current prototype boundaries</b></summary>

- **Claimed but unspent vouchers** stay with the household. Unclaimed money returns to donors, but money in a voucher on a lost phone, for example, does not.
- **Shops, not baskets.** The vault enforces where money is spent. It cannot see what was bought or handed over.
- **Printed cards work like cash.** Whoever holds one can claim it, until two guardians cancel it.

The security page lists [everything that is not protected](docs/SECURITY.md#what-is-not-protected).

</details>

The [security page](docs/SECURITY.md) lists each threat, the test that covers it and what is not protected. The [architecture guide](docs/ARCHITECTURE.md) covers the trust model, storage, contract calls and how to deploy your own copy.

<p align="center">
  <br>
  Built for Stellar Hacks: Full Orbit · <a href="LICENSE">MIT license</a>
</p>
