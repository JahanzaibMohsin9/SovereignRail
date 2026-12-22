# SovereignRail

**Verifiable aid vouchers on Stellar Testnet** · Stellar Hacks Full Orbit

[Start the live demo](https://sovereignrail.vercel.app/) · [Run a program as an agency](https://sovereignrail.vercel.app/?agency) · [Watch the 69-second walkthrough](https://sovereignrail.vercel.app/demo.mp4) · [Read a donor report](https://sovereignrail.vercel.app/?report=32704141544595) · [View saved evidence](https://sovereignrail.vercel.app/?replay)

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
2. Import a CSV, paste from a spreadsheet or choose **Use a sample list**. **Download CSV template** gives the expected columns: Household, National ID, Phone, Reference. A program holds up to 4,096 households. The console compares ID numbers, phones and names, then asks a person to decide on each possible repeat. The sample has one repeated ID under a different spelling, and two households sharing a phone. Removing a row can be undone.
3. Select **Fund & create vouchers**. The browser commits the whole list to one 32-byte root and funds one voucher per household. Names and references are not uploaded. ID and phone numbers are discarded.
4. Select **Show card**, then **Try it beside this console**. The household's phone, the shop scanner and the donor report open next to the dashboard as real pages. Claim, try the airline, then pay the grocer, and watch the totals change. **Open as household** uses a new tab, and a phone can scan the QR code if the site is on a public address.
5. Open the same card in another browser profile. It is refused as already used.
6. For someone without a smartphone, select **Open assisted checkout** and scan their printed card. A shop or staff member takes the payment while the household is there. Any money left stays on the card for another shop. To try [that page](https://sovereignrail.vercel.app/?assist) on its own, select **Make a demo card**.
7. Select **Save backup** for a password-encrypted `.json` file. **Restore a program from a backup** on the first step opens it in another browser.
8. Use **Guardian controls** to govern the program. Sign as any two of the three guardians, then send. **Pause program** makes every claim and payment fail until it is resumed. **Start round 2** lets every household claim again with the same card. **Return to treasury** opens when claims close, so choose **2 min test** on the first step to see it.
9. Open a card and select **Cancel and replace** if it was lost. The old card is refused, and the household gets a spare that was sealed with the list. **Remove household** and **Add household** work the same way, without changing anyone else's card.
10. In a claimed voucher, select **Share a spending pass** to let a relative or carer pay one shop up to a limit. Open the link in another profile, pay, then select **Cancel pass**.
11. Open **Donor report** to print or save a PDF: money received, paid and left, payments per shop, dates and every transaction, with anonymous codes instead of names.

The private voucher code travels after the `#` in the link, which browsers do not send to a server. Anyone holding a card can claim it, so treat cards like cash. The agency creates the codes, so its browser could match claims to names until it selects **Clear private codes from this browser**. Backups and exported or printed copies keep that ability. See [what stays private](docs/ARCHITECTURE.md#privacy-and-limitations).

## Verify the results

| Testnet evidence from December 22, 2026 | Claim | Settlement | Recipient balance |
| --- | --- | --- | --- |
| [XLM · browser signing key](web/src/xlm-run.json) | [50 XLM](https://stellar.expert/explorer/testnet/tx/d5e1b47c165756743bc14ea896e59bbfb918e10ff44ccc6e217c82b60377ebdf) | [20 XLM](https://stellar.expert/explorer/testnet/tx/eff9307c14f2bc5e7a9a65d549e1fd2e8ebd9d1650301729235ba9276255ac70) | [30 XLM](https://sovereignrail.vercel.app/?receipt=149225718539529) |
| [USDC · WebAuthn virtual authenticator](web/src/usdc-run.json) | [0.50 USDC](https://stellar.expert/explorer/testnet/tx/8a325be8b0e3b996a03d1bed300486ba906e56f924f098a95dce84f8633c9c16) | [0.20 USDC](https://stellar.expert/explorer/testnet/tx/a908cce1573e7ef7e309834bd2219b5cb0cbed98e663ac382db736b8da5a7a54) | [0.30 USDC](https://sovereignrail.vercel.app/?receipt=188004426458774) |

The [guardian run](web/src/guardian-run.json) used one four-household program. Each action carried two ML-DSA-87 signatures made in the browser:

| Action | Result |
| --- | --- |
| [Pause](https://stellar.expert/explorer/testnet/tx/4ce80aab71802f0386b1c7fbfd50b3c30740b8c000b7ee2649e3042241927cd0) | A claim was refused in simulation |
| [Resume](https://stellar.expert/explorer/testnet/tx/06af9fdcceb1710f673aa6f3a0d8347f4cb31cfcda28b1c3c80a7ddf52a1c602) | [The same claim succeeded](https://stellar.expert/explorer/testnet/tx/16aa97e4ca813601d12dd08f493c547c0dd123eca4c1d1f4837d5b0caeaa0ee7) |
| [Cancel a lost card](https://stellar.expert/explorer/testnet/tx/9d95b4bd670ab2d63224783712e544a05b247a51e607e6eabbc66e10c72d8ee3) | The old card was refused and [its replacement claimed](https://stellar.expert/explorer/testnet/tx/f087d395a5cc9acb396a76a168a62f5edde1e9fd23c4c3eefaa30cfb235b11fe) |
| [Open round 2](https://stellar.expert/explorer/testnet/tx/577a38ff4465f20fd8caae67bdefc6b7d659de3cb7c6a7bd497402b3569f825a) | Two households claimed again under the new round ([first](https://stellar.expert/explorer/testnet/tx/acf47e5f7600519b59cad314b4f3d6f2aaeabcf6c0a6e787876a5e8f9439bc58), [second](https://stellar.expert/explorer/testnet/tx/3c37517992d4354d7b351d01d0d0530c89893a2934aaac9a94169c57c4239cc5)). One reused its round 1 card |

In a separate program, a household [shared a spending pass](https://stellar.expert/explorer/testnet/tx/f780da995bc1a52d2c63d140f2b5cbaa460a794a0bc119218bac051cd46db1c3), a helper [paid 10 XLM with it](https://stellar.expert/explorer/testnet/tx/9d9f686160346522ec5897862eca1e7685b7db93552414d86796ae3db7838a21), and the household [cancelled it](https://stellar.expert/explorer/testnet/tx/7d57ba81c9cade83b20851101d462514a03ec2aa214e5624682a14a78439bdb0). The [donor report](https://sovereignrail.vercel.app/?report=132646630581921) lists every guardian action.

The [agency run](web/src/agency-run.json) funded 24 sample households with $25.00 of test USDC each, under [one root](https://stellar.expert/explorer/testnet/tx/94475f63802962cd725bcfd0da21492489eda8f036abd93be057ffc2b24d7102). Four households claimed ([first](https://stellar.expert/explorer/testnet/tx/11927d7fcfb71d85af1d2d5c964e826206ab17123f3f824f81b027ad6078629a), [second](https://stellar.expert/explorer/testnet/tx/f25a944ffafd2c55fa5b80f75767dc4c5653e4ed5c6d43f8ede57f2a3b893760), [third](https://stellar.expert/explorer/testnet/tx/b16b61f5a0af6eb267962a2d6aa018244183bfb1f0eaad632e6d6f7934e86fa8), [fourth](https://stellar.expert/explorer/testnet/tx/4f891dffbf0503c3fd625c4ed13b3c32b92f033c3a84e602afd961839c31e02f)). One of them used only a printed card, scanned by one shop and emptied at a second. Its [donor report](https://sovereignrail.vercel.app/?report=32704141544595) reads $500.00 + $55.00 + $45.00 + $0.00 = $600.00 USDC. The camera in this test was simulated.

- [Vault on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCVYSSU57SM4NLUPZGIBA7AAUWWVNHN52Y2TS3C47I5BFNH56NE6MD5O) · `CCVYSSU57SM4NLUPZGIBA7AAUWWVNHN52Y2TS3C47I5BFNH56NE6MD5O`
- [Smart account WASM upload](https://stellar.expert/explorer/testnet/tx/c7b88d2b1c9a342834ff205ae9c71ca8a447b1766d91b7973fd7a1a86b6a5a8a) · Each visitor deploys their own instance from [this configuration](web/src/judge.json).
- [2-of-3 pause](https://stellar.expert/explorer/testnet/tx/4cf625faf16adcdd80823fb5739bf6dc22d8d82521167c2bd167b85d8dddd0ad) and [resume](https://stellar.expert/explorer/testnet/tx/a90bf034600b7b68bc7fba42fef4add328cc0620271acf5b598389f1f573380d) on aid program 1001 during deployment. The demo operator holds those test guardians.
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

The smoke test uses installed Google Chrome. With the development app running, `npm run test:live --prefix web` opens two isolated browsers, exercises XLM and USDC, checks refusal paths, reloads the sessions and verifies receipts in new mobile-sized contexts. `npm run test:agency --prefix web` publishes a 24-household list, reloads halfway, claims from three browser profiles, scans a printed card through a simulated camera, spends it at two shops, restores an encrypted backup in another browser, pays with a visitor's demo card, tries a copied and an altered card, checks the donor report, and checks that no request contains a name, reference, ID number, phone number or voucher code. Add `-- USDC` for the USDC version. `npm run test:guardians --prefix web` signs with the guardians in the browser and covers pause, resume, card replacement, a second round, the two-minute expiry, spending passes, the side-by-side view and a 4,096-household program. Add `-- guardians`, `-- expiry`, `-- beside` or `-- scale` to run one part, which suits a computer with little free memory. **These tests create new Testnet programs and transactions.** Set `BASE_URL` to test another deployment. Set `CHROME=chromium` to use a Playwright-managed Chromium installation.

## Why this workflow

[Stellar Aid Assist](https://stellar.org/case-studies/unhcr) demonstrates the value of cash assistance. Our specific use case is a grant with a pre-agreed merchant policy and a reconciliation requirement. Merchant category enforcement cannot establish the contents of a basket or physical delivery. We have not validated adoption with an aid organization.

The [architecture and operator guide](docs/ARCHITECTURE.md) describes the trust model, contract calls, demonstration limits and how to deploy a separate fixture. The single-operator proving setup, local synthetic issuer and single-operator guardian custody are for demonstration only. The code is unaudited. Do not use real funds or personal information.

[MIT license](LICENSE) · AI-assisted implementation and testing with Codex.
