// Guardian actions and refunds. The vault accepts each guardian action only with two of three ML-DSA-87
// signatures over a message that names the vault, the program and the exact
// action. The message is built here, so nobody signs bytes a server supplied.
import { Buffer } from "buffer";
import { hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  address,
  bhex,
  buyUsdc,
  call,
  finish,
  fundProgram,
  getProgram,
  net,
  raw,
  read,
  save,
  send,
  u32,
  u64,
  units,
  vault,
} from "./ledger";
import { ask } from "./prover";
import { credential } from "./roster";

export const THRESHOLD = 2;
// The most cards the vault cancels in one call.
const BATCH = 20;
// The most donors the vault lists or repays in one call.
const PAGE = 20;

const big = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};
const vec = (items) => xdr.ScVal.scvVec(items);

const text = (v) => Buffer.from(v, "utf8");
/**
 * What the vault is asked to do, and the same facts as signed bytes. Each change
 * is plain data, so another guardian's device can build the bytes for itself.
 */
const forms = {
  pause: ({ paused }) => ({
    label: paused ? "Pause" : "Resume",
    method: "pqc_set_paused",
    args: [nativeToScVal(paused)],
    signed: ["SET_PAUSED", Buffer.from([paused ? 1 : 0])],
  }),
  cancel: ({ markers }) => ({
    label: "Card cancelled",
    method: "pqc_revoke_nullifiers",
    args: [vec(markers.map(bhex))],
    signed: ["REVOKE_CARDS", ...markers.map(raw)],
  }),
  round: ({ root, epoch }) => ({
    label: "Round " + epoch,
    method: "pqc_update_root",
    args: [bhex(root), u64(epoch)],
    signed: ["UPDATE_ROOT", raw(root), big(epoch)],
  }),
  close: () => ({
    label: "Claims closed",
    method: "pqc_close_program",
    args: [],
    signed: ["CLOSE_PROGRAM"],
  }),
  shop: ({ address: shop, name, category, active }) => {
    const kind = Buffer.alloc(4);
    kind.writeUInt32BE(category);
    return {
      label: active ? "Shop approved" : "Shop stopped",
      method: "pqc_set_merchant",
      args: [
        address(shop),
        nativeToScVal(name, { type: "string" }),
        u32(category),
        nativeToScVal(active),
      ],
      signed: [
        "SET_MERCHANT",
        text(shop),
        kind,
        Buffer.from([active ? 1 : 0]),
        text(name),
      ],
    };
  },
  // Needs no signature, because the vault only pays donors their own share.
  refund: ({ donors }) => ({
    label: "Money returned",
    method: "refund_expired",
    args: [vec(donors.map(address))],
  }),
};
const message = (program, nonce, [tag, ...rest]) =>
  Buffer.concat([
    hash(Buffer.from(net)),
    Buffer.from(vault + tag),
    big(program),
    big(nonce),
    ...rest,
  ]).toString("hex");
/** The vault calls for some changes, each with the exact bytes to sign. */
export const prepare = (program, nonce, changes) =>
  changes.map((change, i) => {
    const step = forms[change.kind](change);
    return {
      ...step,
      change,
      message: step.signed && message(program, nonce + i, step.signed),
    };
  });

/** Did these signatures come from the holder of the public key beside them? */
export async function verify({ steps }, { key, signatures }) {
  const answers = await Promise.all(
    steps.map(({ message }, i) =>
      ask({ op: "verify", key, message, signature: signatures[i] }),
    ),
  );
  return answers.every((a) => a.result === true);
}

async function markers(s, cards, epoch) {
  if (!cards.length) return [];
  const { result } = await ask({
    op: "markers",
    credentials: cards.map((c) => credential(c.seed)),
    program: s.program,
    epoch,
    denomination: s.denomination,
  });
  return result;
}
const flag = async (method, s, marker) =>
  (await read(call(method, u64(s.program), bhex(marker)))).result;

/** Has this anonymous card code been cancelled? */
export const isCancelled = (program, marker) =>
  flag("is_card_cancelled", { program }, marker);

/** Catch up with a round that opened just before this browser was closed. */
function catchUp(s, p) {
  while (s.epoch < Number(p.epoch)) {
    s.epoch++;
    s.cancelCount += s.cancelled.length;
  }
}

/** Everyone who funded a program, newest first. */
export async function donors(program) {
  const all = [];
  for (;;) {
    const after = all.length ? address(all.at(-1).donor) : xdr.ScVal.scvVoid();
    const { result } = await read(
      call("get_donors", u64(program), after, u32(PAGE)),
    );
    all.push(...result);
    if (result.length < PAGE) return all;
  }
}

