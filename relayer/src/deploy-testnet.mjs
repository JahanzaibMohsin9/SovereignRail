import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  CATEGORIES,
  EXPLORER_BASE,
  ROOT_DIR,
  buildMlDsaApprovalsScVal,
  buildProgramModeScVal,
  buildProofScVal,
  buildVkScVal,
  fundWithFriendbot,
  getNativeXlmSacId,
  hexToBytesScVal,
  invokeContract,
  makeMuxedContractScVal,
  readContract,
  runPqcKeygen,
  runPqcSign,
  runProverGenerateProof,
  runProverSetup,
  runProverTree,
  serializeBigInts,
} from "./stellar-client.mjs";

const ARTIFACTS_DIR = path.join(ROOT_DIR, "relayer", "data");
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

const VAULT_WASM = path.join(
  ROOT_DIR,
  "target",
  "wasm32v1-none",
  "release",
  "sovereign_vault.wasm",
);
function deployWasm(wasmPath, sourceSecret) {
  const out = execFileSync(
    "stellar",
    [
      "contract",
      "deploy",
      "--wasm",
      wasmPath,
      "--source-account",
      sourceSecret,
      "--network",
      "testnet",
    ],
    { encoding: "utf8" },
  );
  const lines = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^C[A-Z2-7]{55}$/.test(l));
  if (!lines.length) {
    throw new Error(
      `Could not parse contract ID from stellar deploy output:\n${out}`,
    );
  }
  return lines[lines.length - 1];
}

