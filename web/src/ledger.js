import {
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { get, set } from "idb-keyval";
import config from "./judge.json";
import manifest from "../../deployment.testnet.json";
import { enroll, signWith, token, hex } from "./identity";
export const vault = config.vault;
export const merchants = manifest.merchants;
export const evidence = manifest.verifiedTransactions;
export const explorer = "https://stellar.expert/explorer/testnet";
const net = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org", {
  timeout: 20000,
});
const usdc = new Asset("USDC", config.usdcIssuer);
const sac = usdc.contractId(net);
const xlm = Asset.native().contractId(net);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sc = (n, type) => nativeToScVal(n, { type });
const u64 = (n) => sc(BigInt(n), "u64");
const i128 = (n) => sc(BigInt(n), "i128");
const u32 = (n) => sc(n, "u32");
const address = (a) => new Address(a).toScVal();
const bytes = (b) => xdr.ScVal.scvBytes(b);
const raw = (h) => Buffer.from(h, "hex");
const bhex = (h) => bytes(raw(h));
const call = (method, ...args) => new Contract(vault).call(method, ...args);
const storage = "demo-" + vault;
export const restore = () => get(storage);
const messages = {
  5: "Program not found",
  6: "Invalid amount",
  9: "Program paused",
  10: "Claim period ended",
  12: "Pool exhausted",
  13: "Already claimed this round",
  14: "Eligibility proof rejected",
  15: "Unknown merchant",
  16: "Merchant category is outside this program",
  17: "Insufficient voucher balance",
};
export class Refusal extends Error {
  constructor(reason) {
    const code = Number(reason.match(/Error\(Contract, #(\d+)\)/)?.[1]);
    super(messages[code] || String(reason).slice(0, 220));
    this.code = code;
  }
}
async function retryTransport(operation) {
  for (let n = 0; ; n++) {
    try {
      return await operation();
    } catch (e) {
      if (n >= 2 || e instanceof Refusal) throw e;
      await wait(900 * (n + 1));
    }
  }
}
async function fundSponsor(source) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch("https://friendbot.stellar.org?addr=" + source, {
        signal: AbortSignal.timeout(25000),
      });
      if (res.ok) {
        await retryTransport(() => server.getAccount(source));
        return;
      }
    } catch {
      /* A missing response may still have funded the sponsor. */
    }
    await wait(2000 * (attempt + 1));
    try {
      await server.getAccount(source);
      return;
    } catch {
      /* Retry with the same account only. */
    }
  }
  throw Error(
    "Testnet faucet busy. Resume setup in a moment or view the saved evidence.",
  );
}
async function build(source, ops) {
  const tx = new TransactionBuilder(
    await retryTransport(() => server.getAccount(source)),
    { fee: "100000", networkPassphrase: net },
  );
  ops.forEach((op) => tx.addOperation(op));
  return tx.setTimeout(150).build();
}
async function simulate(tx, mode) {
  const sim = await retryTransport(() =>
    server.simulateTransaction(tx, undefined, mode, true),
  );
  if (rpc.Api.isSimulationError(sim)) throw new Refusal(sim.error);
  if (!sim.result) throw Error("No simulation result. Try again shortly.");
  return sim;
}
async function read(op) {
  const sim = await simulate(await build(merchants[0].address, [op]));
  return { result: scValToNative(sim.result.retval), ledger: sim.latestLedger };
}
export async function receipt(id) {
  const { result: p, ledger } = await read(call("get_program", u64(id)));
  const asset = p.token === xlm ? "XLM" : p.token === sac ? "USDC" : null;
  if (!asset) throw Error("Unknown program asset");
  const funded = p.total_funded,
    paid = p.total_redeemed,
    returned = p.total_clawed_back;
  const unspent = p.total_claimed - paid,
    available = funded - p.total_claimed - returned;
  if ([available, unspent, paid, returned].some((n) => n < 0n))
    throw Error("Inconsistent program balances");
  const fmt = (n) =>
    String(n / 10000000n) + "." + String(n % 10000000n).padStart(7, "0");
  return {
    network: "Stellar Testnet",
    vault,
    program: String(id),
    ledger,
    asset,
    token: p.token,
    name: p.name,
    allowed: Number(p.allowed_categories),
    paused: p.paused,
    expires: Number(p.expires_at),
    funded: fmt(funded),
    unclaimed: fmt(available),
    outstanding: fmt(unspent),
    settled: fmt(paid),
    returned: fmt(returned),
    claims: String(p.claims_count),
    payments: String(p.redemptions_count),
    epoch: String(p.epoch),
    threshold: p.pqc_threshold,
    guardians: p.pqc_signers.length,
  };
}
export async function balance(s) {
  const { result } = await read(
    call("get_voucher_balance", u64(s.program), address(s.owner)),
  );
  return Number(result) / 1e7;
}
const save = async (s) => {
  await set(storage, s);
  return s;
};
async function confirm(hash) {
  for (let i = 0; i < 45; i++) {
    const res = await retryTransport(() => server.getTransaction(hash));
    if (res.status === "SUCCESS")
      return {
        hash,
        ledger: res.ledger,
        value: res.returnValue ? scValToNative(res.returnValue) : null,
      };
    if (res.status === "FAILED")
      throw Object.assign(Error("Transaction failed on Stellar. " + hash), {
        failed: true,
      });
    await wait(1400);
  }
  throw Error("Confirmation pending. Resume to check this transaction.");
}
async function finish(s) {
  const { hash, label, started } = s.pending;
  const result = await confirm(hash).catch(async (e) => {
    if (e.failed) {
      delete s.pending;
      await save(s);
    }
    throw e;
  });
  if (label === "Account") s.owner = result.value;
  s.log.push({ label, hash, ledger: result.ledger, ms: Date.now() - started });
  delete s.pending;
  await save(s);
}
async function send(s, label, ops, { classic = false, approve = false } = {}) {
  if (s.pending) {
    await finish(s);
    return;
  }
  const sponsor = Keypair.fromSecret(s.sponsor);
  let tx = await build(sponsor.publicKey(), ops);
  if (!classic) {
    let sim = await simulate(tx);
    if (approve) {
      const entries = sim.result.auth;
      if (
        entries.length !== 1 ||
        entries[0].rootInvocation.subInvocations.length !== 0
      )
        throw Error("Unexpected purchase authorization");
      const invocation = entries[0].rootInvocation.function;
      if (
        !invocation.contractFn ||
        hex(invocation.contractFn.toXdr()) !==
          hex(tx.operations[0].func.invokeContract.toXdr())
      )
        throw Error("Purchase details do not match");
      const signed = await authorizeEntry(
        entries[0],
        signWith(s.identity, s.owner),
        sim.latestLedger + 40,
        net,
        s.owner,
      );
      const op = Operation.invokeHostFunction({
        func: tx.operations[0].func,
        auth: [signed],
      });
      tx = await build(sponsor.publicKey(), [op]);
      sim = await simulate(tx, "enforce");
    }
    tx = rpc.assembleTransaction(tx, sim).build();
  }
  tx.sign(sponsor);
  const started = Date.now();
  // Identical signed envelope and sequence on retries, never a second purchase.
  const r = await retryTransport(() => server.sendTransaction(tx));
  if (!["PENDING", "DUPLICATE"].includes(r.status))
    throw Error(
      "Stellar returned " + r.status + ". Check your connection and retry.",
    );
  s.pending = { label, hash: r.hash, started };
  await save(s);
  await finish(s);
}
function prove(s) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./proof.worker.js", import.meta.url), {
      type: "module",
    });
    worker.onerror = (e) => {
      worker.terminate();
      reject(Error(e.message || "Prover failed to start"));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data);
    };
    worker.postMessage({
      digest: config.parameters,
      request: {
        secret: s.secret,
        salt: s.salt,
        program: s.program,
        denomination: s.denomination,
        recipient: s.owner,
      },
    });
  });
}
export async function begin(asset, passkey, stipend = false) {
  const identity = await enroll(passkey);
  const sponsor = Keypair.random();
  return save({
    program: parseInt(token().slice(0, 12), 16),
    asset,
    stipend,
    identity,
    sponsor: sponsor.secret(),
    source: sponsor.publicKey(),
    secret: token(),
    salt: token(),
    denomination: asset === "USDC" ? 5000000 : 500000000,
    log: [],
  });
}
const done = (s, label) => s.log.some((t) => t.label === label);
export async function prepare(s, update) {
  if (s.pending) await finish(s);
  if (!s.ready) {
    update("Funding a separate fee sponsor");
    await fundSponsor(s.source);
    s.ready = true;
    await save(s);
  }
  if (!s.owner) {
    update("Deploying the recipient account");
    const i = s.identity;
    await send(s, "Account", [
      Operation.createCustomContract({
        address: new Address(s.source),
        wasmHash: raw(config.accountWasm),
        constructorArgs: [
          bytes(i.publicKey),
          address(vault),
          bytes(new TextEncoder().encode(i.origin)),
          bytes(i.rpHash),
        ],
      }),
    ]);
  }
  if (!s.proof) {
    update("Proving eligibility in this browser");
    Object.assign(s, await prove(s));
    delete s.secret;
    delete s.salt;
    await save(s);
  }
  if (s.asset === "USDC" && !done(s, "Exchange")) {
    update("Exchanging test XLM for 5 test USDC");
    await send(
      s,
      "Exchange",
      [
        Operation.changeTrust({ asset: usdc }),
        Operation.pathPaymentStrictReceive({
          sendAsset: Asset.native(),
          sendMax: "50",
          destination: s.source,
          destAsset: usdc,
          destAmount: "5",
          path: [],
        }),
      ],
      { classic: true },
    );
  }
  if (!done(s, "Program")) {
    update("Registering the eligibility root");
    await send(s, "Program", [
      call(
        "create_program",
        address(s.source),
        u64(s.program),
        sc(s.stipend ? "Employee benefit" : "Grocery relief", "string"),
        u32(s.stipend ? 1 : 0),
        address(s.asset === "USDC" ? sac : xlm),
        i128(s.denomination),
        u32(s.stipend ? 48 : 3),
        bhex(s.proof.merkle_root),
        u64(1),
        u64(Math.floor(Date.now() / 1000) + 86400 * 30),
        xdr.ScVal.scvVec(config.guardians.map(bhex)),
        u32(2),
      ),
    ]);
  }
  if (!done(s, "Funding")) {
    update("Funding the dedicated program");
    const id = Buffer.alloc(8);
    id.writeBigUInt64BE(BigInt(s.program));
    s.mux = StrKey.encodeMuxedContract(
      Buffer.concat([Buffer.from(StrKey.decodeContract(vault)), id]),
    );
    await send(s, "Funding", [
      call(
        "fund_program_muxed",
        address(s.source),
        address(s.mux),
        i128(s.denomination * 10),
      ),
    ]);
  }
  return s;
}
export async function claim(s) {
  const p = s.proof;
  const proof = xdr.ScVal.scvMap(
    ["a_g1", "b_g2", "c_g1"].map(
      (k) =>
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k[0]), val: bhex(p[k]) }),
    ),
  );
  await send(s, "Claim", [
    call(
      "claim_voucher_zk",
      u64(s.program),
      address(s.owner),
      bhex(p.nullifier_hash),
      proof,
    ),
  ]);
}
export async function pay(s, merchant, amount) {
  if (!/^\d{1,5}(\.\d{1,7})?$/.test(amount) || Number(amount) <= 0)
    throw Error("Enter a positive amount with up to 7 decimal places.");
  const [whole, fraction = ""] = amount.split(".");
  const stroops = BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
  await send(
    s,
    "Payment",
    [
      call(
        "redeem_voucher",
        u64(s.program),
        address(s.owner),
        address(merchant),
        i128(stroops),
      ),
    ],
    { approve: true },
  );
}
