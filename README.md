# SovereignRail

**Verifiable aid vouchers on Stellar Testnet** · Stellar Hacks Full Orbit

[Start the live demo](https://sovereignrail.vercel.app/) · [Run a program as an agency](https://sovereignrail.vercel.app/?agency) · [Watch the 69-second walkthrough](https://sovereignrail.vercel.app/demo.mp4) · [Read a donor report](https://sovereignrail.vercel.app/?report=44346538022414) · [View saved evidence](https://sovereignrail.vercel.app/?replay)

A relief agency needs to account for a grocery grant without publishing its household registry. SovereignRail lets a recipient prove eligibility, claim once per credential each round and approve purchases at eligible merchants. A donor can reconcile the whole program independently from the Stellar vault.

This is a Testnet prototype with synthetic enrollment. No real funds, household records or wallet extension are needed.

## Try it in two minutes

1. Choose **500 XLM** and **Browser key**, then **Start live demo**. The browser creates a separate sponsor, a recipient smart account and a fresh program. Allow several ledger closes for setup.
2. Claim 50 XLM. The browser proves eligibility locally. Select **Try duplicate claim** to see Stellar reject a second use in simulation.
3. Choose **Airline** and approve 20 XLM. The category check rejects it. Select **Grocer** and approve the same amount. The merchant receives 20 and the voucher retains 30.
4. Open **Check live totals**. Check that 450 unclaimed + 30 outstanding + 20 settled = 500 XLM. Open the public link in a separate browser or export the aggregate JSON.
5. For a second run choose **Start another session**, **$5.00 USDC** and **Passkey**. Use a WebAuthn-capable browser and approve the prompt. Each new session replaces local access to the previous voucher. The payment is 0.20 out of 0.50 Testnet USDC.

**Program options** also offers an employee benefit for travel and software. Amounts are public. This is a restricted allowance, unsuitable for confidential salaries.

The sponsor pays all network fees. Friendbot, Testnet liquidity and RPC availability can vary. Resume a pending setup in the same browser. If the network is unavailable, the [recording](web/public/demo.mp4) and saved transaction logs document completed runs. The recording shows an earlier vault, before the nullifier and proof fixes described in the [architecture guide](docs/ARCHITECTURE.md#privacy-and-limitations).

## Run a program for many households

Open **Agency** to play the organization that keeps the list.

1. Choose humanitarian relief or an organization stipend, then set the voucher amount, the shops it covers and the claim period. Vouchers default to $25.00 of test USDC. Test XLM is the quicker fallback. Shelter, education and wellness can be selected, but this demo has no registered shop for them yet, and the screen says so.
2. Import a CSV, paste from a spreadsheet or choose **Use a sample list**. **Download CSV template** gives the expected columns: Household, National ID, Phone, Reference. A program holds up to 256 households. The console compares ID numbers, phones and names, then asks a person to decide on each possible repeat. The sample has one repeated ID under a different spelling, and two households sharing a phone. Removing a row can be undone.
3. Select **Fund & create vouchers**. The browser commits the whole list to one 32-byte root and funds one voucher per household. Names and references are not uploaded. ID and phone numbers are discarded.
4. Select **Show card**, then **Open as household**, or scan the QR code with a phone if the site is on a public address. Claim and pay there. The console updates from the ledger.
5. Open the same card in another browser profile. It is refused as already used.
6. For someone without a smartphone, select **Open assisted checkout** and scan their printed card. A shop or staff member takes the payment while the household is there. Any money left stays on the card for another shop. To try [that page](https://sovereignrail.vercel.app/?assist) on its own, select **Make a demo card**.
7. Select **Save backup** for a password-encrypted `.json` file. **Restore a program from a backup** on the first step opens it in another browser.
8. Open **Donor report** to print or save a PDF: money received, paid and left, payments per shop, dates and every transaction, with anonymous codes instead of names.

The private voucher code travels after the `#` in the link, which browsers do not send to a server. Anyone holding a card can claim it, so treat cards like cash. The agency creates the codes, so its browser could match claims to names until it selects **Clear private codes from this browser**. Backups and exported or printed copies keep that ability. See [what stays private](docs/ARCHITECTURE.md#privacy-and-limitations).

## Verify the results

| Testnet evidence from December 21, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/c7c2b356f138c9d621c5e193969c0e8e9b1aa146e9b627a9c7eb86c7586e4a0b) | [20 XLM](https://stellar.expert/explorer/testnet/tx/88d2926e2871fb63c19b4c523b8d3d34485a3e615570eb724f35c172f073ccfd) | [30 XLM](https://sovereignrail.vercel.app/?receipt=117303865044621) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/827141049cb9c9e2805c08e448d7075427a1b1018905817a52bc931295712dbb) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/733fede22213986b31f111bdc1e13686cdffedcd83b25c97c378e9ec581f9005) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=15949079461317) |

The [agency run](web/src/agency-run.json) from December 22, 2026 funded 24 sample households with $25.00 of test USDC each, under [one root](https://stellar.expert/explorer/testnet/tx/9bce167a86afebfcfb8557c1886fe7502e2a1b0c22239d34f3ec97b26bd6549f). Four households claimed ([first](https://stellar.expert/explorer/testnet/tx/2cb94a3f7392cc7a6b7f44c4d50c618a03ee0d97dad57b0a228cfe8d855385bf), [second](https://stellar.expert/explorer/testnet/tx/6d0f3b5ba01e9e9b685a5a97b5aa7ff87e889f53e35f8fcd83a8bc040284db4d), [third](https://stellar.expert/explorer/testnet/tx/8372f4a59014ca1f6e6afce1690e360f9961e342b68471178de42ebdcd58866d), [fourth](https://stellar.expert/explorer/testnet/tx/3f2b746c83a0e6ca92412b948df814cd683093ffae9dca31cc2d847cbe1c20e9)). One of them used only a printed card, scanned by one shop and [emptied at a second](https://stellar.expert/explorer/testnet/tx/34da2fc230cccaa599198324ab4ee695f4bb6948769391b598bb2a59364d3fe0). Its [donor report](https://sovereignrail.vercel.app/?report=44346538022414) reads $500.00 + $55.00 + $45.00 + $0.00 = $600.00 USDC. The camera in this test was simulated.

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

The smoke test uses installed Google Chrome. With the development app running, `npm run test:live --prefix web` opens two isolated browsers, exercises XLM and USDC, checks refusal paths, reloads the sessions and verifies receipts in new mobile-sized contexts. `npm run test:agency --prefix web` publishes a 24-household list, reloads halfway, claims from three browser profiles, scans a printed card through a simulated camera, spends it at two shops, restores an encrypted backup in another browser, pays with a visitor's demo card, tries a copied and an altered card, checks the donor report, and checks that no request contains a name, reference, ID number, phone number or voucher code. Add `-- USDC` for the USDC version. **Both tests create new Testnet programs and transactions.** Set `BASE_URL` to test another deployment. Set `CHROME=chromium` to use a Playwright-managed Chromium installation.

## Why this workflow

[Stellar Aid Assist](https://stellar.org/case-studies/unhcr) demonstrates the value of cash assistance. Our specific use case is a grant with a pre-agreed merchant policy and a reconciliation requirement. Merchant category enforcement cannot establish the contents of a basket or physical delivery. We have not validated adoption with an aid organization.

The [architecture and operator guide](docs/ARCHITECTURE.md) describes the trust model, contract calls, demonstration limits and how to deploy a separate fixture. The single-operator proving setup, local synthetic issuer and single-operator guardian custody are for demonstration only. The code is unaudited. Do not use real funds or personal information.

[MIT license](LICENSE) · AI-assisted implementation and testing with Codex.
