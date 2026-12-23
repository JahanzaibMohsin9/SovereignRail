import {
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { del, get, set } from "idb-keyval";
import config from "./judge.json";
import manifest from "../../deployment.testnet.json";
import { enroll, signWith, token, hex } from "./identity";
import { ask } from "./prover";
import { MAX_HOUSEHOLDS, credential, newSeed } from "./roster";
import { cardKeys } from "./card";
import { openBackup, sealBackup } from "./backup-file";
import agencyRun from "./agency-run.json";
import guardianRun from "./guardian-run.json";
import cofundRun from "./cofund-run.json";
import videoRun from "./video-run.json";
import { feeBump, needsFeeBump } from "./fees";
import { signWithWallet } from "./varial";
import { phrase } from "./i18n";
export const vault = config.vault;
export const merchants = manifest.merchants;
export const explorer = "https://stellar.expert/explorer/testnet";
export const net = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org", {
  timeout: 20000,
});
const usdc = new Asset("USDC", config.usdcIssuer);
const sac = usdc.contractId(net);
const xlm = Asset.native().contractId(net);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sc = (n, type) => nativeToScVal(n, { type });
export const u64 = (n) => sc(BigInt(n), "u64");
export const i128 = (n) => sc(BigInt(n), "i128");
export const u32 = (n) => sc(n, "u32");
export const address = (a) => new Address(a).toScVal();
export const bytes = (b) => xdr.ScVal.scvBytes(b);
export const raw = (h) => Buffer.from(h, "hex");
export const bhex = (h) => bytes(raw(h));
export const call = (method, ...args) =>
  new Contract(vault).call(method, ...args);
const storage = "demo-" + vault;
const agencyStorage = "agency-" + vault;
const voucherStorage = (program, index) =>
  ["voucher", vault, program, index].join("-");
export const restore = () => get(storage);
export const restoreAgency = () => get(agencyStorage);
export const forgetAgency = () => del(agencyStorage);
export const restoreVoucher = (program, index) =>
  get(voucherStorage(program, index));
export const messages = {
  5: phrase(
    "This program has not started yet. Try again when the agency says it is open.",
  ),
  6: phrase("Invalid amount"),
  9: phrase("Program paused"),
  10: phrase("Claims have closed"),
  11: phrase("Claims are still open"),
  12: phrase("Pool exhausted"),
  13: phrase("Already claimed this round"),
  14: phrase("Eligibility proof rejected"),
  15: phrase("Unknown merchant"),
  16: phrase("Merchant category is outside this program"),
  17: phrase("Insufficient voucher balance"),
  23: phrase("Nothing is left to return"),
  25: phrase("This card was cancelled"),
  27: phrase("This shop cannot be added"),
  28: phrase("This bill was already paid"),
  29: phrase("That till code is in use"),
};
export class Refusal extends Error {
  constructor(reason, meanings = messages) {
    const code = Number(reason.match(/Error\(Contract, #(\d+)\)/)?.[1]);
    super(meanings[code] || String(reason).slice(0, 220));
    this.code = code;
  }
}
/** Thrown at once without a connection, so a page can use what it has saved. */
export class Offline extends Error {
  constructor() {
    super(phrase("There is no connection. Try again once you are online."));
  }
}
async function retryTransport(operation) {
  for (let n = 0; ; n++) {
    if (!navigator.onLine) throw new Offline();
    try {
      return await operation();
    } catch (e) {
      if (e instanceof Refusal) throw e;
      if (n >= 2) {
        // Wi-Fi without internet still counts as online for the browser, and the
        // SDK then reports a missing account. So ask whether anything answers.
        const reached = await server.getHealth().then(
          () => true,
          () => false,
        );
        throw reached ? e : new Offline();
      }
      await wait(900 * (n + 1));
    }
  }
}
/** Whether an account shows up on the ledger within so many looks. */
async function funded(source, looks) {
  for (let n = 0; n < looks; n++) {
    if (n) await wait(1500);
    try {
      await server.getAccount(source);
      return true;
    } catch {
      /* Not on the ledger yet, or no answer. */
    }
  }
  return false;
}
/**
 * The faucet refuses an account that it already funded. So this looks first,
 * and after a slow answer it waits a few ledgers before it asks again.
 */
async function askFaucet(source) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await funded(source, attempt ? 6 : 1)) return;
    await fetch("https://friendbot.stellar.org?addr=" + source, {
      signal: AbortSignal.timeout(25000),
    }).catch(() => {});
  }
  if (await funded(source, 6)) return;
  throw Error(
    phrase(
      "Testnet faucet busy. Resume setup in a moment or view the saved evidence.",
    ),
  );
}
const asking = new Map();
/** Two parts of a page may need the same new account at once. */
function fundSponsor(source) {
  if (!asking.has(source))
    asking.set(
      source,
      askFaucet(source).finally(() => asking.delete(source)),
    );
  return asking.get(source);
}
async function build(source, ops) {
  const tx = new TransactionBuilder(
    await retryTransport(() => server.getAccount(source)),
    { fee: "100000", networkPassphrase: net },
  );
  ops.forEach((op) => tx.addOperation(op));
  return tx.setTimeout(150).build();
}
async function simulate(tx, mode, meanings) {
  const sim = await retryTransport(() =>
    server.simulateTransaction(tx, undefined, mode, true),
  );
  if (rpc.Api.isSimulationError(sim))
    throw new Refusal(accountError(sim) || sim.error, meanings);
  if (!sim.result)
    throw Error(phrase("No simulation result. Try again shortly."));
  return sim;
}
/**
 * When an account contract refuses a signature, the host reports only that
 * authorization failed. The account's own reason is in the diagnostic events.
 */
