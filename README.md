# SovereignRail

**Verifiable aid vouchers on Stellar Testnet** · Stellar Hacks Full Orbit

[Start the live demo](https://sovereignrail.vercel.app/) · [Watch the 69-second walkthrough](https://sovereignrail.vercel.app/demo.mp4) · [Check a donor receipt](https://sovereignrail.vercel.app/?receipt=117303865044621) · [View saved evidence](https://sovereignrail.vercel.app/?replay)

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

## Verify the results

| Testnet evidence from December 21, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/c7c2b356f138c9d621c5e193969c0e8e9b1aa146e9b627a9c7eb86c7586e4a0b) | [20 XLM](https://stellar.expert/explorer/testnet/tx/88d2926e2871fb63c19b4c523b8d3d34485a3e615570eb724f35c172f073ccfd) | [30 XLM](https://sovereignrail.vercel.app/?receipt=117303865044621) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/827141049cb9c9e2805c08e448d7075427a1b1018905817a52bc931295712dbb) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/733fede22213986b31f111bdc1e13686cdffedcd83b25c97c378e9ec581f9005) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=15949079461317) |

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
npm run test:smoke --prefix web
```

The smoke test uses installed Google Chrome. With the development app running, `npm run test:live --prefix web` opens two isolated browsers, exercises XLM and USDC, checks refusal paths, reloads the sessions and verifies receipts in new mobile-sized contexts. **This test creates new Testnet programs and transactions.** Set `BASE_URL` to test another deployment. Set `CHROME=chromium` to use a Playwright-managed Chromium installation.

## Why this workflow

[Stellar Aid Assist](https://stellar.org/case-studies/unhcr) demonstrates the value of cash assistance. Our specific use case is a grant with a pre-agreed merchant policy and a reconciliation requirement. Merchant category enforcement cannot establish the contents of a basket or physical delivery. We have not validated adoption with an aid organization.

The [architecture and operator guide](docs/ARCHITECTURE.md) describes the trust model, contract calls, demonstration limits and how to deploy a separate fixture. The single-operator proving setup, local synthetic issuer and single-operator guardian custody are for demonstration only. The code is unaudited. Do not use real funds or personal information.

[MIT license](LICENSE) · AI-assisted implementation and testing with Codex.