/** Work out the vault calls an action needs, ready for guardians to sign. */
export async function plan(s, action) {
  if (s.pending) await finish(s);
  const { p } = await getProgram(s.program);
  catchUp(s, p);
  const list = [];
  let missing = 0n;
  if (action.kind === "shop") list.push({ kind: "shop", ...action.shop });
  if (action.kind === "pause") list.push({ kind: "pause", paused: true });
  if (action.kind === "resume") list.push({ kind: "pause", paused: false });
  if (action.kind === "close") list.push({ kind: "close" });
  if (action.kind === "refund") {
    const due = (await donors(s.program)).filter((d) => d.share && !d.refunded);
    for (let i = 0; i < due.length; i += PAGE)
      list.push({
        kind: "refund",
        donors: due.slice(i, i + PAGE).map((d) => d.donor),
      });
  }
  if (action.kind === "replace" || action.kind === "remove") {
    const card = s.households.find((h) => h.index === action.index);
    if (action.kind === "replace" && !s.spares.length)
      throw Error("No spare cards are left in this program.");
    const [marker] = await markers(s, [card], s.epoch);
    if (await flag("is_nullifier_spent", s, marker))
      throw Error(
        "This card was already claimed this round, so it can no longer be cancelled.",
      );
    // Already done if the browser closed right after the vault confirmed it.
    if (!(await flag("is_card_cancelled", s, marker)))
      list.push({ kind: "cancel", markers: [marker] });
  }
  if (action.kind === "round") {
    const next = s.epoch + 1;
    const again = await markers(s, s.cancelled, next);
    const state = await Promise.all(
      again.map((m) => flag("is_card_cancelled", s, m)),
    );
    const covered = state.filter(Boolean).length;
    // An old backup may not know about a lost card, which would work again.
    if (Number(p.cancelled_count) !== s.cancelCount + covered)
      throw Error(
        "The vault has cancelled cards this browser does not know about. Restore your latest backup, or finish replacing the lost card, then try again.",
      );
    const left = again.filter((_, i) => !state[i]);
    for (let i = 0; i < left.length; i += BATCH)
      list.push({ kind: "cancel", markers: left.slice(i, i + BATCH) });
    list.push({ kind: "round", root: s.root, epoch: next });
    const pool = p.total_funded - p.total_claimed;
    const need = BigInt(s.households.length) * p.denomination;
    if (need > pool)
      missing = (need - pool + p.denomination - 1n) / p.denomination;
  }
  return {
    action,
    program: s.program,
    nonce: Number(p.gov_nonce),
    vouchers: Number(missing),
    steps: prepare(s.program, Number(p.gov_nonce), list),
  };
}

/** One guardian signs every message in the plan. */
export async function approve(guardian, { steps }) {
  let ms = 0;
  const signatures = [];
  for (const { message } of steps) {
    const entropy = Array.from(crypto.getRandomValues(new Uint8Array(32)));
    const answer = await ask({
      op: "sign",
      seed: guardian.seed,
      message,
      entropy,
    });
    signatures.push(answer.result);
    ms += answer.ms;
  }
  return { key: guardian.key, signatures, ms };
}

const approvalMap = (key, signature, index) =>
  xdr.ScVal.scvMap(
    [
      ["public_key", bhex(key)],
      ["signature", bhex(signature)],
      ["signer_index", u32(index)],
    ].map(
      ([key, val]) =>
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val }),
    ),
  );

/** Send the approved plan. `approvals` maps a guardian's index to signatures. */
export async function submit(s, work, approvals, update) {
  await topUp(s, work, update);
  await carryOut(s, work, approvals, update);
  return settle(s, work.action);
}
/** Add the money a new round needs, before anyone can claim from it. */
export async function topUp(s, { vouchers }, update) {
  if (!vouchers) return;
  await buyUsdc(s, units(BigInt(s.denomination) * BigInt(vouchers)), update);
  await fundProgram(s, vouchers, update);
}
/** `done` steps of an interrupted plan are already on the ledger. */
export async function carryOut(s, { steps }, approvals, update, done = 0) {
  for (const [i, step] of steps.entries()) {
    if (i < done) continue;
    update(
      step.signed
        ? "Checking the signatures on Stellar"
        : "Returning the money on Stellar",
    );
    await send(s, step.label, [
      call(
        step.method,
        u64(s.program),
        ...step.args,
        ...(step.signed
          ? [
              vec(
                Object.entries(approvals).map(([index, { key, signatures }]) =>
                  approvalMap(key, signatures[i], Number(index)),
                ),
              ),
            ]
          : []),
      ),
    ]);
  }
}
/** Bring the agency's own list in line with a change the vault has made. */
export function settle(s, action) {
  if (action.kind === "round") {
    s.cancelCount += s.cancelled.length;
    s.epoch++;
  }
  if (action.kind === "replace" || action.kind === "remove") {
    const at = s.households.findIndex((h) => h.index === action.index);
    const { name, ref, index, seed } = s.households[at];
    s.cancelled.push({
      name,
      index,
      seed,
      replaced: action.kind === "replace",
    });
    s.cancelCount++;
    if (action.kind === "remove") s.households.splice(at, 1);
    else s.households[at] = { name, ref, ...s.spares.shift() };
  }
  return save(s);
}
