import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "..", "..");
export const PROVER_BIN = path.join(
  ROOT_DIR,
  "target",
  "release",
  process.platform === "win32" ? "zk-prover.exe" : "zk-prover",
);
export const RPC_URL =
  process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const EXPLORER_BASE = "https://stellar.expert/explorer/testnet";

export const server = new rpc.Server(RPC_URL);

export const CATEGORIES = {
  FOOD: 1 << 0,
  MEDICINE: 1 << 1,
  SHELTER: 1 << 2,
  EDUCATION: 1 << 3,
  CLOUD_SAAS: 1 << 4,
  TRAVEL: 1 << 5,
  WELLNESS: 1 << 6,
  GENERAL: 1 << 7,
};

export const CATEGORY_LABELS = [
  { bit: 1 << 0, key: "FOOD", label: "Food & Groceries" },
  { bit: 1 << 1, key: "MEDICINE", label: "Medicine & Clinics" },
  { bit: 1 << 2, key: "SHELTER", label: "Shelter & Utilities" },
  { bit: 1 << 3, key: "EDUCATION", label: "Education" },
  { bit: 1 << 4, key: "CLOUD_SAAS", label: "Cloud & SaaS" },
  { bit: 1 << 5, key: "TRAVEL", label: "Travel & Transit" },
  { bit: 1 << 6, key: "WELLNESS", label: "Health & Wellness" },
  { bit: 1 << 7, key: "GENERAL", label: "General Payroll" },
];

export function decodeCategories(mask) {
  return CATEGORY_LABELS.filter((c) => (mask & c.bit) !== 0).map(
    (c) => c.label,
  );
}

/**
 * Encode a CAP-84 W... Muxed Contract Address StrKey + ScVal from (contractId, u64 subId).
 */
export function makeMuxedContractScVal(contractId, subIdBigInt) {
  const rawContract = StrKey.decodeContract(contractId);
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64BE(BigInt(subIdBigInt));
  const wAddress = StrKey.encodeMuxedContract(
    Buffer.concat([Buffer.from(rawContract), idBuf]),
  );
  return { scVal: new Address(wAddress).toScVal(), wAddress };
}

export function hexToBytesScVal(hexStr) {
  return xdr.ScVal.scvBytes(Buffer.from(hexStr.replace(/^0x/, ""), "hex"));
}

export function buildVkScVal(vkJson) {
  // Struct fields MUST be sorted alphabetically in Soroban ScMap!
  // Groth16VerifyingKey fields: alpha_g1, beta_g2, delta_g2, gamma_g2, ic
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("alpha_g1"),
      val: hexToBytesScVal(vkJson.alpha_g1),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("beta_g2"),
      val: hexToBytesScVal(vkJson.beta_g2),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("delta_g2"),
      val: hexToBytesScVal(vkJson.delta_g2),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("gamma_g2"),
      val: hexToBytesScVal(vkJson.gamma_g2),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("ic"),
      val: xdr.ScVal.scvVec(vkJson.ic.map((h) => hexToBytesScVal(h))),
    }),
  ]);
}

export function buildProofScVal(proofJson) {
  // Groth16Proof fields sorted alphabetically: a, b, c
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("a"),
      val: hexToBytesScVal(proofJson.a_g1),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("b"),
      val: hexToBytesScVal(proofJson.b_g2),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("c"),
      val: hexToBytesScVal(proofJson.c_g1),
    }),
  ]);
}

export function buildMlDsaApprovalsScVal(approvals) {
  // MlDsaApproval fields sorted alphabetically: signature, signer_index
  return xdr.ScVal.scvVec(
    approvals.map((a) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("signature"),
          val: hexToBytesScVal(a.signatureHex),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("signer_index"),
          val: nativeToScVal(a.signerIndex, { type: "u32" }),
        }),
      ]),
    ),
  );
}

export function buildProgramModeScVal(mode) {
  // Soroban integer-discriminant enums encode as u32 (0 = HumanitarianAid, 1 = GlobalPayroll)
  const val = mode === "GlobalPayroll" || mode === 1 ? 1 : 0;
  return nativeToScVal(val, { type: "u32" });
}

export function getNativeXlmSacId() {
  return Asset.native().contractId(NETWORK_PASSPHRASE);
}

