// A shop's till. It shows a bill as a QR code at once, posts a six-digit code on
// the ledger for customers who type, and watches the vault for the payment.
import { get, keys, set } from "idb-keyval";
import {
  Refusal,
  activity,
  address,
  call,
  finish,
  getProgram,
  getShops,
  i128,
  read,
  readySponsor,
  save,
  send,
  sponsorAccount,
  stroops,
  u32,
  u64,
  vault,
} from "./ledger";

// The vault keeps a posted code for ten minutes.
const OPEN_FOR = 600;
const last = "till-last-" + vault;
const random = (bytes) =>
  crypto
    .getRandomValues(new Uint8Array(bytes))
    .reduce((n, b) => n * 256 + b, 0);

export const lastTill = () => get(last);
/** Each shop and program has its own till, with an account that pays its fees. */
export async function openTill(program, shop) {
  const [{ p, asset }, shops] = await Promise.all([
    getProgram(program),
    getShops(program),
  ]);
  const found = shops.find((s) => s.address === shop);
  if (!found) throw Error("This shop is not approved for the program.");
  const store = ["till", vault, program, shop].join("-");
  const t = (await get(store)) || {
    ...sponsorAccount(),
    store,
    program,
    shop,
    log: [],
  };
  await set(last, [program, shop]);
  return save({
    ...t,
    asset,
    name: found.name,
    active: found.active,
    programName: p.name,
    created: Number(p.created_at),
  });
}

export const newBill = (t, amount) => ({
  program: t.program,
  shop: t.shop,
  amount: stroops(amount),
  // A random number, so nobody can tell how many bills a shop has written.
  reference: random(6) || 1,
  expires: Math.floor(Date.now() / 1000) + OPEN_FOR,
});
/** Post the bill under a till code. The QR code works before this is done. */
export async function postBill(t, bill, update) {
  if (t.pending) await finish(t);
  await readySponsor(t, update);
  update("Getting a till code");
  for (let tries = 0; ; tries++) {
    const code = random(4) % 1000000;
    try {
      await send(t, "Bill", [
        call(
          "open_bill",
          address(t.source),
          u64(bill.program),
          address(bill.shop),
          i128(bill.amount),
          u32(code),
          u64(bill.reference),
        ),
      ]);
      return String(code).padStart(6, "0");
    } catch (e) {
      if (!(e instanceof Refusal && e.code === 29) || tries > 3) throw e;
    }
  }
}
/** The amount paid towards a bill, or zero. */
export async function paidTowards({ program, shop, reference }) {
  const { result } = await read(
    call("get_bill_payment", u64(program), address(shop), u64(reference)),
  );
  return Number(result) / 1e7;
}
/** This shop's payments in one program, newest first. */
export async function takings(t) {
  const { events } = await activity(t.program, t.created);
  return events.filter((e) => e.kind === "payment" && e.shop === t.shop);
}

// --- The customer's side ---

export async function findBill(program, code) {
  const { result } = await read(call("get_bill", u64(program), u32(code)));
  if (!result)
    throw Error("No bill has that code. Check the number on the till.");
  return {
    program,
    shop: result.merchant,
    amount: Number(result.amount) / 1e7,
    reference: Number(result.reference),
    expires: Number(result.expires_at),
  };
}
/** Vouchers of a program that this device holds, as saved-voucher addresses. */
export async function vouchersFor(program) {
  const start = ["voucher", vault, program, ""].join("-");
  return (await keys())
    .filter((k) => String(k).startsWith(start) && !k.endsWith("-card"))
    .map((k) => `${program}-${k.slice(start.length)}`);
}
/** Look the shop up in the vault, so a bill cannot borrow another shop's name. */
export async function checkBill(bill) {
  const shop = (await getShops(bill.program)).find(
    (s) => s.address === bill.shop,
  );
  if (!shop?.active)
    throw Error("That shop is not approved for this program. Do not pay it.");
  if (bill.expires * 1000 < Date.now())
    throw Error("This bill has expired. Ask the shop for a new one.");
  if (await paidTowards(bill)) throw Error("This bill was already paid.");
  return { ...bill, name: shop.name };
}
