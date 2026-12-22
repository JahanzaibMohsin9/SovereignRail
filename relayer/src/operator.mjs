// Offline operator entry point for Testnet top-ups and threshold policy demos.
import fs from "node:fs";
import path from "node:path";
import { Address, Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import {
  ROOT_DIR,
  readContract,
  invokeContract,
  makeMuxedContractScVal,
  runPqcSign,
  buildMlDsaApprovalsScVal,
} from "./stellar-client.mjs";
const [action, id, amount] = process.argv.slice(2);
if (!["fund", "pause", "resume"].includes(action) || !/^\d{1,19}$/.test(id))
  throw Error("Use fund PROGRAM STROOPS, pause PROGRAM or resume PROGRAM");
const load = (file) => JSON.parse(fs.readFileSync(path.join(ROOT_DIR, file)));
const manifest = load("deployment.testnet.json"),
  local = load(".env.relayer.json");
const contractId = manifest.contracts.sovereignVault;
const pid = nativeToScVal(BigInt(id), { type: "u64" });
let result;
if (action === "fund") {
  if (!/^[1-9]\d{0,12}$/.test(amount))
    throw Error("Provide a positive integer amount in stroops");
  const donor = Keypair.fromSecret(local.donorSecret);
  result = await invokeContract({
    contractId,
    method: "fund_program_muxed",
    args: [
      new Address(donor.publicKey()).toScVal(),
      makeMuxedContractScVal(contractId, BigInt(id)).scVal,
      nativeToScVal(BigInt(amount), { type: "i128" }),
    ],
    signerKeypair: donor,
  });
} else {
  const admin = Keypair.fromSecret(local.adminSecret);
  const flag = nativeToScVal(action === "pause", { type: "bool" });
  const msg = await readContract({
    contractId,
    method: "preview_pqc_pause_msg",
    args: [pid, flag],
    sourcePublicKey: admin.publicKey(),
  });
  const guardians = Object.hasOwn(manifest.programs, id)
    ? local.guardians
    : load(".env.judge-guardians.json");
  const approvals = guardians.slice(0, 2).map((g, i) => ({
    signerIndex: i,
    publicKeyHex: g.public_key_hex,
    signatureHex: runPqcSign(g.secret_key_hex, Buffer.from(msg).toString("hex"))
      .signature_hex,
  }));
  result = await invokeContract({
    contractId,
    method: "pqc_set_paused",
    args: [pid, flag, buildMlDsaApprovalsScVal(approvals)],
    signerKeypair: admin,
  });
}
console.log(result.explorerUrl);
