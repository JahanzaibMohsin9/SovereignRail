# Security

SovereignRail is unaudited and runs on Stellar Testnet with test money. This page lists what we tried to break, what stops each attack, and the test that shows it. It then lists what is **not** protected. For how each part works, see the [architecture guide](ARCHITECTURE.md).

## Who is trusted with what

| Role | Can | Cannot |
| --- | --- | --- |
| Household or helper | Spend its own voucher at approved shops, within a pass's limits | Claim twice in a round, spend elsewhere, or withdraw cash |
| Shop | Be paid, once per bill | Take money without the voucher owner's signature, except from a printed card it can read |
| Agency | Choose the list, print cards, start a program | Take money out, change the vault's totals, or act as guardians when others hold the keys |
| Any 2 of 3 guardians | Pause, cancel cards, open a round, change shops, close early | Send money to themselves. Closing early only returns it to donors |
| Whoever runs a server or relayer | Refuse to pass on a transaction | Change who is paid, or how much |
| Vault admin | Edit the shared shop list that all programs start with | Move program funds, or act for a program's guardians |
| Whoever made the proving parameters | **Forge eligibility proofs**, if they kept the setup randomness | See [what is not protected](#what-is-not-protected) |

## Threats and the tests that cover them

Contract tests run with `cargo test --locked`. They use real Groth16 proofs and real ML-DSA-87 signatures, not mocks. The vault's tests are in [`test.rs`](../contracts/sovereign-vault/src/test.rs) and the account's are at the end of its [`lib.rs`](../contracts/passkey-account/src/lib.rs). Unit tests run with `npm run test:unit --prefix web`. Browser tests run against Testnet.

### Proofs and claims

| Threat | What stops it | Test |
| --- | --- | --- |
| **Nullifier alias.** The same nullifier plus a multiple of the field's modulus still verifies, but looks unused. | Only the reduced encoding is accepted: `NonCanonicalNullifier` | `a_household_claims_once_and_pays_covered_shops` tries four aliases. `a_cancelled_card_never_claims_and_its_money_stays` tries one when cancelling |
| **Forged Merkle proof.** Someone outside the list claims. | The circuit recomputes the root, and the vault supplies its own root to the verifier: `InvalidZkProof` | `the_same_card_claims_again_in_a_second_round` proves against an old list. `a_household_outside_the_list_misses_the_root` covers the prover |
| **Front-running.** Someone copies a pending claim and swaps in their own address. | The recipient is a public input of the proof: `InvalidZkProof` | `a_household_claims_once_and_pays_covered_shops` sends the proof to an attacker first |
| **Second claim** in the same round. | `NullifierAlreadySpent` | `a_household_claims_once_and_pays_covered_shops` |
| **Claim ahead of time** with a proof for a future round. | The round is a public input: `InvalidZkProof` | `the_same_card_claims_again_in_a_second_round` |
| **Lost or stolen card.** | Two guardians cancel it, in this round and later ones: `CardCancelled` | `a_cancelled_card_never_claims_and_its_money_stays` |

### Guardians

| Threat | What stops it | Test |
| --- | --- | --- |
| **Replayed approval.** Old ML-DSA-87 signatures are sent again. | Every message holds the network, vault, program and a counter that moves after each action | `guardians_pause_claims_and_payments_but_not_refunds` replays a used approval |
| **Approval moved to another action.** | The message names the exact action and cards | `a_cancelled_card_never_claims_and_its_money_stays` reuses signatures made for a different card |
| **Signature from another key.** A stranger signs, or one guardian signs in another's place. | The vault stores a SHA-256 fingerprint of each key and refuses any other: `WrongGuardianKey` | `a_signature_only_counts_with_the_key_the_program_committed_to` |
| **One guardian counted twice.** | `DuplicatePqcSigner` when signing. Programs with a repeated key are refused when created: `InvalidPqcConfig` | `guardians_pause_claims_and_payments_but_not_refunds`, `a_program_needs_distinct_guardians` |
| **Misleading request.** The screen says one thing and the bytes say another. | Each device rebuilds the message from what it shows and reads the keys and counter from the vault | `multi-guardian.mjs`: altered, foreign and unauthorized requests |
| **Early close to take the money.** | Refunds go only to recorded donors, in exact shares | `guardians_can_close_a_program_early_and_only_donors_gain`, `unclaimed_money_returns_to_every_donor_in_exact_shares` |

### Payments

| Threat | What stops it | Test |
| --- | --- | --- |
| **Spending pass abused:** too much, too often, wrong shop, too late, or after it was cancelled. | The household's own account checks all of these on every payment | `a_spending_pass_stays_inside_its_limits`, and `session_policy_lifecycle` for refused policies |
| **Passkey answer reused** for another site or payment. | The account checks the origin, relying party and challenge | `client_data_binds_rp_and_challenge` |
| **Bill paid twice.** | A bill reference is used up by its payment: `BillAlreadyPaid` | `a_bill_is_found_by_its_code_and_paid_once` |
| **Bill opened while paused**, or gone before the customer pays. | `ProgramPaused`, and a lifetime set for each bill | `a_paused_program_takes_no_bills`, `a_bill_outlives_a_short_default_lifetime` |
| **Bill lowered by the customer.** A bill is a plain link, so its amount can be edited before it is paid. | **Detected, not prevented.** The vault pays the signed amount and uses up the reference. The till compares it with the bill, warns the shop and charges the rest as a new bill | `a bill that was lowered before it was paid is never settled`, and `till.mjs` on Testnet |
| **Payment to an unapproved shop.** | `MerchantNotRegistered` or `CategoryNotAllowed` | `guardians_add_change_and_stop_shops_for_one_program` |
| **Offline approval altered,** or a pass with raised limits. | The till checks the household's signature over every field. The vault checks again at settlement | `a pass proves its limits with the household's own signature` |
| **Offline double spend.** | **Limited, not prevented.** The till accepts no more than the balance it last saw or the pass's limit, less what it has already queued. An approval lapses after 17,280 ledgers, about a day. The shop carries the risk until it settles | `offline.mjs`: a bill over the remaining limit is blocked, and a pass cancelled meanwhile is refused at settlement |
| **Wallet returns a different transaction** from the one shown. | The app compares hashes and sends nothing if they differ | `wallet.mjs`, with a stand-in for Varial |

### Files and exports

| Threat | What stops it | Test |
| --- | --- | --- |
| **Spreadsheet formula** hidden in a household's name. | Cells that start with `=`, `+`, `-`, `@` or a tab are written as text | `exports cannot run as spreadsheet formulas` |
| **Backup altered or opened by someone else.** | AES-256-GCM detects any change. The key comes from PBKDF2-SHA-256 with 600,000 rounds | `wrong passwords, altered files and other vaults are refused` |
| **Names or codes readable** in a backup. | Only the format, vault and date are outside the encryption | `the file shows no names, codes or keys` |
| **Report that hides a payment.** | The report compares its list with the vault's own totals and says when they differ | `a missing or altered payment is never called complete` |

## What is not protected

- **The proving setup trusts one operator.** They generated the Groth16 parameters alone. The randomness is not saved, but nobody else can check that. Anyone who kept it could forge claims, empty the unclaimed part of any pool and spend it at approved shops. Real use needs a multi-party ceremony.
- **No outside audit** of the contracts, the circuit or the app.
- **A printed card works like cash.** Whoever reads it can claim it or, at a shop, spend it until guardians cancel it. Staff who scan a card could charge it without consent. The checkbox is a reminder, not a control.
- **The agency can link claims to names** for cards it printed, until it clears its private codes. Households that [enroll themselves](ARCHITECTURE.md#self-enrollment) avoid this.
- **The agency chooses the list.** It could invent households. The proof shows that a claim came from the list, not that the list is honest.
- **Amounts, times and addresses are public.** In a small program that can be enough to guess who claimed.
- **The browser is trusted.** Malware, a bad extension or a changed copy of the site could read keys that the page holds. Test accounts keep their key in browser storage.
- **Demo guardians share one browser** unless you choose separate devices. ML-DSA-87 protects only their approvals. Stellar accounts, passkeys and Groth16 are not post-quantum.
- **Claimed money never returns to donors.** Refunds cover only what nobody claimed. If a household loses its phone after claiming and has no recovery code, or never spends its voucher, that money stays in the vault under its name.
- **Goods are not tracked.** The vault knows which shop was paid, not what it handed over.

Please report a problem by opening an issue on GitHub. No real funds are at risk.
