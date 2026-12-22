// The shop's side of payments without a connection. While online, the till saves
// what the public ledger says about each voucher: which key signs for it and how
// much is left. Offline it checks signatures against that copy and queues them.
import {
  Refusal,
  activity,
  clock,
  finish,
  messages,
  readAccounts,
  readySponsor,
  receipt,
  save,
  send,
  vault,
} from "./ledger";
import { Operation, xdr } from "@stellar/stellar-sdk";
import { estimate, isApproved, paymentEntry, readPayment } from "./offline";
import { phrase } from "./i18n";
import { passMeanings } from "./spending";
import { paidTowards } from "./till";

// About ten minutes. An approval that lapses sooner may not settle in time.
const MARGIN = 120;

/** Refresh the saved copy, and open the account that pays the till's fees. */
export async function syncBook(t) {
  const [{ paused }, { events }] = await Promise.all([
    receipt(t.program),
    activity(t.program, t.created),
  ]);
  const owners = [
    ...new Set(
      events
        .filter((e) => e.kind === "claim" && e.owner?.startsWith("C"))
        .map((e) => e.owner),
    ),
  ];
  const accounts = await readAccounts(t.program, owners, t.book?.accounts);
  t.book = { accounts, paused, ...clock() };
  await save(t);
  await readySponsor(t, () => {});
}

export const queued = (t) =>
  (t.queue || []).filter((q) => q.state === "queued");
const owed = (list) => list.reduce((sum, q) => sum + BigInt(q.amount), 0n);
export const waiting = (t) => Number(owed(queued(t))) / 1e7;

/** Check an approval with no connection at all. Returns it, or says why not. */
export function checkApproval(t, text, bill) {
  const p = readPayment(text);
  const { book } = t;
  if (p.shop !== t.shop || p.program !== t.program)
    throw Error(phrase("This approval is for a different shop or program."));
  if (
    p.reference !== bill.reference ||
    BigInt(p.amount) !== BigInt(bill.amount)
  )
    throw Error(
      phrase("This approval is for a different bill. Scan the bill again."),
    );
  if (!t.active || book?.paused)
    throw Error(phrase("Payments were stopped when this till last updated."));
  const account = book?.accounts[p.owner];
  if (!account)
    throw Error(
      phrase(
        "This voucher is newer than the till’s last update, so it cannot be checked. Connect once and try again.",
      ),
    );
  if (!isApproved(vault, p, account))
    throw Error(
      phrase("The signature is not valid. Do not hand anything over."),
    );
  if (p.until < estimate(book) + MARGIN)
    throw Error(phrase("This approval has lapsed. Ask for a new one."));
  // Everything this till already holds for the voucher counts against it.
  const held = queued(t).filter((q) => q.owner === p.owner);
  if (owed(held) + BigInt(p.amount) > BigInt(account.balance || 0))
    throw Error(phrase("There is not enough left on this voucher."));
  if (p.grant) {
    const { limit, uses, expires } = p.grant;
    const key = p.by.parts[0].toString("hex");
    const before = held.filter((q) => q.pass === key);
    if (expires * 1000 <= Date.now())
      throw Error(phrase("This pass has expired"));
    if (
      before.length >= uses ||
      owed(before) + BigInt(p.amount) > BigInt(limit)
    )
      throw Error(phrase("That is more than this pass allows"));
    p.pass = key;
  }
  return p;
}
/** Put a checked approval in the queue. It is a promise, not yet a payment. */
export async function accept(t, text, bill) {
  const { owner, amount, reference, until, pass } = checkApproval(
    t,
    text,
    bill,
  );
  const item = {
    owner,
    amount,
    reference,
    until,
    pass,
    text: text.match(/sro1\.[\w.~!-]+/)[0],
    at: Math.floor(Date.now() / 1000),
    state: "queued",
  };
  t.queue = [...(t.queue || []), item];
  t.bill = null;
  await save(t);
  return item;
}

/** Send every queued approval. The vault repeats every check for itself. */
export async function settleAll(t, update = () => {}) {
  if (t.pending) await finish(t);
  await readySponsor(t, update);
  const list = queued(t);
  for (const [i, item] of list.entries()) {
    update(i, list.length);
    const { reference, amount } = item;
    const already = () =>
      paidTowards({ ...t, reference }).then(
        (paid) => paid === Number(amount) / 1e7,
      );
    try {
      // The till may have been closed right after an earlier try was sent.
      if (!(await already())) {
        const p = readPayment(item.text);
        const signed = paymentEntry(vault, p);
        await send(
          t,
          phrase("Settlement"),
          [
            Operation.invokeHostFunction({
              func: xdr.HostFunction.hostFunctionTypeInvokeContract(
                signed.rootInvocation.function.contractFn,
              ),
              auth: [],
            }),
          ],
          {
            signed,
            meanings: p.grant ? { ...messages, ...passMeanings } : messages,
          },
        );
        item.hash = t.log.at(-1).hash;
      }
      item.state = "settled";
    } catch (e) {
      // Paused programs resume, and lost connections return. The rest is final.
      if (!(e instanceof Refusal) || e.code === 9) {
        await save(t);
        throw e;
      }
      item.state = "refused";
      item.reason = e.message;
    }
    await save(t);
  }
  return list;
}
export function clearDone(t) {
  t.queue = queued(t);
  return save(t);
}
