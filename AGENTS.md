# AGENTS.md — SovereignRail (Stellar Hacks: Full Orbit)

Quick operational reference for developers, hackathon judges, and automated agents inspecting **SovereignRail**.

## Repository Map
- `contracts/sovereign-vault/` — Soroban Protocol 30 (`soroban-sdk 30.1.0`) vault implementing CAP-80 BN254 Groth16 verification, CAP-84 `MuxedAddress` (`W...`) program funding, CAP-87 M-of-N FIPS 204 ML-DSA-87 governance (the vault stores key fingerprints, approvals carry the keys), CAP-82 `U256` checked utilization math, fixed-denomination zero-XLM claims, guardian-approved card cancellation (`pqc_revoke_nullifiers`), category-restricted merchant redemptions, guardian-approved shops per program, one-time bills, and exact proportional refunds to every donor (`refund_expired`).
- `contracts/passkey-account/` — Custom Soroban Smart Account (`CustomAccountInterface`) with WebAuthn `secp256r1` passkey auth and delegated Ed25519 session keys (CAP-71-01/02) bounded by program, shop, amount, purchase count and deadline.
- `zk-prover/` — Rust BN254 Groth16 Poseidon Merkle eligibility prover (`ark-bn254`, `ark-groth16`, depth 12 for 4,096 households) and FIPS 204 ML-DSA-87 guardian signer (`fips204`). The browser runs both as WebAssembly, built with the `prover` profile.
- `relayer/` — Optional read-only loopback API, local governance CLI and Testnet deployment tools.
- `web/` — Standalone React 19 + Vite judge walkthrough with a "Try to cheat" panel (simulations on the live vault), browser proving, sponsored XLM and USDC checkout, public donor receipts, and an agency console (`/?agency`) that turns a household list into private claim cards with encrypted backups, assisted checkout for printed cards (`/?assist`) a printable donor report (`/?report=ID`), browser-signed guardian controls, spending passes (`/?pass`), a shop till (`/?merchant`), guardian signing across devices (`/?guardian`), household self-enrollment (`/?enroll`), co-funding from the donor report (`/?fund=W...`), an offline app with signed offline payments, English, Spanish, French and Arabic field pages and a side-by-side view of the household, shop and donor pages.
- `scripts/judge-verify.mjs` — `npm run judge`: seven read-only checks against Testnet with separate cryptography libraries. The same checks run in the browser at `/?replay`.
- `docs/SECURITY.md` — each threat, the test that covers it, and what is not protected. A unit test checks that every named test exists.
- `deployment.testnet.json` — Public manifest of live Stellar Testnet Contract IDs, `W...` muxed addresses, and verified transaction hashes.

## Verification Commands
```bash
# 1. Run full Rust contract + real BN254 Groth16 + ML-DSA-87 test suite
cargo test

# 2. Build optimized Protocol 30 WASMs and release ZK prover
stellar contract build --package sovereign-vault
stellar contract build --package passkey-account
cargo build --release -p zk-prover

# 3. Optional fresh deployment in a separate clean checkout
npm ci --prefix relayer
npm run deploy:testnet --prefix relayer

# 4. Run the walkthrough against the existing Testnet deployment
# (`npm start` in the root does the same. The compiled prover is committed, so no Rust.
# Rebuild it with `npm run proof --prefix web` after `rustup target add wasm32-unknown-unknown`)
npm ci --prefix web
npm run dev --prefix web
# In another terminal, with Chrome installed
npm run test:live --prefix web
npm run test:agency --prefix web
npm run test:guardians --prefix web   # or add -- guardians | expiry | early | beside | scale
npm run test:till --prefix web             # shop till; or add -- shop | join | demo | unfinished | short
npm run test:multi-guardian --prefix web   # guardians in separate browser profiles
npm run test:enroll --prefix web           # households that keep their own secret
npm run test:cofund --prefix web           # several donors, one pool; or add -- gifts | dollars
npm run test:wallet --prefix web           # optional Varial wallet, with a stand-in
npm run test:languages --prefix web        # four languages at four widths
# Offline tests need the production build: npm run build && npm run preview in web,
# then set BASE_URL to the address it prints
npm run test:offline --prefix web          # or add -- office | shop | cancelled
# Lint and formatting, also run in CI with cargo fmt and clippy
npm run lint --prefix web
# Read-only checks of the live deployment, a few seconds
npm run judge
# Stellar's RPC server keeps events for seven days. If the last check says SKIP,
# this makes new claims and payments on the live site, and then it passes again
BASE_URL=https://sovereignrail.vercel.app npm run test:live --prefix web
# Shops, bills, three donors and refunds on Testnet, with fresh accounts
npm run check:vault --prefix relayer
# Keep the recorded evidence from being archived. Anyone can run it, no keys needed
npm run keep:alive --prefix relayer -- 21 6000   # days, most XLM for one transaction
```

## Security & Scope Notes
- `docs/internal/` and `.env.relayer.json` are strictly gitignored.
- Do not commit `.env.judge-guardians.json`, private keys or `relayer/data/pk.bin`.
- CAP-84 transfers do not auto-trigger contract callbacks; funding always routes explicitly through `fund_program_muxed(donor, target: MuxedAddress, amount)`.