function accountError(sim) {
  if (!/^HostError: Error\(Auth/.test(sim.error)) return "";
  const events = JSON.stringify(sim.events, (_, v) =>
    typeof v === "bigint" ? String(v) : v,
  );
  const code = events?.match(/"error":\{"contract":(\d+)\}/)?.[1];
  return code && `Error(Contract, #${code})`;
}
let last;
/** The newest ledger this page has read, and when. Offline pages count on. */
export const clock = () => last;
export async function read(op) {
  const sim = await simulate(await build(merchants[0].address, [op]));
  last = { ledger: sim.latestLedger, time: Date.now() };
  return { result: scValToNative(sim.result.retval), ledger: sim.latestLedger };
}
export const units = (n) =>
  String(n / 10000000n) + "." + String(n % 10000000n).padStart(7, "0");
export function stroops(amount) {
  if (!/^\d{1,5}(\.\d{1,7})?$/.test(amount) || Number(amount) <= 0)
    throw Error(phrase("Enter a positive amount with up to 7 decimal places."));
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
}
export async function getProgram(id) {
  const { result, ledger } = await read(call("get_program", u64(id)));
  const asset =
    result.token === xlm ? "XLM" : result.token === sac ? "USDC" : null;
  if (!asset) throw Error("Unknown program asset");
  return { p: result, ledger, asset };
}
/** Every shop a program can pay, as the vault lists them right now. */
export async function getShops(program) {
  const { result } = await read(call("get_shops", u64(program)));
  return result.map((s) => ({
    ...s,
    settled: Number(s.settled) / 1e7,
    payments: Number(s.payments),
  }));
}
/** What an account holds of an asset, or null if it cannot hold it. */
export async function holding(id, asset) {
  try {
    const token = new Contract(asset === "USDC" ? sac : xlm);
    return (await read(token.call("balance", address(id)))).result;
  } catch (e) {
    if (e instanceof Refusal) return null;
    throw e;
  }
}
/** Can this account be paid in the program's asset? */
export const canReceive = async (id, asset) =>
  (await holding(id, asset)) !== null;
export async function receipt(id) {
  const { p, ledger, asset } = await getProgram(id);
  const funded = p.total_funded,
    paid = p.total_redeemed,
    returned = p.total_refunded;
  const unspent = p.total_claimed - paid,
    available = funded - p.total_claimed - returned;
  if ([available, unspent, paid, returned].some((n) => n < 0n))
    throw Error("Inconsistent program balances");
  return {
    network: "Stellar Testnet",
    vault,
    program: String(id),
    ledger,
    asset,
    token: p.token,
    name: p.name,
    allowed: Number(p.allowed_categories),
    voucher: units(p.denomination),
    donors: p.donors_count,
    // The pool can never pay out more vouchers than this.
    capacity: String((funded - returned) / p.denomination),
    vouchers: String(funded / p.denomination),
    created: Number(p.created_at),
    paused: p.paused,
    expires: Number(p.expires_at),
    funded: units(funded),
    unclaimed: units(available),
    outstanding: units(unspent),
    settled: units(paid),
    returned: units(returned),
    claims: String(p.claims_count),
    payments: String(p.redemptions_count),
    epoch: String(p.epoch),
    cancelled: String(p.cancelled_count),
    decisions: Number(p.gov_nonce),
    threshold: p.pqc_threshold,
    guardians: p.guardians_count,
  };
}
/**
 * Claims and payments for one program, as any member of the public sees them.
 * Stellar RPC keeps about a week of events, so this browser remembers the ones
 * it has read. The recorded runs, which the README links to, ship with a copy.
 */
export async function activity(id, created) {
  const [h, shops] = await Promise.all([
    retryTransport(() => server.getHealth()),
    // Null means that the list could not be read, not that it is empty.
    getShops(id).catch(() => null),
  ]);
  const latestTime = Number(h.latestLedgerCloseTime),
    oldestTime = Number(h.oldestLedgerCloseTime);
  const pace =
    (latestTime - oldestTime) / (h.latestLedger - h.oldestLedger) || 5;
  const guess = h.latestLedger - Math.ceil((latestTime - created) / pace) - 120;
  const filters = [
    {
      type: "contract",
      contractIds: [vault],
      topics: [["*", u64(id).toXDR("base64"), "**"]],
    },
  ];
  const events = [],
    approved = new Map();
  let page = { startLedger: Math.max(h.oldestLedger + 5, guess) };
  for (let i = 0; i < 16; i++) {
    const res = await retryTransport(() =>
      server.getEvents({ ...page, filters, limit: 100 }),
    );
    for (const e of res.events) {
      const kind = scValToNative(e.topic[0]),
        value = scValToNative(e.value);
      const base = { id: e.id, hash: e.txHash, ledger: e.ledger };
      if (kind === "zk_voucher_claimed_event")
        events.push({
          ...base,
          kind: "claim",
          marker: hex(value.nullifier),
          owner: value.recipient,
          amount: units(value.denomination),
          time: Number(value.timestamp),
        });
      if (kind === "voucher_redeemed_event") {
        const shop = scValToNative(e.topic[2]);
        const paid = [...(shops || []), ...merchants].find(
          (m) => m.address === shop,
        );
        events.push({
          ...base,
          kind: "payment",
          shop,
          merchant: paid?.name || shop,
          category: paid?.category,
          reference: Number(value.reference),
          amount: units(value.amount),
          time: Number(value.timestamp),
        });
      }
      if (kind === "merchant_registered_event")
        approved.set(e.txHash, value.name);
      if (kind === "donor_refunded_event")
        events.push({
          ...base,
          kind: "refund",
          donor: value.donor,
          amount: units(value.amount),
          time: Number(value.timestamp),
        });
      if (kind === "pqc_governance_event")
        events.push({
          ...base,
          kind: "guardian",
          action: value.action,
          approvals: value.approvals_verified,
          time: Number(value.timestamp),
        });
    }
    if (!res.cursor || res.cursor === page.cursor) break;
    if (Number(BigInt(res.cursor.split("-")[0]) >> 32n) >= res.latestLedger - 1)
      break;
    page = { cursor: res.cursor };
  }
  for (const e of events)
    if (approved.has(e.hash)) e.detail = approved.get(e.hash);
  const memory = "events-" + vault + "-" + id;
  const known = new Map();
  const saved =
    [agencyRun, guardianRun, cofundRun, videoRun].find(
      (run) => run.receipt.program === String(id),
    )?.events || [];
  for (const e of [...saved, ...((await get(memory)) || []), ...events])
    known.set(e.id, e);
  const all = [...known.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
  if (all.length) await set(memory, all);
  return {
    events: all,
    shops,
    partial: guess < h.oldestLedger,
    remembered: all.length > events.length,
  };
}
/**
 * What the public ledger holds for these voucher accounts: the key that signs
 * for each one, and its balance. A shop's till saves this to work offline.
 */
export async function readAccounts(program, owners, known = {}) {
  const at = (contract, key) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contract).toScAddress(),
        key,
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
  const wanted = owners.flatMap((owner) => [
    at(
      vault,
      xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol("Voucher"),
        u64(program),
        address(owner),
      ]),
    ),
    // An account's key never changes, so it is read once.
    ...(known[owner]
      ? []
      : [at(owner, xdr.ScVal.scvLedgerKeyContractInstance())]),
  ]);
  const found = [];
  for (let i = 0; i < wanted.length; i += 200) {
    const { entries } = await retryTransport(() =>
      server.getLedgerEntries(...wanted.slice(i, i + 200)),
    );
    found.push(...entries.map((e) => e.val.contractData));
  }
  const accounts = {};
  for (const { contract, val } of found) {
    if (val.type !== "scvContractInstance") continue;
    const { executable, storage } = val.instance;
    const code = executable.wasmHash && hex(executable.wasmHash.toXdr());
    const held = Object.fromEntries(
      (storage || []).map((e) => [scValToNative(e.key)[0], e.val]),
    );
    // Any other contract could follow rules this app does not know.
    if (code !== config.accountWasm || scValToNative(held.Vault) !== vault)
      continue;
    accounts[Address.fromScAddress(contract).toString()] = {
      publicKey: scValToNative(held.PasskeyPubkey),
      origin: new TextDecoder().decode(scValToNative(held.Origin)),
      rpHash: scValToNative(held.RpHash),
    };
  }
  for (const [owner, account] of Object.entries(known))
    accounts[owner] ||= account;
  for (const { key, val } of found) {
    if (val.type === "scvContractInstance") continue;
    const account = accounts[scValToNative(key)[2]];
    if (account) account.balance = String(scValToNative(val));
  }
  return accounts;
}
export async function balance(s) {
  const { result } = await read(
    call("get_voucher_balance", u64(s.program), address(s.owner)),
  );
  return Number(result) / 1e7;
}
/** A copy that later steps cannot change, so the screen shows confirmed facts. */
export const snapshot = (s) => s && { ...s, log: [...s.log] };
export const save = async (s) => {
  await set(s.store || storage, s);
  return s;
};
async function confirm(hash, started) {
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
    // Transactions are valid for 150 seconds, so this one can no longer land.
    if (res.status === "NOT_FOUND" && Date.now() - started > 210000)
      throw Object.assign(Error("The transaction expired. Please try again."), {
        failed: true,
      });
    await wait(1400);
  }
  throw Error(
    phrase("Confirmation pending. Resume to check this transaction."),
  );
}
// Other tabs and the split view refresh as soon as a transaction lands.
const channel = new BroadcastChannel("sovereignrail-" + vault);
export function onActivity(program, listener) {
  const hear = ({ data }) => String(data) === String(program) && listener();
  channel.addEventListener("message", hear);
  return () => channel.removeEventListener("message", hear);
}
export async function finish(s) {
  const { hash, label, started } = s.pending;
  const result = await confirm(hash, started).catch(async (e) => {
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
  channel.postMessage(s.program);
}
/**
 * Sign and send as the session's fee sponsor, or with the visitor's own wallet
 * when the session names one. `approve` is the signer for the
 * one contract call that needs the voucher owner's own authorization. `signed`
 * is that authorization when the owner gave it earlier, without a connection.
 */
export async function send(
  s,
  label,
  ops,
  { classic, approve, signed, onSigned, meanings, what } = {},
) {
  if (s.pending) {
    await finish(s);
    return;
  }
  let tx = await build(s.source, ops);
  const signer = !s.wallet && Keypair.fromSecret(s.sponsor);
  let sealed;
  if (!classic) {
    if (approve) {
      const sim = await simulate(tx, undefined, meanings);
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
      signed = await authorizeEntry(
        entries[0],
        approve,
        sim.latestLedger + 40,
        net,
        s.owner,
      );
      onSigned?.(signed);
    }
    if (signed) {
      const op = Operation.invokeHostFunction({
        func: tx.operations[0].func,
        auth: [signed],
      });
      tx = await build(s.source, [op]);
    }
    const sim = await simulate(tx, signed ? "enforce" : undefined, meanings);
    if (!needsFeeBump(tx, sim)) tx = rpc.assembleTransaction(tx, sim).build();
    else if (s.wallet)
      throw Error(
        phrase(
          "Stellar Testnet fees are too high for a wallet right now. Nothing was sent. Use the test account instead.",
        ),
      );
    else {
      const sdk = { Transaction, TransactionBuilder, rpc };
      tx = feeBump(sdk, tx, sim, [signer]);
      sealed = true;
    }
  }
  if (s.wallet) tx = await signWithWallet(tx, s.source, net);
  else if (!sealed) tx.sign(signer);
  // Saved before sending, so a closed tab can still find this transaction.
  s.pending = { label, what, hash: hex(tx.hash()), started: Date.now() };
  await save(s);
  // Identical signed envelope and sequence on retries, never a second purchase.
  const r = await retryTransport(() => server.sendTransaction(tx));
  if (!["PENDING", "DUPLICATE"].includes(r.status)) {
    delete s.pending;
    await save(s);
    throw Error(
      "Stellar returned " + r.status + ". Check your connection and retry.",
    );
  }
  await finish(s);
}
export function sponsorAccount() {
  const sponsor = Keypair.random();
  return { sponsor: sponsor.secret(), source: sponsor.publicKey() };
}
const programId = () => parseInt(token().slice(0, 12), 16);
export async function begin(asset, passkey, stipend = false) {
  const identity = await enroll(passkey);
  return save({
    ...sponsorAccount(),
    program: programId(),
    asset,
    stipend,
    identity,
    secret: token(),
    salt: token(),
    index: 0,
    siblings: [],
    epoch: 1,
    denomination: asset === "USDC" ? 5000000 : 500000000,
    log: [],
  });
}
export const done = (s, label) => s.log.some((t) => t.label === label);

// Setup steps. Each one is skipped when the saved session already has it.
export async function readySponsor(s, update) {
  if (s.ready) return;
  update(phrase("Funding a separate fee sponsor"));
  await fundSponsor(s.source);
  s.ready = true;
  await save(s);
}
async function deployAccount(s, update) {
  if (s.owner) return;
  update(phrase("Deploying the recipient account"));
  const i = s.identity;
  await send(s, phrase("Account"), [
    Operation.createCustomContract({
      address: new Address(s.source),
      wasmHash: raw(config.accountWasm),
      ...(s.accountSalt && { salt: raw(s.accountSalt) }),
      constructorArgs: [
        bytes(i.publicKey),
        address(vault),
        bytes(new TextEncoder().encode(i.origin)),
        bytes(i.rpHash),
      ],
    }),
  ]);
}
async function proveEligibility(s, update) {
  if (s.proof) return;
  update(phrase("Proving eligibility in this browser"));
  const { result, ms } = await ask({
    op: "prove",
    secret: s.secret,
    salt: s.salt,
    index: s.index,
    siblings: s.siblings,
    program: s.program,
    epoch: s.epoch,
    denomination: s.denomination,
    recipient: s.owner,
  });
  s.proof = result;
  s.provingMs = ms;
  delete s.secret;
  delete s.salt;
  await save(s);
}
/** A new account for a shop. Only this browser holds its key. */
/** An account whose keys stay in the visitor's wallet. */
export const walletAccount = (source) => ({ source, wallet: true });
export async function newShopAccount(asset, update, wallet) {
  const s = wallet ? walletAccount(wallet) : sponsorAccount();
  s.store = "shop-" + vault + "-" + s.source;
  s.log = [];
  await readySponsor(s, update);
  if (asset === "USDC" && !(wallet && (await canReceive(wallet, asset)))) {
    update(phrase("Letting the shop receive test USDC"));
    await send(s, "Trust", [Operation.changeTrust({ asset: usdc })], {
      classic: true,
    });
  }
  return s;
}
export async function buyUsdc(s, amount, update) {
  if (s.asset !== "USDC") return;
  update("Exchanging test XLM for test USDC");
  await send(
    s,
    "Exchange",
    [
      Operation.changeTrust({ asset: usdc }),
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        // A fresh sponsor holds 10,000 test XLM. Some of it must stay for fees.
        sendMax: String(Math.min(9000, Math.ceil(Number(amount) * 10))),
        destination: s.source,
        destAsset: usdc,
        destAmount: amount,
        path: [],
      }),
    ],
    { classic: true },
  );
}
async function openProgram(
  s,
  { name, mode, allowed, root, days, guardians },
  update,
) {
  if (done(s, "Program")) return;
  update("Registering the eligibility root");
  await send(s, "Program", [
    call(
      "create_program",
      address(s.source),
      u64(s.program),
      sc(name, "string"),
      u32(mode),
      address(s.asset === "USDC" ? sac : xlm),
      i128(s.denomination),
      u32(allowed),
      bhex(root),
      u64(1),
      // Zero days is the two-minute test of returning unclaimed money.
      u64(Math.floor(Date.now() / 1000) + (86400 * days || 120)),
      xdr.ScVal.scvVec((guardians || config.guardians).map(bhex)),
      u32(2),
    ),
  ]);
}
/** The CAP-84 address of one program's pool inside the vault. */
export function poolAddress(program) {
  const id = Buffer.alloc(8);
  id.writeBigUInt64BE(BigInt(program));
  return StrKey.encodeMuxedContract(
    Buffer.concat([Buffer.from(StrKey.decodeContract(vault)), id]),
  );
}
/** The program behind a pool address, or null if it is not one of this vault. */
export function poolProgram(target) {
  if (!StrKey.isValidMuxedContract(target)) return null;
  const data = Buffer.from(StrKey.decodeMuxedContract(target));
  const program = String(data.readBigUInt64BE(32));
  return poolAddress(program) === target ? program : null;
}
export const fundProgram = (s, vouchers, update) =>
  fund(s, BigInt(s.denomination) * BigInt(vouchers), update);
