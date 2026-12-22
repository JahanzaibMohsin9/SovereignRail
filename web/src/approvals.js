// The customer's side of a payment without a connection. The voucher, or a pass
// for it, approves a shop's bill. The shop settles it when it is back online.
import { useEffect } from "react";
import { clock, save, vault } from "./ledger";
import { signWith } from "./identity";
import { estimate, packPayment, readGrant, signPayment } from "./offline";
import { cardKeys } from "./card";
import { phrase } from "./i18n";
import { passSigner } from "./spending";
import { paidTowards } from "./till";

/** Money held back for approvals that no shop has settled yet. */
export const reserved = (s) =>
  (s.approvals || []).reduce((sum, a) => sum + Number(a.amount), 0) / 1e7;

/** Forget approvals that were settled or can no longer be. */
export async function sweep(s) {
  if (!s.approvals?.length) return;
  const open = [];
  for (const a of s.approvals)
    if (a.until > clock().ledger && !(await paidTowards(a))) open.push(a);
  s.approvals = open;
  await save(s);
}

/** Keep the last facts from the ledger, and bring them back while offline. */
export async function remember(s, facts) {
  try {
    const view = { ...(await facts()), clock: clock() };
    s.view = view;
    await sweep(s);
    await save(s);
    return view;
  } catch (e) {
    if (!s.view) throw e;
    return { ...s.view, stale: true };
  }
}

/** While approvals are open, look now and then whether a shop collected them. */
export function useCollected(approvals, busy, refresh) {
  const open = !!approvals?.length && !busy;
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => !document.hidden && refresh(), 10000);
    return () => clearInterval(timer);
  }, [open, approvals]);
}

const stroopsOf = (amount) => BigInt(Math.round(amount * 1e7));
/** The signed text for a bill. Asking twice for one bill reserves it once. */
export async function approveBill(s, bill) {
  const known = s.approvals?.find((a) => a.reference === bill.reference);
  if (known) return known;
  const amount = stroopsOf(bill.amount);
  const signed = await signPayment(
    vault,
    { ...bill, amount },
    {
      owner: s.owner,
      now: estimate(s.view.clock),
      ...(s.seed
        ? { signer: passSigner(s), grant: readGrant(s.grant) }
        : { signer: signWith(s.identity, s.owner) }),
    },
  );
  const approval = {
    program: bill.program,
    shop: bill.shop,
    name: bill.name,
    reference: bill.reference,
    amount: String(amount),
    until: signed.until,
    at: Date.now(),
    text: packPayment(signed),
  };
  s.approvals = [...(s.approvals || []), approval];
  await save(s);
  return approval;
}

/** A printed card signs for itself, once the household has agreed at the till. */
export async function approveWithCard({ program, seed }, bill, book) {
  const { owner, identity } = await cardKeys(seed);
  if (!book.accounts[owner])
    throw Error(
      phrase(
        "This card has no payments that the till knows of. Its first payment needs a connection.",
      ),
    );
  const signed = await signPayment(
    vault,
    { ...bill, program },
    { owner, signer: signWith(identity, owner), now: estimate(book) },
  );
  return packPayment(signed);
}
