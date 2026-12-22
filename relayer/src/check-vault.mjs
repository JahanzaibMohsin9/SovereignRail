// Live check of a program's whole life on Testnet, with accounts made for this run:
// three donors, a shop that guardians approve, a bill paid once, and exact refunds.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  CATEGORIES,
  ROOT_DIR,
  buildMlDsaApprovalsScVal,
  buildProofScVal,
  fundWithFriendbot,
  getNativeXlmSacId,
  hexToBytesScVal,
  invokeContract,
  makeMuxedContractScVal,
  readContract,
  runPqcKeygen,
  runPqcSign,
  runProverGenerateProof,
  runProverTree,
} from "./stellar-client.mjs";

const manifest = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "deployment.testnet.json")),
);
const contractId = manifest.contracts.sovereignVault;
const VOUCHER = 100_000_000n; // 10 XLM
const GIFTS = [1_000_000_001n, 333_333_333n, 70_000_000n];
const SECONDS = 100;

const typed = (type) => (value) => nativeToScVal(value, { type });
const [u64, u32, i128, text] = ["u64", "u32", "i128", "string"].map(typed);
const flag = (value) => nativeToScVal(value);
const account = (kp) => new Address(kp.publicKey()).toScVal();
const program = BigInt("0x" + randomBytes(6).toString("hex"));
const id = u64(program);

const [agency, second, third, shop, person] = Array.from({ length: 5 }, () =>
  Keypair.random(),
);
const donors = [agency, second, third];
const call = async (signerKeypair, label, method, ...args) => {
  const result = await invokeContract({
    contractId,
    method,
    args,
    signerKeypair,
  });
  console.log(`${label}: ${result.explorerUrl}`);
  return result.retval;
};
const read = (method, ...args) =>
  readContract({
    contractId,
    method,
    args,
    sourcePublicKey: agency.publicKey(),
  });
const refused = (promise, code) =>
  assert.rejects(promise, (e) => e.message.includes(`Contract, #${code})`));

await Promise.all(
  [...donors, shop, person].map((kp) => fundWithFriendbot(kp.publicKey())),
);
const guardians = [1, 2, 3].map(() =>
  runPqcKeygen(randomBytes(32).toString("hex")),
);
const secrets = [1, 2].map(() => randomBytes(32).toString("hex"));
const salts = [1, 2].map(() => randomBytes(32).toString("hex"));
const root = runProverTree(secrets, salts).merkle_root;
const { proof } = runProverGenerateProof({
  pkPath: path.join(ROOT_DIR, "web", "public", "parameters.bin"),
  secrets,
  salts,
  claimIndex: 0,
  programId: program,
  epoch: 1,
  denomination: VOUCHER,
  recipient: person.publicKey(),
});

const expires = Math.floor(Date.now() / 1000) + SECONDS;
await call(
  agency,
  "Program created",
  "create_program",
  account(agency),
  id,
  text("Shared relief pool"),
  u32(0),
  new Address(getNativeXlmSacId()).toScVal(),
  i128(VOUCHER),
  u32(CATEGORIES.FOOD),
  hexToBytesScVal(root),
  u64(1n),
  u64(BigInt(expires)),
  xdr.ScVal.scvVec(guardians.map((g) => hexToBytesScVal(g.public_key_hex))),
  u32(2),
);
// All three pay at the same moment, so they usually share a ledger.
const target = makeMuxedContractScVal(contractId, program);
await Promise.all(
  donors.map((kp, i) =>
    call(
      kp,
      `Donor ${i + 1} funded the pool`,
      "fund_program_muxed",
      account(kp),
      target.scVal,
      i128(GIFTS[i]),
    ),
  ),
);

const everyone = xdr.ScVal.scvVec(donors.map(account));
const local = [
  account(shop),
  text("Village Market"),
  u32(CATEGORIES.FOOD),
  flag(true),
];
const message = Buffer.from(
  await read("preview_pqc_merchant_msg", id, ...local),
).toString("hex");
const approvals = buildMlDsaApprovalsScVal(
  [0, 2].map((signerIndex) => ({
    signerIndex,
    publicKeyHex: guardians[signerIndex].public_key_hex,
    signatureHex: runPqcSign(guardians[signerIndex].secret_key_hex, message)
      .signature_hex,
  })),
);
const bill = [id, account(shop), i128(25_000_000n)];
const reference = u64(BigInt("0x" + randomBytes(7).toString("hex")));
await refused(
  read("open_bill", account(agency), ...bill, u32(7), reference),
  15,
);
await call(
  agency,
  "Two guardians approved a local shop",
  "pqc_set_merchant",
  id,
  ...local,
  approvals,
);
const added = (await read("get_shops", id)).find(
  (s) => s.address === shop.publicKey(),
);
assert(added.local && added.active);

const code = u32(Math.floor(Math.random() * 1_000_000));
await Promise.all([
  call(
    shop,
    "The shop posted a bill",
    "open_bill",
    account(shop),
    ...bill,
    code,
    reference,
  ),
  call(
    agency,
    "A household claimed with a proof",
    "claim_voucher_zk",
    id,
    account(person),
    hexToBytesScVal(proof.nullifier_hash),
    buildProofScVal(proof),
  ),
]);
const found = await read("get_bill", id, code);
const payment = [
  id,
  account(person),
  new Address(found.merchant).toScVal(),
  i128(found.amount),
  u64(found.reference),
];
await call(person, "The household paid it", "redeem_voucher", ...payment);
assert.equal(
  await read("get_bill_payment", id, account(shop), reference),
  found.amount,
);
await refused(
  invokeContract({
    contractId,
    method: "redeem_voucher",
    args: payment,
    signerKeypair: person,
  }),
  28,
);
await refused(read("refund_expired", id, everyone), 11);

const wait = expires * 1000 + 8000 - Date.now();
if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
// Anyone may start the refund. The shop does it here.
const returned = await call(
  shop,
  "Unclaimed money returned",
  "refund_expired",
  id,
  everyone,
);
const total = GIFTS.reduce((sum, gift) => sum + gift);
const list = await read("get_donors", id, xdr.ScVal.scvVoid(), u32(20));
// Shares follow the order in which the gifts arrived, oldest first.
let before = 0n;
for (const d of list.toReversed()) {
  const scaled = (point) => ((total - VOUCHER) * point) / total;
  assert.equal(d.refunded, scaled(before + d.given) - scaled(before));
  before += d.given;
  console.log(`  ${d.donor.slice(0, 6)}… gave ${d.given}, got ${d.refunded}`);
}
assert.equal(list.length, 3);
assert.equal(returned, total - VOUCHER);
assert.equal(
  list.reduce((sum, d) => sum + d.refunded, 0n),
  returned,
);
const p = await read("get_program", id);
assert.equal(p.total_funded, p.total_claimed + p.total_refunded);
console.log(
  `Program ${program}: every unit is accounted for (${target.wAddress})`,
);