/** `amount` is in stroops. The vault records who gave it. */
export async function fund(s, amount, update) {
  update("Funding the dedicated program");
  await send(
    s,
    "Funding",
    [
      call(
        "fund_program_muxed",
        address(s.source),
        address(poolAddress(s.program)),
        i128(amount),
      ),
    ],
    {
      meanings: {
        // The token contract and the vault both use this number.
        10: s.wallet
          ? "Your wallet does not hold enough, or claims have closed"
          : "The test treasury has run out, or claims have closed. Start a new program",
      },
    },
  );
}

/** Guided demo: one browser plays the agency and its only household. */
export async function prepare(s, update) {
  if (s.pending) await finish(s);
  await readySponsor(s, update);
  await deployAccount(s, update);
  await proveEligibility(s, update);
  if (!done(s, "Exchange")) await buyUsdc(s, "5", update);
  await openProgram(
    s,
    {
      name: s.stipend ? "Employee benefit" : "Grocery relief",
      mode: s.stipend ? 1 : 0,
      allowed: s.stipend ? 48 : 3,
      root: s.proof.merkle_root,
      days: 30,
    },
    update,
  );
  if (!done(s, "Funding")) await fundProgram(s, 10, update);
  return s;
}

/** Agency: one credential per household. Names stay in this browser. */
export function beginAgency({
  store = agencyStorage,
  mode = 0,
  name,
  asset,
  amount,
  allowed,
  days,
  households,
  checks,
  guardians,
}) {
  return save({
    ...sponsorAccount(),
    store,
    mode,
    program: programId(),
    name,
    asset,
    denomination: Number(stroops(amount)),
    allowed,
    days,
    checks,
    // ID and phone numbers were only needed to find repeats. They stop here.
    // A household that enrolled itself sent a commitment, never its secret.
    households: households.map(({ name, ref, commitment }, index) => ({
      name,
      ref,
      index,
      ...(commitment ? { commitment } : { seed: newSeed() }),
    })),
    // Public keys of guardians who sign on their own devices.
    ...(guardians && { invited: guardians }),
    // Sealed cards, committed with the list, that can replace a lost one later
    // without changing the root that every other card depends on.
    spares: Array.from({ length: spareCount(households.length) }, (_, i) => ({
      index: households.length + i,
      seed: newSeed(),
    })),
    cancelled: [],
    cancelCount: 0,
    epoch: 1,
    log: [],
  });
}
const spareCount = (n) =>
  Math.min(Math.max(3, Math.ceil(n / 20)), MAX_HOUSEHOLDS - n);
