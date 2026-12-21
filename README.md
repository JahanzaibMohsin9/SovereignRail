# SovereignRail

**Verifiable aid vouchers on Stellar Testnet** · Stellar Hacks Full Orbit

[Start the live demo](https://sovereignrail.vercel.app/) · [Run a program as an agency](https://sovereignrail.vercel.app/?agency) · [Watch the 69-second walkthrough](https://sovereignrail.vercel.app/demo.mp4) · [Check a donor receipt](https://sovereignrail.vercel.app/?receipt=117303865044621) · [View saved evidence](https://sovereignrail.vercel.app/?replay)

A relief agency needs to account for a grocery grant without publishing its household registry. SovereignRail lets a recipient prove eligibility, claim once per credential each round and approve purchases at eligible merchants. A donor can reconcile the whole program independently from the Stellar vault.

This is a Testnet prototype with synthetic enrollment. No real funds, household records or wallet extension are needed.

## Try it in two minutes

1. Choose **500 XLM** and **Browser key**, then **Start live demo**. The browser creates a separate sponsor, a recipient smart account and a fresh program. Allow several ledger closes for setup.
2. Claim 50 XLM. The browser proves eligibility locally. Select **Try duplicate claim** to see Stellar reject a second use in simulation.
3. Choose **Airline** and approve 20 XLM. The category check rejects it. Select **Grocer** and approve the same amount. The merchant receives 20 and the voucher retains 30.
4. Open **Verify donor receipt**. Check that 450 unclaimed + 30 outstanding + 20 settled = 500 XLM. Open the public link in a separate browser or export the aggregate JSON.
5. For a second run choose **Start another session**, **5 USDC** and **Passkey**. Use a WebAuthn-capable browser and approve the prompt. Each new session replaces local access to the previous voucher. The payment is 0.20 out of 0.50 Testnet USDC.

**Program options** also offers an employee benefit for travel and software. Amounts are public. This is a restricted allowance, unsuitable for confidential salaries.

The sponsor pays all network fees. Friendbot, Testnet liquidity and RPC availability can vary. Resume a pending setup in the same browser. If the network is unavailable, the [recording](web/public/demo.mp4) and saved transaction logs document completed runs. The recording shows an earlier vault, before the nullifier and proof fixes described in the [architecture guide](docs/ARCHITECTURE.md#privacy-and-limitations).

## Run a program for many households

Open **Agency** to play the organization that keeps the list.

1. Set the voucher amount, the shops it covers and the claim period.
2. Import a CSV, paste from a spreadsheet or choose **Use a sample list**. A program holds up to 256 households. The console compares CNIC or other ID numbers, phones and names, then asks a person to decide on each possible repeat. The sample has one repeated ID under a different spelling, and two households sharing a phone.
3. Select **Fund and publish**. The browser commits the whole list to one 32-byte root and funds one voucher per household. Names and references are not uploaded. ID and phone numbers are discarded.
4. Select **Show card**, then **Open as household**, or scan the QR code with a phone if the site is on a public address. Claim and pay there. The console updates from the ledger.
5. Open the same card in another browser profile. It is refused as already used.
6. For someone without a smartphone, select **Open assisted checkout** and scan their printed card. A shop or staff member takes the payment while the household is there. Any money left stays on the card for another shop.
7. Open **Donor report** to print or save a PDF: money received, paid and left, payments per shop, dates and every transaction, with anonymous codes instead of names.

The claim key travels after the `#` in the link, which browsers do not send to a server. Anyone holding a card can claim it, so treat cards like cash. The agency creates the keys, so its browser could match claims to names until it selects **Delete claim keys**. Exported or printed copies keep that ability. See [what stays private](docs/ARCHITECTURE.md#privacy-and-limitations).

## Verify the results

| Testnet evidence from December 21, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/c7c2b356f138c9d621c5e193969c0e8e9b1aa146e9b627a9c7eb86c7586e4a0b) | [20 XLM](https://stellar.expert/explorer/testnet/tx/88d2926e2871fb63c19b4c523b8d3d34485a3e615570eb724f35c172f073ccfd) | [30 XLM](https://sovereignrail.vercel.app/?receipt=117303865044621) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/827141049cb9c9e2805c08e448d7075427a1b1018905817a52bc931295712dbb) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/733fede22213986b31f111bdc1e13686cdffedcd83b25c97c378e9ec581f9005) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=15949079461317) |

The [agency run](web/src/agency-run.json) committed 24 sample households to [one root](https://stellar.expert/explorer/testnet/tx/3f1756e5e3dccf7a7be3040143e3977748b405bebaaae2d90528ed36a548004e). Four households claimed ([first](https://stellar.expert/explorer/testnet/tx/072d58547d333c69a5cd3d47aa361ce34d25721568ed3c6c7d7c0cb05c57ca02), [second](https://stellar.expert/explorer/testnet/tx/d004d79db287d83ea4b6c4338cf9c0bc96d557a92225736e37b9ab0f5a4f84dd), [third](https://stellar.expert/explorer/testnet/tx/f2ef03bb19e6a3e995bf9f40ec4cd9bdb6df288d4754d3f8ed56b41d19f3e2b9), [fourth](https://stellar.expert/explorer/testnet/tx/6ee0ae7c7798231d9f7f8f0d77400c86ab35defabc359c346ec1812dde4e2ce6)). One of them used only a printed card, scanned by one shop and [emptied at a second](https://stellar.expert/explorer/testnet/tx/0733778aa772dafee47e984264b641639009b8cfe8889154ba53ba6870055f1d). Its [donor report](https://sovereignrail.vercel.app/?report=92263329130959) reads 1,000 + 110 + 90 + 0 = 1,200 XLM. The camera in this test was simulated.

- [Vault on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAHQNMDENYFALZCWCCTDS6VHWLOPTUVKXPGESGXZR33J3HBEMENM3BOI) · `CAHQNMDENYFALZCWCCTDS6VHWLOPTUVKXPGESGXZR33J3HBEMENM3BOI`
- [Smart account WASM upload](https://stellar.expert/explorer/testnet/tx/3195037dc69075d15b98355ad8d697433b0cb811a8b51eaa6025f1a08ceaf9bb) · Each visitor deploys their own instance from [this configuration](web/src/judge.json).
- [2-of-3 pause](https://stellar.expert/explorer/testnet/tx/f5aef55a77e6cf804bb6be043131909c8565377d3cab7530e895098bcd215eed) and [resume](https://stellar.expert/explorer/testnet/tx/b374e0f71729650c09deafae4d2fc7470749b7c8b572d36069ee85640d0845a4) on aid program 1001. The demo operator holds the test guardians.
- [Deployment manifest](deployment.testnet.json) documents the setup run with native proving and classic checkout. Current browser runs use separate accounts. Ledger history and state can disappear on Testnet reset.

## Run locally

Use Node 24, npm, stable Rust and a native compiler toolchain. No API keys, operator secrets, server or fresh deployment are needed for the live browser path.

```sh
rustup target add wasm32-unknown-unknown
npm ci --prefix web
npm run dev --prefix web
```

Open http://localhost:5173. The first build compiles the Rust prover to WebAssembly. It then checks that `web/public/parameters.bin` matches the deployed verifying key and the current circuit. Allow several minutes for the initial Rust build.

```sh
cargo test --locked
npm ci --prefix relayer
npm test --prefix relayer
npm run build --prefix web
npm run test:unit --prefix web
npm run test:smoke --prefix web
```

The smoke test uses installed Google Chrome. With the development app running, `npm run test:live --prefix web` opens two isolated browsers, exercises XLM and USDC, checks refusal paths, reloads the sessions and verifies receipts in new mobile-sized contexts. `npm run test:agency --prefix web` publishes a 24-household list, reloads halfway, claims from three browser profiles, scans a printed card through a simulated camera, spends it at two shops, tries a copied and an altered card, checks the donor report, and checks that no request contains a name, reference, ID number, phone number or claim key. Add `-- USDC` for the USDC version. **Both tests create new Testnet programs and transactions.** Set `BASE_URL` to test another deployment. Set `CHROME=chromium` to use a Playwright-managed Chromium installation.

## Why this workflow

[Stellar Aid Assist](https://stellar.org/case-studies/unhcr) demonstrates the value of cash assistance. Our specific use case is a grant with a pre-agreed merchant policy and a reconciliation requirement. Merchant category enforcement cannot establish the contents of a basket or physical delivery. We have not validated adoption with an aid organization.

The [architecture and operator guide](docs/ARCHITECTURE.md) describes the trust model, contract calls, demonstration limits and how to deploy a separate fixture. The single-operator proving setup, local synthetic issuer and single-operator guardian custody are for demonstration only. The code is unaudited. Do not use real funds or personal information.

[MIT license](LICENSE) · AI-assisted implementation and testing with Codex.
