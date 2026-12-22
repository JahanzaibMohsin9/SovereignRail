// Guardians on separate devices. One signs a request and passes it on as text.
// The next device rebuilds the message from the vault, checks the signatures it
// was given, adds its own and sends the change once enough have signed.
import { get } from "idb-keyval";
import {
  call,
  finish,
  getProgram,
  getShops,
  read,
  readySponsor,
  receipt,
  save,
  sponsorAccount,
  u64,
  vault,
} from "./ledger";
import { hex, token } from "./identity";
import { ask } from "./prover";
import { openGuardian, sealGuardian } from "./backup-file";
import { keyHash, packRequest, readRequest } from "./packet";
import {
  approve,
  carryOut,
  isCancelled,
  plan,
  prepare,
  settle,
  topUp,
  verify,
} from "./governance";

// --- A guardian's own device ---

const store = "guardian-" + vault;
export const restoreGuardian = () => get(store);
const keep = ({ name, seed, key }) =>
  save({ ...sponsorAccount(), store, name, seed, key, log: [] });
export async function newGuardian(name) {
  const seed = token();
  const { result: key } = await ask({ op: "guardian", seed });
  return keep({ name, seed, key });
}
export const exportGuardian = (g, password) => sealGuardian(g, vault, password);
export async function importGuardian(text, password) {
  const g = await openGuardian(text, vault, password);
  const { result: key } = await ask({ op: "guardian", seed: g.seed });
  if (key !== g.key) throw Error("This key file is damaged.");
  return keep(g);
}

/** Where a program stands, and which of its guardians this key is. */
export async function guarded(g, program) {
  const [data, { result }, own] = await Promise.all([
    receipt(program),
    read(call("get_guardians", u64(program))),
    keyHash(g.key),
  ]);
  const prints = result.map(hex);
  return { data, prints, mine: prints.indexOf(own) };
}

/**
 * Read a request without trusting it. The message is rebuilt here from the live
 * vault, so what is shown is exactly what a signature would allow.
 */
export async function inspect(text, g) {
  const request = readRequest(text);
  if (request.vault !== vault)
    throw Error("This request is for a different vault.");
  const { program, nonce, changes, messages, names } = request;
  const [{ data, prints, mine }, { p }] = await Promise.all([
    guarded(g, program),
    getProgram(program),
  ]);
  const steps = prepare(program, nonce, changes);
  if (steps.some((step, i) => step.message !== messages[i]))
    throw Error("The request says one thing and asks you to sign another.");
  const work = { program, nonce, steps };
  const approvals = {};
  for (const [index, approval] of Object.entries(request.approvals)) {
    if (
      prints[index] !== (await keyHash(approval.key)) ||
      !(await verify(work, approval))
    )
      throw Error("A signature in this request is not valid.");
    approvals[index] = approval;
  }
  const live = Number(p.gov_nonce);
  const made = await progress(work, live);
  const facts = await describe(changes, p, data);
  return {
    ...work,
    approvals,
    data,
    mine,
    facts,
    names: prints.map((_, i) => names[i] || "Guardian " + (i + 1)),
    threshold: p.pqc_threshold,
    done: made,
    state:
      made === steps.length
        ? "done"
        : live === nonce + made
          ? "open"
          : "outdated",
  };
}

/** How many of the steps the vault has already made, in order. */
async function progress({ program, nonce, steps }, live) {
  const passed = Math.min(steps.length, Math.max(0, live - nonce));
  for (let i = 0; i < passed; i++)
    if (!(await happened(program, steps[i].change))) return i;
  return passed;
}
async function happened(program, change) {
  if (change.kind === "cancel") {
    const flags = await Promise.all(
      change.markers.map((m) => isCancelled(program, m)),
    );
    return flags.every(Boolean);
  }
  if (change.kind === "shop") {
    const shop = (await getShops(program)).find(
      (s) => s.address === change.address,
    );
    return shop?.active === change.active && shop.name === change.name;
  }
  const { p } = await getProgram(program);
  return change.kind === "pause"
    ? p.paused === change.paused
    : change.kind === "round"
      ? Number(p.epoch) >= change.epoch && hex(p.merkle_root) === change.root
      : Number(p.expires_at) * 1000 <= Date.now() + 15000;
}
/** What a change would do, in facts this device looked up for itself. */
async function describe(changes, p, data) {
  const shops = changes.some((c) => c.kind === "shop")
    ? await getShops(data.program)
    : [];
  return changes.map((c) =>
    c.kind === "round"
      ? { ...c, sameList: hex(p.merkle_root) === c.root }
      : c.kind === "shop"
        ? { ...c, known: shops.find((s) => s.address === c.address) }
        : c,
  );
}

