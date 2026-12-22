import React, { useState } from "react";
import { ReceiptText, WifiOff } from "lucide-react";
import { readBill } from "./packet";
import { checkBill, findBill } from "./till";
import { reserved } from "./approvals";
import { ReadCode } from "./Scanner";
import { say } from "./i18n";
import { CopyButton, Qr, cash, clockTime } from "./ui";

/** Find a bill by the shop's QR code or by the six digits on its till. */
export function OpenBill({ program, shops, only, busy, onBill }) {
  const [error, setError] = useState(""),
    [looking, setLooking] = useState(false);
  async function open(find) {
    setError("");
    setLooking(true);
    try {
      const bill = await find();
      if (bill.program !== program)
        throw Error(say("This bill is for a different program."));
      if (only && bill.shop !== only)
        throw Error(say("This pass is for a different shop"));
      onBill(await checkBill(bill, shops));
    } catch (e) {
      setError(say(e.message));
    } finally {
      setLooking(false);
    }
  }
  function read(value, typed) {
    const code = value.replace(/\s/g, "");
    if (typed && /^\d{6}$/.test(code)) {
      if (navigator.onLine) open(() => findBill(program, Number(code)));
      else
        setError(
          say(
            "The six digits need a connection. Scan the shop’s code instead.",
          ),
        );
      return navigator.onLine;
    }
    if (!value.includes("?pay#")) {
      setError(say("Enter the six digits on the till, or scan its code."));
      return false;
    }
    open(async () => readBill(value));
    return true;
  }
  return (
    <section className="panel context">
      <h3>
        <ReceiptText size={18} /> {say("Does the shop show a bill?")}
      </h3>
      <p className="note">
        {say(
          "Scan it or type its six digits. The shop and amount fill in by themselves.",
        )}
      </p>
      <ReadCode
        button={say("Scan the shop’s code")}
        label={say("Six-digit till code")}
        disabled={busy || looking}
        onRead={read}
      />
      {looking && (
        <p className="note" role="status">
          {say("Looking up the bill…")}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

/** The signed approval, for the shop's till to scan. */
export function Approved({ approval, asset, onDone }) {
  const amount = cash(Number(approval.amount) / 1e7, asset);
  return (
    <div className="asking approval">
      <h1>{say("Show this to the shop.")}</h1>
      <p>
        {amount} · {approval.name}
      </p>
      <Qr text={approval.text} label={say("QR code of your approval")} />
      <CopyButton
        className="outline wide"
        text={approval.text}
        label={say("Copy approval")}
        done={say("Approval copied")}
      />
      <p className="note under">
        {say(
          "The shop’s till checks it without a connection and collects the money later. {amount} is set aside for this shop for 24 hours. Nobody else can use this code.",
          { amount },
        )}
      </p>
      <button className="primary wide" onClick={onDone}>
        {say("Done")}
      </button>
    </div>
  );
}

/** Approvals the shop has not collected yet. */
export function Outstanding({ s, onShow }) {
  if (!s.approvals?.length) return null;
  return (
    <section className="panel context outstanding">
      <h3>
        <WifiOff size={18} /> {say("Set aside for shops")}
      </h3>
      <p className="note">
        {say(
          "{amount} is waiting for shops to collect it. It returns to your voucher if they do not within 24 hours.",
          { amount: cash(reserved(s), s.asset || s.view?.asset) },
        )}
      </p>
      {s.approvals.map((a) => (
        <div className="row" key={a.reference}>
          <span>
            {a.name} · {clockTime(a.at)}
          </span>
          <button className="plain" onClick={() => onShow(a)}>
            {say("Show code")}
          </button>
        </div>
      ))}
    </section>
  );
}
