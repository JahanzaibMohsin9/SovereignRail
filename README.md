<p align="center">
  <a href="https://sovereignrail.vercel.app/"><img src="docs/images/hero.webp" alt="SovereignRail: aid that adds up, names that stay private. An agency dashboard beside a household voucher and a shop till." width="100%"></a>
</p>

<p align="center">
  <a href="https://sovereignrail.vercel.app/"><img alt="Live demo" src="https://img.shields.io/badge/live_demo-open-075441?style=for-the-badge"></a>
  <a href="https://github.com/JahanzaibMohsin9/SovereignRail/actions"><img alt="Clean checkout build" src="https://img.shields.io/github/actions/workflow/status/JahanzaibMohsin9/SovereignRail/check.yml?branch=main&style=for-the-badge&label=clean%20checkout"></a>
  <a href="https://stellar.expert/explorer/testnet/contract/CDC5S5PLRQQPVNCTJEUTQH75WOY6UWUNDLHKRAUGBCID34TNUJ6RYK3M"><img alt="Vault on Stellar Testnet" src="https://img.shields.io/badge/stellar-testnet_vault-075441?style=for-the-badge&logo=stellar"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-566963?style=for-the-badge"></a>
</p>

<p align="center">
  <b><a href="https://sovereignrail.vercel.app/">Try it</a></b> ·
  <a href="https://sovereignrail.vercel.app/?agency">Run a program</a> ·
  <a href="https://sovereignrail.vercel.app/?merchant">Open a shop till</a> ·
  <a href="https://sovereignrail.vercel.app/?report=207587233720733">Read a donor report</a> ·
  <a href="https://sovereignrail.vercel.app/?replay">Verify the evidence</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a>
</p>

A relief agency has to show donors where a food grant went. Publishing the list of households that received it would put those people at risk.

**SovereignRail does both jobs.** A household proves it is on the agency's list without saying which name is theirs. It gets a voucher that only approved shops can redeem. Donors reconcile every unit from the public ledger, and money nobody claims goes back to each of them in exact proportion.

> [!NOTE]
> This is a Stellar Testnet prototype with synthetic households. It needs no wallet, no signup and no real money.

## See it work