/** Start a request that needs nothing but public data, such as a pause. */
export async function ownRequest(g, program, kind) {
  const work = await plan({ program }, { kind });
  const text = packRequest({ vault, ...work, approvals: {}, names: [] });
  return signRequest(g, await inspect(text, g));
}
export async function signRequest(g, request) {
  const mine = await approve(g, request);
  return {
    ...request,
    approvals: { ...request.approvals, [request.mine]: mine },
  };
}
export const toText = (request) => packRequest({ vault, ...request });
export const enough = ({ approvals, threshold }) =>
  Object.keys(approvals).length >= threshold;

/** Send an approved request. This guardian's own account pays the fee. */
export async function sendRequest(g, request, update) {
  g.program = request.program;
  if (g.pending) await finish(g);
  await readySponsor(g, update);
  await carryOut(g, request, request.approvals, update, request.done);
  return g;
}
/** Return unclaimed money. Anyone may, because only its donors can receive it. */
export async function returnMoney(g, program, update) {
  g.program = program;
  if (g.pending) await finish(g);
  await readySponsor(g, update);
  const work = await plan({ program }, { kind: "refund" });
  await carryOut(g, work, {}, update);
  return g;
}

// --- The agency's side ---

/** Sign as the agency, and keep the request until the vault shows the change. */
export async function propose(s, work, approvals, update) {
  await topUp(s, work, update);
  const { action, program, nonce, steps } = work;
  s.request = {
    action,
    program,
    nonce,
    steps: steps.map(({ change, message }) => ({ change, message })),
    approvals,
    names: s.guardians.map((g) => g.role),
    threshold: 2,
  };
  return save(s);
}
/** Add the signature another guardian sent back. */
export async function addReply(s, text) {
  const { request } = s;
  const reply = readRequest(text);
  const same =
    reply.vault === vault &&
    reply.program === request.program &&
    reply.nonce === request.nonce &&
    reply.messages.join() === request.steps.map((x) => x.message).join();
  if (!same) throw Error("That signature is for a different request.");
  for (const [index, approval] of Object.entries(reply.approvals)) {
    const guardian = s.guardians[index];
    if (guardian?.key !== approval.key || !(await verify(request, approval)))
      throw Error("That signature is not valid.");
    request.approvals[index] = approval;
  }
  return save(s);
}
/** Send a request that came back with enough signatures. */
export async function sendReply(s, update) {
  const { program, nonce, steps, approvals } = s.request;
  if (s.pending) await finish(s);
  const { p } = await getProgram(program);
  const work = {
    steps: prepare(
      program,
      nonce,
      steps.map((x) => x.change),
    ),
  };
  const done = await progress(s.request, Number(p.gov_nonce));
  await carryOut(s, work, approvals, update, done);
  return checkRequest(s);
}
/** Has another guardian finished it? Then the agency's list follows. */
export async function checkRequest(s) {
  const { program, nonce, steps, action } = s.request;
  const { p } = await getProgram(program);
  const live = Number(p.gov_nonce);
  if (live === nonce) return "waiting";
  const made = await progress(s.request, live);
  if (made === steps.length) {
    // Another check may have finished while this one was reading.
    if (!s.request) return "done";
    delete s.request;
    await settle(s, action);
    return "done";
  }
  return live === nonce + made ? "waiting" : "outdated";
}
export function dropRequest(s) {
  delete s.request;
  return save(s);
}