/** Everything a card needs is made here, on this device, without a connection. */
export async function prepareCards(s, update) {
  if (s.root) return s;
  update("Committing households to one root");
  const cards = [...s.households, ...s.spares];
  const [{ result }, guardians] = await Promise.all([
    ask({
      op: "tree",
      credentials: cards.map(({ seed, commitment }) =>
        commitment ? { commitment } : credential(seed),
      ),
    }),
    newGuardians(s.invited),
  ]);
  cards.forEach((c) => (c.siblings = result.paths[c.index]));
  s.guardians = guardians;
  delete s.invited;
  s.root = result.root;
  return save(s);
}
/** Until this is set, the agency means to publish straight away. */
export const keepForLater = (s) => save({ ...s, prepared: true });
export async function publish(s, update) {
  if (s.pending) await finish(s);
  await prepareCards(s, update);
  await readySponsor(s, update);
  const total = BigInt(s.denomination) * BigInt(s.households.length);
  if (!done(s, "Exchange")) await buyUsdc(s, units(total), update);
  await openProgram(
    s,
    { ...s, guardians: s.guardians.map((g) => g.key) },
    update,
  );
  if (!done(s, "Funding")) await fundProgram(s, s.households.length, update);
  return s;
}
const roles = ["Relief agency", "Independent auditor", "Donor representative"];
/**
 * Three ML-DSA-87 keys. For a demo this browser makes them all. Otherwise it
 * makes the agency's own and takes the public keys the others sent.
 */
