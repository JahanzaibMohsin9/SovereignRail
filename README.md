# SovereignRail

**Verifiable aid vouchers on Stellar Testnet** · Stellar Hacks Full Orbit

[Start the live demo](https://sovereignrail.vercel.app/) · [Watch the 69-second walkthrough](https://sovereignrail.vercel.app/demo.mp4) · [Check a donor receipt](https://sovereignrail.vercel.app/?receipt=137039815988595) · [View saved evidence](https://sovereignrail.vercel.app/?replay)

A relief agency needs to account for a grocery grant without publishing its household registry. SovereignRail lets a recipient prove eligibility, claim once per credential each round and approve purchases at eligible merchants. A donor can reconcile the whole program independently from the Stellar vault.

This is a Testnet prototype with synthetic enrollment. No real funds, household records or wallet extension are needed.

## Try it in two minutes

1. Choose **500 XLM** and **Browser key**, then **Start live demo**. The browser creates a separate sponsor, a recipient smart account and a fresh program. Allow several ledger closes for setup.
2. Claim 50 XLM. The browser proves eligibility locally. Select **Try duplicate claim** to see Stellar reject a second use in simulation.
3. Choose **Airline** and approve 20 XLM. The category check rejects it. Select **Grocer** and approve the same amount. The merchant receives 20 and the voucher retains 30.
4. Open **Verify donor receipt**. Check that 450 unclaimed + 30 outstanding + 20 settled = 500 XLM. Open the public link in a separate browser or export the aggregate JSON.
5. For a second run choose **Start another session**, **5 USDC** and **Passkey**. Use a WebAuthn-capable browser and approve the prompt. Each new session replaces local access to the previous voucher. The payment is 0.20 out of 0.50 Testnet USDC.

**Program options** also offers an employee benefit for travel and software. Amounts are public. This is a restricted allowance, unsuitable for confidential salaries.

The sponsor pays all network fees. Friendbot, Testnet liquidity and RPC availability can vary. Resume a pending setup in the same browser. If the network is unavailable, the [recording](web/public/demo.mp4) and saved transaction logs document completed runs.

## Verify the results

| Testnet evidence from December 21, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/3b833439a7ff49ff075506d6515ac637ec5ae6f57a460e6b68794755b18fc6cb) | [20 XLM](https://stellar.expert/explorer/testnet/tx/97c930771fea5ffb999ff10f86cbfb1b82dbb2b4e30bc66be33149d9b63b7bfd) | [30 XLM](https://sovereignrail.vercel.app/?receipt=137039815988595) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/84e0946e0d1d412f4fe7311a3947161cf086e47a3d7f4de2cd5ec352cfd2e47f) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/a48e1c0f39bf476194d8be0b573c2b6cacefc756e19d416ae471f8a6130b327b) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=196668243114365) |

- [Vault on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCAAII6GWCQAIVYZI7DQYCR5UL72WLFM27BJYGF5SQLPNXV6NV6KNBEH) · `CCAAII6GWCQAIVYZI7DQYCR5UL72WLFM27BJYGF5SQLPNXV6NV6KNBEH`
- [Smart account WASM upload](https://stellar.expert/explorer/testnet/tx/37b24e2a1ac024c5252ecc5f0c4ae6a64d3e22b54a21588da06009b964a64bd9) · Each visitor deploys their own instance from [this configuration](web/src/judge.json).
- [2-of-3 pause](https://stellar.expert/explorer/testnet/tx/cab4c34a90527c3d5c4a0fcfacb2247200fd1108317af93cded371cd13afd838) and [resume](https://stellar.expert/explorer/testnet/tx/3a4cc56d473675cfbef5bc61ec6343ffd227bda3e3bd2956735da0bd0a205f34) on the USDC program. The demo operator holds the test guardians.
- [Original deployment manifest](deployment.testnet.json) documents the earlier fixture with server proving and classic checkout. Current browser runs use separate accounts. Ledger history and state can disappear on Testnet reset.

## Run locally

Use Node 24, npm, stable Rust and a native compiler toolchain. No API keys, operator secrets, server or fresh deployment are needed for the live browser path.

```sh
rustup target add wasm32-unknown-unknown
npm ci --prefix web
npm run dev --prefix web
```

Open http://localhost:5173. The first build compiles the Rust prover to WebAssembly and regenerates the public Testnet proving parameters locally. The build checks the parameter digest. Allow several minutes for the initial Rust build.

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

The [architecture and operator guide](docs/ARCHITECTURE.md) describes the trust model, contract calls, demonstration limits and how to deploy a separate fixture. The deterministic setup, local synthetic issuer and single-operator guardian custody are for demonstration only. The code is unaudited. Do not use real funds or personal information.

[MIT license](LICENSE) · AI-assisted implementation and testing with Codex.