| | | |
| --- | --- | --- |
| **3 minutes** | [Start the live demo](https://sovereignrail.vercel.app/) | Fund a program, claim a voucher, watch a second claim and an airline payment get refused, pay a grocer, then reconcile the total. |
| **5 minutes** | [Run a program as an agency](https://sovereignrail.vercel.app/?agency) | Import 24 sample households, resolve a repeated ID and issue cards. Open **Live split view** to see the household, shop and donor pages update together. |
| **4 seconds** | `npm run judge` | Check the live deployment from your own terminal with separate cryptography libraries. |

```sh
git clone https://github.com/JahanzaibMohsin9/SovereignRail && cd SovereignRail
npm ci --prefix web
npm run judge
```

The checker needs Node 24 and no keys. It reads Stellar directly and never writes. The same seven checks run in the browser under [Evidence](https://sovereignrail.vercel.app/?replay).

```text
PASS  Contract code and storage                 PASS  Spending pass limits and cancellation
PASS  Every balance adds up                     PASS  Many donors, exact shares
PASS  Zero-knowledge claim                      PASS  No personal data in events
PASS  Post-quantum guardians                    7 of 7 passed
```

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

| | |
| --- | --- |
| **Households** | A voucher on a phone or a printed card. No app, no seed phrase and no network fee. Passkey or browser-key approval, in English, Spanish, French or Arabic. A lost card can be replaced, and a [spending pass](docs/ARCHITECTURE.md#spending-passes) lets a relative shop within set limits. |
| **Agencies** | A [console](https://sovereignrail.vercel.app/?agency) for up to 4,096 households. It finds repeated IDs, phones and similar names, prints cards and saves encrypted backups. Names stay in the browser. It works offline after the first visit. |
| **Shops** | A [till](https://sovereignrail.vercel.app/?merchant) in any browser. Charge a bill by QR code, six-digit code or printed card. Take signed payments offline and settle them with one press. |
| **Donors** | A [report](https://sovereignrail.vercel.app/?report=207587233720733) built from the ledger, with every payment linked to its proof. Donors can add to the same pool and see the share that would come back. |
| **Guardians** | Separate [signing devices](https://sovereignrail.vercel.app/?guardian) with post-quantum keys. Each device rebuilds the request from the live vault before anyone signs. |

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
flowchart TB
  subgraph B["Browser · names stay here"]
    UI["React app<br/>agency, household, shop, donor, guardian"]:::app
    P["Rust prover in WebAssembly<br/>Groth16 proofs, ML-DSA-87 signatures"]:::rust
    O["Service worker<br/>offline app and prover"]:::app
    UI <--> P
    O --- UI
  end
  subgraph S["Stellar Testnet"]
    VC["sovereign-vault<br/>programs, claims, bills, refunds, guardians"]:::vault
    AC["passkey-account<br/>one per household, P-256 and limited keys"]:::vault
    T["USDC and XLM"]:::vault
    AC -->|authorizes a payment| VC
    VC --> T
  end
  J["npm run judge<br/>separate cryptography libraries"]:::judge
  UI -->|signed transactions| VC
  J -.->|reads only| VC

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

Vault: [`CDC5S5PLRQQPVNCTJEUTQH75WOY6UWUNDLHKRAUGBCID34TNUJ6RYK3M`](https://stellar.expert/explorer/testnet/contract/CDC5S5PLRQQPVNCTJEUTQH75WOY6UWUNDLHKRAUGBCID34TNUJ6RYK3M)

Three donors gave 150 XLM ([1](https://stellar.expert/explorer/testnet/tx/12ad14d2395defb74552fa2e2d81a86bcdbf07d137a86a2b05ddd2eb5ae4c079)), 33.3333333 XLM ([2](https://stellar.expert/explorer/testnet/tx/c44a2243caf0f4e41f6f5dd42e89ffddb3a2f548d499c2f017599582e04a869c)) and 50 XLM ([3](https://stellar.expert/explorer/testnet/tx/915d4d57ea0bb5237cad5cdbee1981a0892240bb00dfb24fa47a0db4a9751a02)) to one two-minute program. One household claimed 50 XLM. The other 183.3333333 XLM [went back](https://stellar.expert/explorer/testnet/tx/d6839ebc85793030943cb77e7229e6cf8b76266b3a8c42aa8b9e55499da03fee) as 117.8571428, 26.1904762 and 39.2857143. The [donor report](https://sovereignrail.vercel.app/?report=207587233720733) shows every share.

<details>
<summary><b>Claims and payments in XLM and USDC</b></summary>

| Testnet evidence from December 22, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/5cbec66825dca867d2e068c79eb0e46e6c457250c32ebe0c58315a1016e234fe) | [20 XLM](https://stellar.expert/explorer/testnet/tx/aaa1ecfa01ca274f962c007897caca018cd61dc7110be0f286f5a9a156f01531) | [30 XLM](https://sovereignrail.vercel.app/?receipt=46604774140934) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/3628fd2dde82a22a4e017921426c48740a517cd607546e7a72c1d91680c6c522) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/32162fc02cf0ba1074b6a236df5261b66de1bfadebd5d24b25c3a9567414d1ed) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=68226059524774) |

</details>

<details>
<summary><b>Guardians pause, resume, replace a card and open a second round</b></summary>

The [guardian run](web/src/guardian-run.json) used one four-household program. Each action carried two ML-DSA-87 signatures made in the browser:

| Action | Result |
| --- | --- |
| [Pause](https://stellar.expert/explorer/testnet/tx/e71c43988b0b32b5c4de56bfb3a983ffcf100f5d152a03c622f9d6a47c0ea633) | A claim was refused in simulation |
| [Resume](https://stellar.expert/explorer/testnet/tx/228f939896d1cf7e4fcd60c29aeb4ef40ec7ec1d1345ffc78e68d89d48329f7e) | [The same claim succeeded](https://stellar.expert/explorer/testnet/tx/1684f93e4f80449577e94d30584c4902694e06d5ac5520711e80ce3774a2d0c9) |
| [Cancel a lost card](https://stellar.expert/explorer/testnet/tx/e3fd2e6b8f031186f5bdc14692b95cc10a5a41aab8d3af95038c636a37f9009f) | The old card was refused and [its replacement claimed](https://stellar.expert/explorer/testnet/tx/d85e14acf83fb6fca55e077ab981e338034866f3472dc0f56cde21a5702881df) |
| [Open round 2](https://stellar.expert/explorer/testnet/tx/fdbd3a3533ac4ba5f6498434689c37caab1461611549c0b6b13101f6a5fa580f) | Two households claimed again under the new round ([first](https://stellar.expert/explorer/testnet/tx/b0b6c65a2823a7bf3d8d7f343beb015d929a650699c0193eb143ccfa2f1494d8), [second](https://stellar.expert/explorer/testnet/tx/985b6f69b9cf9ec2d3f4a4e1756a8139eade7d22da2d2ef12d08e551e0e416ed)). One reused its round 1 card |

In a separate program, a household [shared a spending pass](https://stellar.expert/explorer/testnet/tx/1064b8303304de0f1d63b1bf84ed56a4c827bac1d75abb315983b0ed56a05a66), a helper [paid 10 XLM with it](https://stellar.expert/explorer/testnet/tx/d3a41c761c1be22830c21744c31e9671bc4ccfc47c50936f2a4e445c031b40dc), and the household [cancelled it](https://stellar.expert/explorer/testnet/tx/bb0ae78b746d349ad6a0715deccc891d8cb916305b254584c4acbd6dfd74e076). The [donor report](https://sovereignrail.vercel.app/?report=21916042654122) lists every guardian action.

</details>

<details>
<summary><b>24 households in one USDC program</b></summary>

The [agency run](web/src/agency-run.json) funded 24 sample households with $25.00 of test USDC each, under [one root](https://stellar.expert/explorer/testnet/tx/287eb38674f338bb7a9faaf5788b3237bedb4540f80e7b1133658f91fe6c7c78). Four households claimed ([first](https://stellar.expert/explorer/testnet/tx/33ff08831d7acae016217b38a82b6d3859c7301494214f5f7345df40d84b15e3), [second](https://stellar.expert/explorer/testnet/tx/5578255115b75b8feefa24313038f5da96d4cbe534d93af02d83896d49118fdf), [third](https://stellar.expert/explorer/testnet/tx/5bcbca3c25b9507bdd0034a5947d36f5528c6ca3a9870d542d2b55977fe6514b), [fourth](https://stellar.expert/explorer/testnet/tx/c9acde9810cce8df7be4f5b8ce4e33947037e8e9bb8325a1bddaa07b16c462e8)). One of them used only a printed card, scanned by one shop and emptied at a second. Its [donor report](https://sovereignrail.vercel.app/?report=33355784256790) reads $500.00 + $55.00 + $45.00 + $0.00 = $600.00 USDC. The camera in this test was simulated.

</details>

<details>
<summary><b>Three donors in one ledger, a shop approved by guardians, and the deployment</b></summary>

Shared funding, checked with `npm run check:vault --prefix relayer`: three donors ([first](https://stellar.expert/explorer/testnet/tx/80a941239e255824685403eef3f8e547daf900fd61ae3ec7adc1c83d500f0227), [second](https://stellar.expert/explorer/testnet/tx/adbead0e86cd41c99a9c9982c0e4d3e8af3d8011f99b0489bc4dcd58a1e05644), [third](https://stellar.expert/explorer/testnet/tx/81355f19776ffbd2fc8e78a4d57ed97859aa7cf0b44ccda73f9b930b4dbb187b)) funded one pool in the same ledger. After a household [paid a bill](https://stellar.expert/explorer/testnet/tx/65a109546ec6f49460c1025697c992ecfee80fb4da274202706b1e93a2a8cc9c) at a shop two guardians had [approved](https://stellar.expert/explorer/testnet/tx/e5c441a31bace6ca2a4dde4178bd5fac4b9b1a49d6b6ad59ea15543687dd8399), the unclaimed money [returned to all three](https://stellar.expert/explorer/testnet/tx/afe1870e86e973c104937aaaca9bcccd45000f5be585ae6e15cf1a5bb6d093af) in exact shares.

- [Smart account WASM upload](https://stellar.expert/explorer/testnet/tx/4f514d02c2f598bafe1c7c65056199c75768ce9c30edfa977e5e7d1f80519c85) · Each visitor deploys their own instance from [this configuration](web/src/judge.json).
- [2-of-3 pause](https://stellar.expert/explorer/testnet/tx/94fd04a3a914d82279333f944adfa6fce6c18a616d9f381ddb9963eee3246a3f) and [resume](https://stellar.expert/explorer/testnet/tx/1bc51eda821968c97b6a0cb40bcead8a1af30b758444724d8973ce662ac3ac6f) on aid program 1001 during deployment. The demo operator holds those test guardians.
- [Deployment manifest](deployment.testnet.json) documents the setup run with native proving and classic checkout. Current browser runs use separate accounts. Ledger history and state can disappear on Testnet reset.

</details>

## Run it locally

You need Node 24, stable Rust and a native compiler toolchain. No API keys or deployment.

```sh
rustup target add wasm32-unknown-unknown
npm ci --prefix web
npm run dev --prefix web
```

Open <http://localhost:5173>. The first build compiles the Rust prover to WebAssembly and can take several minutes. It then checks that the public parameters match the deployed verifying key.

```sh
cargo test --locked                  # contracts, real Groth16 proofs and ML-DSA-87 signatures
npm run test:unit --prefix web       # lists, cards, backups, offline payments, languages
npm run build --prefix web && npm run test:smoke --prefix web
```

<details>
<summary><b>End-to-end tests on Testnet</b></summary>

These use installed Google Chrome with separate browser profiles, and **create new Testnet programs**. Keep the development app running, or set `BASE_URL` to another deployment. Set `CHROME=chromium` for a Playwright-managed browser.

| Command, with `--prefix web` | What it covers |
| --- | --- |
| `npm run test:live` | The demo in XLM and USDC, refusals, reloads and receipts |
| `npm run test:agency` | 24 households, printed cards, an encrypted backup and forged cards. It also checks that no request contains a name, ID, phone number or voucher code. Add `-- USDC` for dollars |
| `npm run test:guardians` | Pause, replacement, a second round, refunds, passes and 4,096 households |
| `npm run test:multi-guardian` | Guardians in separate browser profiles |
| `npm run test:till` | Till codes, scanned bills, printed cards, a new shop and an interrupted payment |
| `npm run test:enroll` | Households that keep their own secret |
| `npm run test:cofund` | Several donors, one pool and exact refunds |
| `npm run test:languages` | Four languages at three screen sizes |
| `npm run test:offline` | Cards made offline, offline payments and a pass cancelled before settlement. Needs `npm run build`, then `npm run preview` with `BASE_URL=http://localhost:4173` |

Most take `-- part` to run one part. [AGENTS.md](AGENTS.md) lists them.

</details>

## Honest limits

- **Not for real money or real people yet.** The code is unaudited. One operator generated the proving parameters, so real use needs a multi-party ceremony first.
- **No field trial.** No aid organization has adopted this. Cash and voucher assistance on Stellar is [an established need](https://stellar.org/case-studies/unhcr), and this project covers the narrower case of a restricted grant that must be reconciled.
- **Shops, not baskets.** The vault enforces where money is spent. It cannot see what was bought or handed over.
- **Printed cards work like cash.** Whoever holds one can claim it, until two guardians cancel it.
- **Translations need review.** Native speakers have not checked the Spanish, French and Arabic text. The agency console, donor report and evidence page are in English.

The [architecture guide](docs/ARCHITECTURE.md) covers the trust model, storage, contract calls and how to deploy your own copy. A [69-second recording](https://sovereignrail.vercel.app/demo.mp4) shows an earlier version of the demo.

<p align="center">
  <br>
  Built for Stellar Hacks: Full Orbit · <a href="LICENSE">MIT license</a> · AI-assisted implementation and testing with Codex and Claude
</p>