const newGuardians = (invited) =>
  Promise.all(
    roles.map(async (role, i) => {
      if (invited && i) {
        const { name, key } = invited[i - 1];
        return { role: name, key };
      }
      const seed = token();
      const { result: key } = await ask({ op: "guardian", seed });
      return { role, seed, key };
    }),
  );
/** Give a sealed spare card to a new household, and fund its voucher. */
export async function enrollHousehold(s, { name, ref }, update) {
  if (s.pending) await finish(s);
  await buyUsdc(s, units(BigInt(s.denomination)), update);
  await fundProgram(s, 1, update);
  s.households.push({ name, ref, ...s.spares.shift() });
  return save(s);
}
/** The faucet always has XLM, so it can stand in when no USDC is on sale. */
export const canSwitchToXlm = (s) =>
  s?.asset === "USDC" &&
  !s.pending &&
  !done(s, "Exchange") &&
  !done(s, "Program");
export function switchToXlm(s) {
  const each = Math.min(50, Math.floor(9000 / s.households.length));
  return save({ ...s, asset: "XLM", denomination: each * 1e7 });
}
export const backupAgency = (s, password) => sealBackup(s, vault, password);
export async function restoreBackup(text, password) {
  const s = await openBackup(text, vault, password);
  const current = await restoreAgency();
  if (current && current.program !== s.program)
    throw Error("This browser already runs another program.");
  return save({ ...s, store: agencyStorage });
}
/** Keep the agency's own notes for the donor report. */
export const saveDetails = (s, details) => save({ ...s, details });
/** The cards' language, and a second one to print beside it. */
export const saveLanguages = (s, lang, also) =>
  save({ ...s, lang, also: also === lang ? "" : also });
