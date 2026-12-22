# SovereignRail

**Verifiable aid vouchers on Stellar Testnet** · Stellar Hacks Full Orbit

[Start the live demo](https://sovereignrail.vercel.app/) · [Run a program as an agency](https://sovereignrail.vercel.app/?agency) · [Watch the 69-second walkthrough](https://sovereignrail.vercel.app/demo.mp4) · [Read a donor report](https://sovereignrail.vercel.app/?report=33355784256790) · [View saved evidence](https://sovereignrail.vercel.app/?replay)

A relief agency needs to account for a grocery grant without publishing its household registry. SovereignRail lets a recipient prove eligibility, claim once per credential each round and approve purchases at eligible merchants. A donor can reconcile the whole program independently from the Stellar vault.

This is a Testnet prototype with synthetic enrollment. No real funds, household records or wallet extension are needed.

## Try it in two minutes

1. Keep **$5.00 USDC** and **Browser key**, then select **Start live demo**. The browser creates a separate sponsor, a recipient smart account and a fresh program. Allow several ledger closes for setup.
2. Claim $0.50. The browser proves eligibility locally. Select **Try duplicate claim** to see Stellar reject a second use in simulation.
3. Choose **Airline** and approve $0.20. The category check rejects it. Select **Grocer** and approve the same amount. The merchant receives $0.20 and the voucher keeps $0.30.
4. Open **Check live totals**. Check that $4.50 unclaimed + $0.30 outstanding + $0.20 settled = $5.00 USDC. Open the public link in a separate browser or export the aggregate JSON.
5. For a second run choose **Start another session**, **500 XLM** and **Passkey**. Use a WebAuthn-capable browser and approve the prompt. Each new session replaces local access to the previous voucher. Use XLM too if test USDC is unavailable.

**Program options** also offers an employee benefit for travel and software. Amounts are public. This is a restricted allowance, unsuitable for confidential salaries.

The sponsor pays all network fees. Friendbot, Testnet liquidity and RPC availability can vary. Resume a pending setup in the same browser. If the network is unavailable, the [recording](web/public/demo.mp4) and saved transaction logs document completed runs. The recording shows an earlier vault, before the nullifier and proof fixes described in the [architecture guide](docs/ARCHITECTURE.md#privacy-and-limitations).

## Run a program for many households

Open **Agency** to play the organization that keeps the list.

1. Choose humanitarian relief or an organization stipend, then set the voucher amount, the shops it covers and the claim period. Vouchers default to $25.00 of test USDC. Test XLM is the quicker fallback. Every category has a registered shop.
2. Import a CSV, paste from a spreadsheet or choose **Use a sample list**. **Download CSV template** gives the expected columns: Household, National ID, Phone, Reference. A program holds up to 4,096 households. The console compares ID numbers, phones and names, then asks a person to decide on each possible repeat. The sample has one repeated ID under a different spelling, and two households sharing a phone. Removing a row can be undone.
3. Select **Fund & create vouchers**. The browser commits the whole list to one 32-byte root and funds one voucher per household. Names and references are not uploaded. ID and phone numbers are discarded.
4. Select **Show card**, then **Try it beside this console**. The household's phone, the shop scanner and the donor report open next to the dashboard as real pages. Claim, try the airline, then pay the grocer, and watch the totals change. **Open as household** uses a new tab, and a phone can scan the QR code if the site is on a public address.
5. Open the same card in another browser profile. It is refused as already used.
6. For someone without a smartphone, select **Open assisted checkout** and scan their printed card. A shop or staff member takes the payment while the household is there. Any money left stays on the card for another shop. To try [that page](https://sovereignrail.vercel.app/?assist) on its own, select **Make a demo card**.
7. Select **Save backup** for a password-encrypted `.json` file. **Restore a program from a backup** on the first step opens it in another browser.
8. Use **Guardian controls** to govern the program. Sign as any two of the three guardians, then send. **Pause program** makes every claim and payment fail until it is resumed. **Start round 2** lets every household claim again with the same card. **Close claims early** lets the money nobody claimed go back. **Return to donors** then pays each donor an exact share and needs no signature, because the vault cannot send that money anywhere else.
9. Open a card and select **Cancel and replace** if it was lost. The old card is refused, and the household gets a spare that was sealed with the list. **Remove household** and **Add household** work the same way, without changing anyone else's card.
10. In a claimed voucher, select **Share a spending pass** to let a relative or carer pay one shop up to a limit. Open the link in another profile, pay, then select **Cancel pass**.
11. Open **Donor report** to print or save a PDF: money received, paid and left, payments per shop, dates and every transaction, with anonymous codes instead of names.

The private voucher code travels after the `#` in the link, which browsers do not send to a server. Anyone holding a card can claim it, so treat cards like cash. The agency creates the codes, so its browser could match claims to names until it selects **Clear private codes from this browser**. Backups and exported or printed copies keep that ability. See [what stays private](docs/ARCHITECTURE.md#privacy-and-limitations).

## Verify the results

| Testnet evidence from December 22, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/5cbec66825dca867d2e068c79eb0e46e6c457250c32ebe0c58315a1016e234fe) | [20 XLM](https://stellar.expert/explorer/testnet/tx/aaa1ecfa01ca274f962c007897caca018cd61dc7110be0f286f5a9a156f01531) | [30 XLM](https://sovereignrail.vercel.app/?receipt=46604774140934) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/3628fd2dde82a22a4e017921426c48740a517cd607546e7a72c1d91680c6c522) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/32162fc02cf0ba1074b6a236df5261b66de1bfadebd5d24b25c3a9567414d1ed) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=68226059524774) |

The [guardian run](web/src/guardian-run.json) used one four-household program. Each action carried two ML-DSA-87 signatures made in the browser:

| Action | Result |
| --- | --- |
| [Pause](https://stellar.expert/explorer/testnet/tx/e71c43988b0b32b5c4de56bfb3a983ffcf100f5d152a03c622f9d6a47c0ea633) | A claim was refused in simulation |
| [Resume](https://stellar.expert/explorer/testnet/tx/228f939896d1cf7e4fcd60c29aeb4ef40ec7ec1d1345ffc78e68d89d48329f7e) | [The same claim succeeded](https://stellar.expert/explorer/testnet/tx/1684f93e4f80449577e94d30584c4902694e06d5ac5520711e80ce3774a2d0c9) |
| [Cancel a lost card](https://stellar.expert/explorer/testnet/tx/e3fd2e6b8f031186f5bdc14692b95cc10a5a41aab8d3af95038c636a37f9009f) | The old card was refused and [its replacement claimed](https://stellar.expert/explorer/testnet/tx/d85e14acf83fb6fca55e077ab981e338034866f3472dc0f56cde21a5702881df) |
| [Open round 2](https://stellar.expert/explorer/testnet/tx/fdbd3a3533ac4ba5f6498434689c37caab1461611549c0b6b13101f6a5fa580f) | Two households claimed again under the new round ([first](https://stellar.expert/explorer/testnet/tx/b0b6c65a2823a7bf3d8d7f343beb015d929a650699c0193eb143ccfa2f1494d8), [second](https://stellar.expert/explorer/testnet/tx/985b6f69b9cf9ec2d3f4a4e1756a8139eade7d22da2d2ef12d08e551e0e416ed)). One reused its round 1 card |

In a separate program, a household [shared a spending pass](https://stellar.expert/explorer/testnet/tx/1064b8303304de0f1d63b1bf84ed56a4c827bac1d75abb315983b0ed56a05a66), a helper [paid 10 XLM with it](https://stellar.expert/explorer/testnet/tx/d3a41c761c1be22830c21744c31e9671bc4ccfc47c50936f2a4e445c031b40dc), and the household [cancelled it](https://stellar.expert/explorer/testnet/tx/bb0ae78b746d349ad6a0715deccc891d8cb916305b254584c4acbd6dfd74e076). The [donor report](https://sovereignrail.vercel.app/?report=21916042654122) lists every guardian action.

The [agency run](web/src/agency-run.json) funded 24 sample households with $25.00 of test USDC each, under [one root](https://stellar.expert/explorer/testnet/tx/287eb38674f338bb7a9faaf5788b3237bedb4540f80e7b1133658f91fe6c7c78). Four households claimed ([first](https://stellar.expert/explorer/testnet/tx/33ff08831d7acae016217b38a82b6d3859c7301494214f5f7345df40d84b15e3), [second](https://stellar.expert/explorer/testnet/tx/5578255115b75b8feefa24313038f5da96d4cbe534d93af02d83896d49118fdf), [third](https://stellar.expert/explorer/testnet/tx/5bcbca3c25b9507bdd0034a5947d36f5528c6ca3a9870d542d2b55977fe6514b), [fourth](https://stellar.expert/explorer/testnet/tx/c9acde9810cce8df7be4f5b8ce4e33947037e8e9bb8325a1bddaa07b16c462e8)). One of them used only a printed card, scanned by one shop and emptied at a second. Its [donor report](https://sovereignrail.vercel.app/?report=33355784256790) reads $500.00 + $55.00 + $45.00 + $0.00 = $600.00 USDC. The camera in this test was simulated.

- [Vault on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDC5S5PLRQQPVNCTJEUTQH75WOY6UWUNDLHKRAUGBCID34TNUJ6RYK3M) · `CDC5S5PLRQQPVNCTJEUTQH75WOY6UWUNDLHKRAUGBCID34TNUJ6RYK3M`
- [Smart account WASM upload](https://stellar.expert/explorer/testnet/tx/4f514d02c2f598bafe1c7c65056199c75768ce9c30edfa977e5e7d1f80519c85) · Each visitor deploys their own instance from [this configuration](web/src/judge.json).
- [2-of-3 pause](https://stellar.expert/explorer/testnet/tx/94fd04a3a914d82279333f944adfa6fce6c18a616d9f381ddb9963eee3246a3f) and [resume](https://stellar.expert/explorer/testnet/tx/1bc51eda821968c97b6a0cb40bcead8a1af30b758444724d8973ce662ac3ac6f) on aid program 1001 during deployment. The demo operator holds those test guardians.
- Shared funding, checked with `npm run check:vault --prefix relayer`: three donors ([first](https://stellar.expert/explorer/testnet/tx/80a941239e255824685403eef3f8e547daf900fd61ae3ec7adc1c83d500f0227), [second](https://stellar.expert/explorer/testnet/tx/adbead0e86cd41c99a9c9982c0e4d3e8af3d8011f99b0489bc4dcd58a1e05644), [third](https://stellar.expert/explorer/testnet/tx/81355f19776ffbd2fc8e78a4d57ed97859aa7cf0b44ccda73f9b930b4dbb187b)) funded one pool in the same ledger. After a household [paid a bill](https://stellar.expert/explorer/testnet/tx/65a109546ec6f49460c1025697c992ecfee80fb4da274202706b1e93a2a8cc9c) at a shop two guardians had [approved](https://stellar.expert/explorer/testnet/tx/e5c441a31bace6ca2a4dde4178bd5fac4b9b1a49d6b6ad59ea15543687dd8399), the unclaimed money [returned to all three](https://stellar.expert/explorer/testnet/tx/afe1870e86e973c104937aaaca9bcccd45000f5be585ae6e15cf1a5bb6d093af) in exact shares.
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

The smoke test uses installed Google Chrome. With the development app running, `npm run test:live --prefix web` opens two isolated browsers, exercises XLM and USDC, checks refusal paths, reloads the sessions and verifies receipts in new mobile-sized contexts. `npm run test:agency --prefix web` publishes a 24-household list, reloads halfway, claims from three browser profiles, scans a printed card through a simulated camera, spends it at two shops, restores an encrypted backup in another browser, pays with a visitor's demo card, tries a copied and an altered card, checks the donor report, and checks that no request contains a name, reference, ID number, phone number or voucher code. Add `-- USDC` for the USDC version. `npm run test:guardians --prefix web` signs with the guardians in the browser and covers pause, resume, card replacement, a second round, expiry and early closing with refunds, spending passes, the side-by-side view and a 4,096-household program. Add `-- guardians`, `-- expiry`, `-- early`, `-- beside` or `-- scale` to run one part, which suits a computer with little free memory. `npm run test:till`, `npm run test:multi-guardian` and `npm run test:enroll` cover the shop till, guardians in separate browser profiles, and households that keep their own secret. **These tests create new Testnet programs and transactions.** Set `BASE_URL` to test another deployment. Set `CHROME=chromium` to use a Playwright-managed Chromium installation.

## Why this workflow

[Stellar Aid Assist](https://stellar.org/case-studies/unhcr) demonstrates the value of cash assistance. Our specific use case is a grant with a pre-agreed merchant policy and a reconciliation requirement. Merchant category enforcement cannot establish the contents of a basket or physical delivery. We have not validated adoption with an aid organization.

The [architecture and operator guide](docs/ARCHITECTURE.md) describes the trust model, contract calls, demonstration limits and how to deploy a separate fixture. The single-operator proving setup, local synthetic issuer and single-operator guardian custody are for demonstration only. The code is unaudited. Do not use real funds or personal information.

[MIT license](LICENSE) · AI-assisted implementation and testing with Codex.