export async function fundWithFriendbot(publicKey) {
  const resp = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`,
  );
  if (!resp.ok) {
    const txt = await resp.text();
    if (!txt.includes("createAccountAlreadyExist")) {
      throw new Error(`Friendbot failed for ${publicKey}: ${txt}`);
    }
  }
}

export async function invokeContract({
  contractId,
  method,
  args = [],
  signerKeypair,
  extraSigners = [],
}) {
  const account = await server.getAccount(signerKeypair.publicKey());
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed (${method}): ${sim.error}`);
  }

  let prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(signerKeypair, ...extraSigners);

  const sendResp = await server.sendTransaction(prepared);
  if (sendResp.status === "ERROR") {
    throw new Error(
      `sendTransaction failed (${method}): ${JSON.stringify(sendResp.errorResult)}`,
    );
  }

  const txHash = sendResp.hash;
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(txHash);
    if (res.status === "SUCCESS") {
      let retval = null;
      if (res.returnValue) {
        try {
          retval = scValToNative(res.returnValue);
        } catch {
          retval = res.returnValue;
        }
      }
      return {
        txHash,
        ledger: res.ledger,
        createdAt: res.createdAt,
        retval,
        explorerUrl: `${EXPLORER_BASE}/tx/${txHash}`,
      };
    }
    if (res.status === "FAILED") {
      throw new Error(`Transaction FAILED (${method}): ${txHash}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Transaction timeout (${method}): ${txHash}`);
}

export async function readContract({
  contractId,
  method,
  args = [],
  sourcePublicKey,
}) {
  const account = await server.getAccount(sourcePublicKey);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Read simulation failed (${method}): ${sim.error}`);
  }
  return sim.result ? scValToNative(sim.result.retval) : null;
}

// --- Native Rust zk-prover.exe CLI wrappers ---

function runProverJson(args) {
  const out = execFileSync(PROVER_BIN, args, {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  return JSON.parse(out);
}

export function runProverSetup(
  pkPath,
  vkPath,
  seedLabel = "SovereignRail-FullOrbit-2026",
) {
  return runProverJson(["setup", pkPath, vkPath, seedLabel]);
}

export function runProverTree(secrets, salts) {
  const tmp = path.join(
    os.tmpdir(),
    `sr-tree-${Date.now()}-${Math.random()}.json`,
  );
  fs.writeFileSync(tmp, JSON.stringify({ secrets, salts }));
  try {
    return runProverJson(["tree", tmp]);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {}
  }
}

export function runProverGenerateProof({
  pkPath,
  secrets,
  salts,
  claimIndex,
  programId,
  epoch,
  denomination,
  recipient,
}) {
  const tmp = path.join(
    os.tmpdir(),
    `sr-prove-${Date.now()}-${Math.random()}.json`,
  );
  fs.writeFileSync(
    tmp,
    JSON.stringify({
      pk_path: pkPath,
      secrets,
      salts,
      claim_index: claimIndex,
      program_id: Number(programId),
      epoch: Number(epoch),
      denomination: Number(denomination),
      recipient,
    }),
  );
  try {
    const t0 = Date.now();
    const proof = runProverJson(["prove", tmp]);
    return { proof, provingMs: Date.now() - t0 };
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {}
  }
}

export function runPqcKeygen(label) {
  return runProverJson(["pqc-keygen", label]);
}

export function runPqcSign(
  secretKeyHex,
  messageHex,
  context = "SovereignRail-v1",
) {
  const tmp = path.join(
    os.tmpdir(),
    `sr-sign-${Date.now()}-${Math.random()}.json`,
  );
  fs.writeFileSync(
    tmp,
    JSON.stringify({
      secret_key_hex: secretKeyHex,
      message_hex: messageHex,
      context,
    }),
  );
  try {
    return runProverJson(["pqc-sign", tmp]);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {}
  }
}

export function serializeBigInts(obj) {
  return JSON.parse(
    JSON.stringify(obj, (_, v) => {
      if (typeof v === "bigint") return v.toString();
      if (Buffer.isBuffer(v) || v instanceof Uint8Array)
        return Buffer.from(v).toString("hex");
      return v;
    }),
  );
}
