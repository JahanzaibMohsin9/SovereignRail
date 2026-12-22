import React, { useState } from "react";
import { ArrowRight, Check, CloudUpload, TicketX } from "lucide-react";
import { accept, clearDone, queued, settleAll, waiting } from "./settle";
import { approveWithCard } from "./approvals";
import { isPayment } from "./offline";
import { readClaim } from "./roster";
import { ReadCode } from "./Scanner";
import { say } from "./i18n";
import { Bill, Link, Notice, cash, clockTime, explain, tx } from "./ui";

/**
 * Takes a customer's signed approval, or a printed card, and checks it on this
 * device. With a connection it is settled at once.
 */
export function Collect({ t, bill, online, onCancel, onDone }) {
  const [card, setCard] = useState(null),
    [agreed, setAgreed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const amount = Number(bill.amount) / 1e7;
  async function take(text) {
    setBusy(true);
    setError("");
    try {
      const item = await accept(t, text, bill);
      // Settling can wait, but the check above cannot.
      if (online) await settleAll(t).catch(() => {});
      if (item.state === "refused") throw Error(item.reason);
      onDone(item);
    } catch (e) {
      setError(say(e.message));
      setBusy(false);
    }
  }
  function read(value) {
    setError("");
    if (isPayment(value)) {
      take(value);
      return true;
    }
    try {
      const found = readClaim(value.slice(value.indexOf("#")));
      if (!found.seed || found.program !== t.program) throw Error();
      setCard(found);
      return true;
    } catch {
      setError(say("That is not an approval or a claim card of this program."));
      return false;
    }
  }
  return (
    <div className="household">
      <section className="panel">
        <h1>
          {card ? say("Take payment.") : say("Scan the customer’s approval.")}
        </h1>
        <Bill bill={{ name: t.name, amount }} asset={t.asset} />
        {card ? (
          <>
            <label className="agree">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              {say("The household is here and agrees to this amount")}
            </label>
            <button
              className="primary wide"
              disabled={busy || !agreed}
              onClick={() =>
                approveWithCard(card, bill, t.book)
                  .then(take)
                  .catch((e) => setError(say(e.message)))
              }
            >
              {say("Approve {amount}", { amount: cash(amount, t.asset) })}
              <ArrowRight size={18} />
            </button>
          </>
        ) : (
          <>
            <p>
              {say(
                "It is on their phone after they approve the bill. A printed card that was used before works too.",
              )}
            </p>
            <ReadCode
              button={say("Scan QR code with camera")}
              label={say("Or paste the approval")}
              disabled={busy}
              onRead={read}
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="plain restart" onClick={onCancel}>
          {say("Back to the bill")}
        </button>
      </section>
    </div>
  );
}

/** Verified payments that still have to reach the ledger. */
export function Queue({ t, online, onChange }) {
  const [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  const open = queued(t);
  const list = t.queue || [];
  async function settle() {
    setMsg(null);
    setBusy(say("Settling"));
    try {
      await settleAll(t, (i, of) =>
        setBusy(
          typeof i === "number"
            ? say("Settling {number} of {total}", { number: i + 1, total: of })
            : say("Settling"),
        ),
      );
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
      onChange();
    }
  }
  return (
    <section className="panel context queue">
      <h3>
        <CloudUpload size={18} />{" "}
        {open.length ? say("Waiting to settle") : say("Settled payments")}
      </h3>
      {!!open.length && (
        <>
          <div className="between">
            <strong>{cash(waiting(t), t.asset)}</strong>
            <span className="note">
              {say("Payments: {count}", { count: open.length })}
            </span>
          </div>
          <button
            className="primary wide"
            disabled={!online || !!busy}
            onClick={settle}
          >
            {online ? say("Settle all now") : say("Connect to settle")}
          </button>
        </>
      )}
      <Notice busy={busy} msg={msg} />
      {list.map((q) => (
        <div className={"row is-" + q.state} key={q.owner + q.reference}>
          <span>
            {q.state === "settled" ? (
              <Check size={15} />
            ) : q.state === "refused" ? (
              <TicketX size={15} />
            ) : null}
            {clockTime(q.at * 1000)} · {cash(Number(q.amount) / 1e7, t.asset)}
          </span>
          {q.state === "queued" ? (
            <span className="note">{say("Verified offline")}</span>
          ) : q.state === "refused" ? (
            <b>{say("Not paid")}</b>
          ) : q.hash ? (
            <Link href={tx(q.hash)}>{say("Settled")}</Link>
          ) : (
            <b>{say("Settled")}</b>
          )}
          {q.reason && <small role="alert">{say(q.reason)}</small>}
        </div>
      ))}
      <p className="note">
        {open.length
          ? say(
              "Until you settle, there is a risk that the same voucher is spent at another shop first, or that a pass is cancelled. You can lose at most what is waiting here, and never more than each voucher held when the till last updated.",
            )
          : say("The vault checked every signature and balance again.")}
      </p>
      {!open.length && (
        <button
          className="plain restart"
          onClick={() => clearDone(t).then(onChange)}
        >
          {say("Clear this list")}
        </button>
      )}
    </section>
  );
}
