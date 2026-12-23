import React, { useState } from "react";
import { ArrowRight, LoaderCircle, ShieldX, TriangleAlert } from "lucide-react";
import { xdr } from "@stellar/stellar-sdk";
import recorded from "./cheats.json";
import {
  Refusal,
  address,
  bhex,
  call,
  i128,
  merchants,
  read,
  u64,
} from "./ledger";
import { Link, tx } from "./ui";

// A real claim from the public ledger. It left 30 XLM on the voucher.
const { hash, program, owner, marker, proof } = recorded;
const claim = (used) =>
  call(
    "claim_voucher_zk",
    u64(program),
    address(owner),
    bhex(used),
    xdr.ScVal.fromXDR(proof, "base64"),
  );
const pay = (category, amount) =>
  call(
    "redeem_voucher",
    u64(program),
    address(owner),
    address(merchants.find((m) => m.category === category).address),
    i128(amount * 1e7),
    u64(0),
  );
const invented = () =>
  "00" +
  [...crypto.getRandomValues(new Uint8Array(31))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const cheats = [
  ["Claim the same voucher twice", () => claim(marker)],
  ["Claim without being on the list", () => claim(invented())],
  ["Buy a flight with grocery money", () => pay(32, 5)],
  ["Spend more than the voucher holds", () => pay(1, 99)],
];

/** Sends each attempt to the live vault as a simulation and shows its answer. */
export default function Cheats() {
  const [answers, setAnswers] = useState({});
  const answer = (i, value) => setAnswers((now) => ({ ...now, [i]: value }));
  async function attempt(i) {
    answer(i, { busy: true });
    try {
      await read(cheats[i][1]());
      answer(i, { text: "The vault accepted this. That should not happen." });
    } catch (e) {
      answer(i, {
        refused: e instanceof Refusal && e.code > 0,
        text:
          e instanceof Refusal
            ? e.message
            : "Stellar did not answer. Try again in a moment.",
      });
    }
  }
  return (
    <section className="panel context cheats" aria-labelledby="cheats-title">
      <h2 id="cheats-title">Try to cheat</h2>
      <p>One click each. The live vault answers, and nothing is sent.</p>
      <ul>
        {cheats.map(([title], i) => {
          const { busy, refused, text } = answers[i] || {};
          const Icon = busy
            ? LoaderCircle
            : refused
              ? ShieldX
              : text
                ? TriangleAlert
                : ArrowRight;
          return (
            <li key={title}>
              <button disabled={busy} onClick={() => attempt(i)}>
                <span>
                  <b>{title}</b>
                  <small role="status" className={refused ? "refused" : ""}>
                    {busy ? "Asking the vault…" : refused ? "Refused: " : ""}
                    {!busy && text}
                  </small>
                </span>
                <Icon size={18} className={busy ? "spin" : ""} />
              </button>
            </li>
          );
        })}
      </ul>
      <Link href={tx(hash)}>The real claim these start from</Link>
    </section>
  );
}