/** Clear the private codes, so this browser cannot match claims to names. */
export async function seal(s) {
  for (const h of s.households) {
    delete h.seed;
    delete h.siblings;
    delete h.commitment;
  }
  s.spares = [];
  // A new round must cancel these cards again, so their codes stay. The names go.
  s.cancelled = s.cancelled.map(({ seed }) => ({ seed }));
  s.sealed = true;
  return save(s);
}

/** Household: check a claim link against the vault before asking for anything. */
export async function openClaim({ program, index, seed, siblings }) {
  const { p, asset } = await getProgram(program);
  const session = {
    store: voucherStorage(program, index),
    program,
    index,
    siblings,
    ...credential(seed),
    name: p.name,
    asset,
    denomination: Number(p.denomination),
    allowed: Number(p.allowed_categories),
    expires: Number(p.expires_at),
    epoch: Number(p.epoch),
    log: [],
  };
  const { result } = await ask({
    op: "inspect",
    ...credential(seed),
    index,
    siblings,
    program,
    epoch: session.epoch,
    denomination: session.denomination,
  });
  if (result.root !== hex(p.merkle_root))
    throw Error(
      phrase("This claim link does not belong to the published list."),
    );
  const [{ result: used }, { result: cancelled }] = await Promise.all(
    ["is_nullifier_spent", "is_card_cancelled"].map((method) =>
      read(call(method, u64(program), bhex(result.nullifier))),
    ),
  );
  const available = p.total_funded - p.total_claimed;
  return {
    session: { ...session, marker: result.nullifier },
    problem: used
      ? "used"
      : cancelled
        ? "cancelled"
        : p.paused
          ? "paused"
          : session.expires * 1000 < Date.now()
            ? "closed"
            : available < p.denomination
              ? "empty"
              : null,
  };
}
export async function acceptClaim(session, passkey) {
  const identity = await enroll(passkey);
  return save({ ...session, ...sponsorAccount(), identity });
}
/** Each round is its own claim, made with the same card. */
export const claimLabel = (s) =>
  s.epoch > 1 ? `Round ${s.epoch} claim` : phrase("Claim");