async function main() {
  console.log(
    "=== SovereignRail Live Stellar Testnet (Protocol 30) Deployment ===\n",
  );

  // 1. Generate BN254 Groth16 proving/verifying keys
  if (fs.existsSync(path.join(ROOT_DIR, ".env.relayer.json")))
    throw Error(
      "An operator deployment already exists. Use a separate clean checkout for a new vault.",
    );
  const pkPath = path.join(ARTIFACTS_DIR, "pk.bin");
  const vkPath = path.join(ARTIFACTS_DIR, "vk.json");
  console.log(
    "[1/10] Generating BN254 Groth16 setup from fresh randomness (pk.bin + vk.json)...",
  );
  const vkJson = runProverSetup(pkPath, vkPath);
  console.log(
    `       VK ready: ${vkJson.ic.length} IC points (4 public inputs)`,
  );

  // 2. Generate 3 FIPS 204 ML-DSA-87 post-quantum guardian keypairs (2-of-3 threshold)
  console.log(
    "[2/10] Generating 3 FIPS 204 ML-DSA-87 post-quantum guardian keypairs...",
  );
  const guardians = [
    {
      index: 0,
      role: "Relief Comptroller",
      ...runPqcKeygen(crypto.randomBytes(32).toString("hex")),
    },
    {
      index: 1,
      role: "Independent Audit Trustee",
      ...runPqcKeygen(crypto.randomBytes(32).toString("hex")),
    },
    {
      index: 2,
      role: "Treasury CFO Guardian",
      ...runPqcKeygen(crypto.randomBytes(32).toString("hex")),
    },
  ];
  console.log(
    `       ML-DSA-87 keys ready: pk=${guardians[0].pk_bytes}B, sk=${guardians[0].sk_bytes}B each`,
  );

  // 3. Generate & fund Testnet accounts via Friendbot
  console.log(
    "[3/10] Creating & funding Stellar Testnet accounts via Friendbot...",
  );
  const adminKp = Keypair.random();
  const donorKp = Keypair.random();
  const secondDonorKp = Keypair.random();
  // One default shop for every category an agency can offer.
  const merchants = [
    ["Fresh Grocer", "FOOD", "Food & Groceries"],
    ["MedCare Field Pharmacy", "MEDICINE", "Medicine & Clinics"],
    ["SafeHaven Lodging", "SHELTER", "Shelter & Housing"],
    ["OpenBook Learning Center", "EDUCATION", "Education & Training"],
    ["CloudStack Pro (Dev Infra)", "CLOUD_SAAS", "Cloud & SaaS"],
    ["SkyJet Airlines", "TRAVEL", "Travel & Transit"],
    ["Wellspring Wellness", "WELLNESS", "Wellness & Care"],
  ].map(([name, category, categoryName]) => {
    const kp = Keypair.random();
    return {
      name,
      category: CATEGORIES[category],
      categoryName,
      address: kp.publicKey(),
      secret: kp.secret(),
    };
  });
  const grocer = merchants[0];
  // Demo beneficiary #0 (starts with ZERO XLM — sponsored claim!)
  const beneficiary0Kp = Keypair.random();

  await Promise.all([
    fundWithFriendbot(adminKp.publicKey()),
    fundWithFriendbot(donorKp.publicKey()),
    fundWithFriendbot(secondDonorKp.publicKey()),
    ...merchants.map((m) => fundWithFriendbot(m.address)),
  ]);
  console.log(`       Admin/Relayer: ${adminKp.publicKey()}`);
  console.log(`       Donor/CFO:     ${donorKp.publicKey()}`);
  console.log(
    `       Zero-XLM Beneficiary #0: ${beneficiary0Kp.publicKey()} (unfunded!)`,
  );

  const txLog = [];
  const recordTx = (step, res, meta = {}) => {
    txLog.push({ step, ...res, ...meta, timestamp: new Date().toISOString() });
    console.log(`       -> TX [${step}]: ${res.txHash} (ledger ${res.ledger})`);
  };

  // 4. Deploy SovereignVault to Stellar Testnet
  console.log("[4/10] Deploying sovereign_vault.wasm to Stellar Testnet...");
  const vaultId = deployWasm(VAULT_WASM, adminKp.secret());
  console.log(`       SovereignVault Contract ID:  ${vaultId}`);

  // 5. Initialize SovereignVault with real BN254 Groth16 Verifying Key
  console.log("[5/10] Initializing SovereignVault (CAP-80 BN254 VK)...");
  const initRes = await invokeContract({
    contractId: vaultId,
    method: "initialize",
    args: [new Address(adminKp.publicKey()).toScVal(), buildVkScVal(vkJson)],
    signerKeypair: adminKp,
  });
  recordTx("initialize_vault_bn254_vk", initRes);

  // 6. Build Eligibility Merkle Trees for BOTH Programs (Humanitarian Aid #1001 & Global Payroll #2001)
  console.log(
    "[6/10] Building BN254 Poseidon Merkle eligibility trees (zero PII on-chain)...",
  );
  const aidCohort = [
    {
      label: "Family Cohort #01",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
    {
      label: "Family Cohort #02",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
    {
      label: "Family Cohort #03",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
    {
      label: "Family Cohort #04",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
  ];
  const payrollCohort = [
    {
      label: "Staff Engineer #01",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
    {
      label: "Protocol Researcher #02",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
    {
      label: "Product Designer #03",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
    {
      label: "Security Auditor #04",
      secret: crypto.randomBytes(32).toString("hex"),
      salt: crypto.randomBytes(32).toString("hex"),
    },
  ];

  const aidTree = runProverTree(
    aidCohort.map((c) => c.secret),
    aidCohort.map((c) => c.salt),
  );
  const payrollTree = runProverTree(
    payrollCohort.map((c) => c.secret),
    payrollCohort.map((c) => c.salt),
  );

  // 7. Create Program #1001 (Humanitarian Aid) & Program #2001 (Global Payroll) + register the default shops
  console.log(
    "[7/10] Creating Aid (#1001) & Payroll (#2001) programs + registering merchants...",
  );
  const xlmSacId = getNativeXlmSacId();
  const pqcSignersScVal = xdr.ScVal.scvVec(
    guardians.map((g) => hexToBytesScVal(g.public_key_hex)),
  );
  const expiresAt = Math.floor(Date.now() / 1000) + 86400 * 30;
  const aidDenom = 500_000_000n; // 50 XLM (7 decimals)
  const payrollDenom = 1_000_000_000n; // 100 XLM

  const createAidRes = await invokeContract({
    contractId: vaultId,
    method: "create_program",
    args: [
      new Address(donorKp.publicKey()).toScVal(),
      nativeToScVal(1001n, { type: "u64" }),
      nativeToScVal("Relief Cohort Alpha (Humanitarian Aid)", {
        type: "string",
      }),
      buildProgramModeScVal("HumanitarianAid"),
      new Address(xlmSacId).toScVal(),
      nativeToScVal(aidDenom, { type: "i128" }),
      nativeToScVal(
        CATEGORIES.FOOD | CATEGORIES.MEDICINE | CATEGORIES.SHELTER,
        { type: "u32" },
      ),
      hexToBytesScVal(aidTree.merkle_root),
      nativeToScVal(1n, { type: "u64" }),
      nativeToScVal(BigInt(expiresAt), { type: "u64" }),
      pqcSignersScVal,
      nativeToScVal(2, { type: "u32" }),
    ],
    signerKeypair: donorKp,
  });
  recordTx("create_program_1001_aid", createAidRes);

  const createPayRes = await invokeContract({
    contractId: vaultId,
    method: "create_program",
    args: [
      new Address(donorKp.publicKey()).toScVal(),
      nativeToScVal(2001n, { type: "u64" }),
      nativeToScVal("Distributed Engineering Payroll & Stipends", {
        type: "string",
      }),
      buildProgramModeScVal("GlobalPayroll"),
      new Address(xlmSacId).toScVal(),
      nativeToScVal(payrollDenom, { type: "i128" }),
      nativeToScVal(
        CATEGORIES.CLOUD_SAAS |
          CATEGORIES.TRAVEL |
          CATEGORIES.WELLNESS |
          CATEGORIES.GENERAL,
        { type: "u32" },
      ),
      hexToBytesScVal(payrollTree.merkle_root),
      nativeToScVal(1n, { type: "u64" }),
      nativeToScVal(BigInt(expiresAt), { type: "u64" }),
      pqcSignersScVal,
      nativeToScVal(2, { type: "u32" }),
    ],
    signerKeypair: donorKp,
  });
  recordTx("create_program_2001_payroll", createPayRes);

  for (const m of merchants) {
    const r = await invokeContract({
      contractId: vaultId,
      method: "register_merchant",
      args: [
        new Address(m.address).toScVal(),
        nativeToScVal(m.name, { type: "string" }),
        nativeToScVal(m.category, { type: "u32" }),
      ],
      signerKeypair: adminKp,
    });
    recordTx(
      `register_merchant_${m.categoryName.split(" ")[0].toLowerCase()}`,
      r,
    );
  }

  // 8. Fund BOTH programs via CAP-84 W... Muxed Contract Addresses!
  console.log(
    "[8/10] Funding both programs via CAP-84 W... Muxed Contract Addresses...",
  );
  const mux1001 = makeMuxedContractScVal(vaultId, 1001n);
  const fundAidRes = await invokeContract({
    contractId: vaultId,
    method: "fund_program_muxed",
    args: [
      new Address(donorKp.publicKey()).toScVal(),
      mux1001.scVal,
      nativeToScVal(5_000_000_000n, { type: "i128" }), // 500 XLM
    ],
    signerKeypair: donorKp,
  });
  recordTx("fund_program_1001_cap84_muxed", fundAidRes, {
    wAddress: mux1001.wAddress,
  });

  const coFundRes = await invokeContract({
    contractId: vaultId,
    method: "fund_program_muxed",
    args: [
      new Address(secondDonorKp.publicKey()).toScVal(),
      mux1001.scVal,
      nativeToScVal(2_500_000_000n, { type: "i128" }), // 250 XLM
    ],
    signerKeypair: secondDonorKp,
  });
  recordTx("co_fund_program_1001_second_donor", coFundRes, {
    wAddress: mux1001.wAddress,
  });

  const mux2001 = makeMuxedContractScVal(vaultId, 2001n);
  const fundPayRes = await invokeContract({
    contractId: vaultId,
    method: "fund_program_muxed",
    args: [
      new Address(donorKp.publicKey()).toScVal(),
      mux2001.scVal,
      nativeToScVal(10_000_000_000n, { type: "i128" }), // 1000 XLM
    ],
    signerKeypair: donorKp,
  });
  recordTx("fund_program_2001_cap84_muxed", fundPayRes, {
    wAddress: mux2001.wAddress,
  });

  // 9. Execute LIVE BN254 Groth16 Sponsored ZK Claim (0 XLM beneficiary) + Live Merchant Redemption!
  console.log(
    "[9/10] Generating REAL BN254 Groth16 proof & executing sponsored zero-XLM claim on Testnet...",
  );
  const { proof: aidProof, provingMs } = runProverGenerateProof({
    pkPath,
    secrets: aidCohort.map((c) => c.secret),
    salts: aidCohort.map((c) => c.salt),
    claimIndex: 0,
    programId: 1001,
    epoch: 1,
    denomination: Number(aidDenom),
    recipient: beneficiary0Kp.publicKey(),
  });
  console.log(
    `       Proof generated in ${provingMs}ms (nullifier=${aidProof.nullifier_hash.slice(0, 16)}...)`,
  );

  const zkClaimRes = await invokeContract({
    contractId: vaultId,
    method: "claim_voucher_zk",
    args: [
      nativeToScVal(1001n, { type: "u64" }),
      new Address(beneficiary0Kp.publicKey()).toScVal(),
      hexToBytesScVal(aidProof.nullifier_hash),
      buildProofScVal(aidProof),
    ],
    signerKeypair: adminKp, // Sponsored relayer pays gas! Beneficiary has 0 XLM!
  });
  recordTx("claim_voucher_zk_cap80_bn254", zkClaimRes, {
    provingMs,
    nullifier: aidProof.nullifier_hash,
    recipient: beneficiary0Kp.publicKey(),
  });

  // Historical fixture uses a funded classic account. Judges use the separate browser flow.
  await fundWithFriendbot(beneficiary0Kp.publicKey());
  const redeemRes = await invokeContract({
    contractId: vaultId,
    method: "redeem_voucher",
    args: [
      nativeToScVal(1001n, { type: "u64" }),
      new Address(beneficiary0Kp.publicKey()).toScVal(),
      new Address(grocer.address).toScVal(),
      nativeToScVal(200_000_000n, { type: "i128" }), // 20 XLM groceries
      nativeToScVal(0n, { type: "u64" }), // no bill number
    ],
    signerKeypair: beneficiary0Kp,
  });
  recordTx("redeem_voucher_food_merchant", redeemRes, {
    merchant: grocer.name,
    amountXlm: 20,
  });

  // 10. Execute LIVE 2-of-3 CAP-87 FIPS 204 ML-DSA-87 Post-Quantum Governance Pause + Unpause!
  console.log(
    "[10/10] Executing LIVE 2-of-3 CAP-87 FIPS 204 ML-DSA-87 Post-Quantum Governance on Testnet...",
  );
  const pauseMsgBuf = await readContract({
    contractId: vaultId,
    method: "preview_pqc_pause_msg",
    args: [
      nativeToScVal(1001n, { type: "u64" }),
      nativeToScVal(true, { type: "bool" }),
    ],
    sourcePublicKey: adminKp.publicKey(),
  });
  const pauseMsgHex = Buffer.from(pauseMsgBuf).toString("hex");
  const sig0 = runPqcSign(guardians[0].secret_key_hex, pauseMsgHex);
  const sig2 = runPqcSign(guardians[2].secret_key_hex, pauseMsgHex);
  const pauseRes = await invokeContract({
    contractId: vaultId,
    method: "pqc_set_paused",
    args: [
      nativeToScVal(1001n, { type: "u64" }),
      nativeToScVal(true, { type: "bool" }),
      buildMlDsaApprovalsScVal([
        {
          signerIndex: 0,
          publicKeyHex: guardians[0].public_key_hex,
          signatureHex: sig0.signature_hex,
        },
        {
          signerIndex: 2,
          publicKeyHex: guardians[2].public_key_hex,
          signatureHex: sig2.signature_hex,
        },
      ]),
    ],
    signerKeypair: adminKp,
  });
  recordTx("pqc_pause_ml_dsa_87_2of3", pauseRes, {
    sigBytesEach: sig0.sig_bytes,
  });

  // Unpause immediately so program #1001 is live & ready for interactive UI claims!
  const unpauseMsgBuf = await readContract({
    contractId: vaultId,
    method: "preview_pqc_pause_msg",
    args: [
      nativeToScVal(1001n, { type: "u64" }),
      nativeToScVal(false, { type: "bool" }),
    ],
    sourcePublicKey: adminKp.publicKey(),
  });
  const unpauseMsgHex = Buffer.from(unpauseMsgBuf).toString("hex");
  const uSig0 = runPqcSign(guardians[0].secret_key_hex, unpauseMsgHex);
  const uSig1 = runPqcSign(guardians[1].secret_key_hex, unpauseMsgHex);
  const unpauseRes = await invokeContract({
    contractId: vaultId,
    method: "pqc_set_paused",
    args: [
      nativeToScVal(1001n, { type: "u64" }),
      nativeToScVal(false, { type: "bool" }),
      buildMlDsaApprovalsScVal([
        {
          signerIndex: 0,
          publicKeyHex: guardians[0].public_key_hex,
          signatureHex: uSig0.signature_hex,
        },
        {
          signerIndex: 1,
          publicKeyHex: guardians[1].public_key_hex,
          signatureHex: uSig1.signature_hex,
        },
      ]),
    ],
    signerKeypair: adminKp,
  });
  recordTx("pqc_unpause_ml_dsa_87_2of3", unpauseRes, {
    sigBytesEach: uSig0.sig_bytes,
  });

  // Save PUBLIC deployment manifest (safe to commit to GitHub!)
  const publicManifest = {
    network: "Stellar Testnet (Protocol 30 - Bell)",
    rpcUrl: "https://soroban-testnet.stellar.org",
    explorerBase: EXPLORER_BASE,
    deployedAt: new Date().toISOString(),
    contracts: {
      sovereignVault: vaultId,
      nativeXlmSac: xlmSacId,
    },
    programs: {
      1001: {
        id: 1001,
        name: "Relief Cohort Alpha (Humanitarian Aid)",
        mode: "HumanitarianAid",
        denominationStroops: aidDenom.toString(),
        muxedWAddress: mux1001.wAddress,
        merkleRoot: aidTree.merkle_root,
        cohortLabels: aidCohort.map((c) => c.label),
      },
      2001: {
        id: 2001,
        name: "Distributed Engineering Payroll & Stipends",
        mode: "GlobalPayroll",
        denominationStroops: payrollDenom.toString(),
        muxedWAddress: mux2001.wAddress,
        merkleRoot: payrollTree.merkle_root,
        cohortLabels: payrollCohort.map((c) => c.label),
      },
    },
    merchants: merchants.map(({ secret, ...pub }) => pub),
    pqcGuardiansPublic: guardians.map((g) => ({
      index: g.index,
      role: g.role,
      pkBytes: g.pk_bytes,
      pkPrefix: g.public_key_hex.slice(0, 32) + "...",
    })),
    demoBeneficiary0: beneficiary0Kp.publicKey(),
    verifiedTransactions: txLog,
  };

  fs.writeFileSync(
    path.join(ROOT_DIR, "deployment.testnet.json"),
    JSON.stringify(serializeBigInts(publicManifest), null, 2),
  );

  // Save PRIVATE local relayer runtime secrets (inside gitignored .env.relayer.json!)
  const privateRuntime = {
    adminSecret: adminKp.secret(),
    donorSecret: donorKp.secret(),
    secondDonorSecret: secondDonorKp.secret(),
    beneficiary0Secret: beneficiary0Kp.secret(),

    merchants,
    guardians,
    cohorts: {
      1001: aidCohort,
      2001: payrollCohort,
    },
    pkPath,
    vkPath,
  };
  fs.writeFileSync(
    path.join(ROOT_DIR, ".env.relayer.json"),
    JSON.stringify(privateRuntime, null, 2),
  );

  console.log(
    "\n✅ LIVE TESTNET DEPLOYMENT & FULL PROTOCOL 30 E2E VERIFICATION COMPLETE!",
  );
  console.log(`   Vault Contract:   ${EXPLORER_BASE}/contract/${vaultId}`);
  console.log(
    `   Manifest saved:   deployment.testnet.json (${txLog.length} verified live txs)`,
  );
}

main()
  .then(() => import("./prepare-judge.mjs"))
  .catch(() => {
    console.error(
      "Testnet setup failed. Inspect the last confirmed step locally.",
    );
    process.exitCode = 1;
  });
