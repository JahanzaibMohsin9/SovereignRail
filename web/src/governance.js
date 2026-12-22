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

/** What the vault is asked to do, and the same facts as signed bytes. */
const steps = {
  pause: (paused) => ({
    label: paused ? "Pause" : "Resume",
    method: "pqc_set_paused",
    args: [nativeToScVal(paused)],
    signed: ["SET_PAUSED", Buffer.from([paused ? 1 : 0])],
  }),
  cancel: (markers) => ({
    label: "Card cancelled",
    method: "pqc_revoke_nullifiers",
    args: [vec(markers.map(bhex))],
    signed: ["REVOKE_CARDS", ...markers.map(raw)],
  }),
  round: (root, epoch) => ({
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
  // Needs no signature, because the vault only pays donors their own share.
  refund: (donors) => ({
    label: "Money returned",
    method: "refund_expired",
    args: [vec(donors.map(address))],
  }),
};
const message = (s, nonce, [tag, ...rest]) =>
  Buffer.concat([
    hash(Buffer.from(net)),
    Buffer.from(vault + tag),
    big(s.program),
    big(nonce),
    ...rest,
  ]).toString("hex");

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
  if (action.kind === "pause") list.push(steps.pause(true));
  if (action.kind === "resume") list.push(steps.pause(false));
  if (action.kind === "close") list.push(steps.close());
  if (action.kind === "refund") {
    const due = (await donors(s.program)).filter((d) => d.share && !d.refunded);
    for (let i = 0; i < due.length; i += PAGE)
      list.push(steps.refund(due.slice(i, i + PAGE).map((d) => d.donor)));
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
      list.push(steps.cancel([marker]));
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
      list.push(steps.cancel(left.slice(i, i + BATCH)));
    list.push(steps.round(s.root, next));
    const pool = p.total_funded - p.total_claimed;
    const need = BigInt(s.households.length) * p.denomination;
    if (need > pool)
      missing = (need - pool + p.denomination - 1n) / p.denomination;
  }
  return {
    action,
    vouchers: Number(missing),
    steps: list.map((step, i) => ({
      ...step,
      message: step.signed && message(s, p.gov_nonce + BigInt(i), step.signed),
    })),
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
  return { signatures, ms };
}

const approvalMap = (signature, index) =>
  xdr.ScVal.scvMap(
    [
      ["signature", bhex(signature)],
      ["signer_index", u32(index)],
    ].map(
      ([key, val]) =>
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val }),
    ),
  );

/** Send the approved plan. `approvals` maps a guardian's index to signatures. */
export async function submit(
  s,
  { action, steps, vouchers },
  approvals,
  update,
) {
  for (const [i, step] of steps.entries()) {
    if (step.method === "pqc_update_root" && vouchers) {
      await buyUsdc(
        s,
        units(BigInt(s.denomination) * BigInt(vouchers)),
        update,
      );
      await fundProgram(s, vouchers, update);
    }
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
                Object.entries(approvals).map(([index, { signatures }]) =>
                  approvalMap(signatures[i], Number(index)),
                ),
              ),
            ]
          : []),
      ),
    ]);
  }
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