export const claimDue = (s) => !done(s, claimLabel(s));
/** Move a saved voucher to the round its card has just been checked against. */
export function nextRound(s, { epoch, secret, salt, siblings, marker }) {
  const { proof, provingMs, ...kept } = s;
  return save({ ...kept, epoch, secret, salt, siblings, marker });
}
export async function redeemClaim(s, update) {
  if (s.pending) await finish(s);
  if (!claimDue(s)) return s;
  await readySponsor(s, update);
  await deployAccount(s, update);
  await proveEligibility(s, update);
  update(phrase("Verifying the proof on Stellar"));
  await claim(s);
  return s;
}

/** Assisted checkout: find the voucher that belongs to a printed card. */
export async function openCard(link) {
  const [found, { owner, salt, ...keys }] = await Promise.all([
    openClaim(link),
    cardKeys(link.seed),
  ]);
  const store = found.session.store + "-card";
  const saved = await get(store);
  if (saved?.pending) await finish(saved);
  const opened = await accountExists(owner);
  const s = {
    ...found.session,
    ...keys,
    accountSalt: salt,
    store,
    ready: opened,
    ...(opened && { owner }),
    log: saved?.log || [],
  };
  // A payment that has just been settled above may have used the card.
  const claimed = found.problem === "used" || !claimDue(s);
  // Money from an earlier round stays on the card and outlives the claim period.
  const kept = opened && !claimed ? await balance(s) : 0;
  const closed = ["closed", "empty"].includes(found.problem);
  if (!claimed && !(closed && kept))
    return {
      s,
      problem: found.problem,
      left: kept + (found.problem ? 0 : s.denomination / 1e7),
    };
  // Claimed on somebody's own phone, whose key never leaves that phone.
  if (!opened) return { s, problem: "elsewhere", left: 0 };
  s.claimed = true;
  return { s, problem: null, left: await balance(s) };
}
async function accountExists(id) {
  try {
    return !!(await retryTransport(() => server.getContractInstance(id)));
  } catch (e) {
    if (e.code === 404) return false;
    throw e;
  }
}
export async function spendCard(s, merchant, amount, update, reference) {
  // Opening a card finishes older payments, so this one was sent from here.
  if (s.pending?.label === "Payment") return finish(s);
  if (!s.claimed) {
    await redeemClaim(s, update);
    s.claimed = true;
  }
  update(phrase("Paying the shop"));
  await pay(s, merchant, amount, reference);
}
/** A small funded program of its own, so visitors can try a real card. */
const demoStorage = "assist-demo-" + vault;
export async function demoCard(update) {
  let s = await get(demoStorage);
  if (!s || s.used >= s.households.length)
    s = await beginAgency({
      store: demoStorage,
      name: "Assisted checkout demo",
      asset: "XLM",
      amount: "50",
      allowed: 3,
      days: 30,
      households: Array.from({ length: 8 }, (_, i) => ({
        name: "Demo card " + (i + 1),
        ref: "",
      })),
    });
  await publish(s, update);
  const index = s.used || 0;
  await save({ ...s, used: index + 1 });
  return { program: s.program, index, ...s.households[index] };
}
/** The card can rebuild all of this, so a shared phone keeps none of it. */
export const forgetCard = (s) => (s.pending ? undefined : del(s.store));

export async function claim(s) {
  const p = s.proof;
  const proof = xdr.ScVal.scvMap(
    ["a_g1", "b_g2", "c_g1"].map(
      (k) =>
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k[0]), val: bhex(p[k]) }),
    ),
  );
  await send(s, claimLabel(s), [
    call(
      "claim_voucher_zk",
      u64(s.program),
      address(s.owner),
      bhex(p.nullifier_hash),
      proof,
    ),
  ]);
}
/** What a payment is for, to tell it from an earlier one left unfinished. */
export const purchase = (shop, amount, reference) =>
  [shop, stroops(String(amount)), reference].join(":");
/** Record what a closed page left behind. True if it was this same payment. */
export async function finishEarlier(s, what) {
  if (!s.pending) return false;
  const same = s.pending.what === what;
  try {
    await finish(s);
  } catch (e) {
    // An earlier payment that failed does not stop a different one.
    if (same || !e.failed) throw e;
  }
  return same;
}
/** `reference` is a shop's bill number. The vault takes each one only once. */
export async function pay(s, merchant, amount, reference = 0) {
  const what = purchase(merchant, amount, reference);
  if (await finishEarlier(s, what)) return;
  await send(
    s,
    phrase("Payment"),
    [
      call(
        "redeem_voucher",
        u64(s.program),
        address(s.owner),
        address(merchant),
        i128(stroops(String(amount))),
        u64(reference),
      ),
    ],
    { approve: signWith(s.identity, s.owner), what },
  );
}
