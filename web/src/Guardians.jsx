import React, { useEffect, useState } from "react";
import {
  Check,
  CirclePause,
  CirclePlay,
  KeyRound,
  LoaderCircle,
  PenLine,
  RotateCw,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { THRESHOLD, approve, plan, submit } from "./governance";
import {
  Dialog,
  Explain,
  Notice,
  cash,
  confirmed,
  explain,
  plural,
} from "./ui";

const closed = (data) => data.expires * 1000 <= Date.now();

/** Time left until claims close, to the second in the last hour. */
export function useCountdown(expires) {
  const [, tick] = useState(0);
  const left = Math.max(0, Math.round(expires - Date.now() / 1000));
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(
      () => tick((n) => n + 1),
      left < 3700 ? 1000 : 60000,
    );
    return () => clearTimeout(timer);
  });
  if (!left) return "";
  if (left < 3600)
    return Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  return left < 129600
    ? plural(Math.round(left / 3600), "hour")
    : plural(Math.round(left / 86400), "day");
}

const copy = {
  pause: (s) => ({
    title: "Pause this program?",
    text: "No card can be claimed and no shop can be paid until two guardians resume it. Every balance stays as it is.",
    button: "Pause program",
    done: "The program is paused.",
    after: "Open any card to see its claim refused.",
  }),
  resume: () => ({
    title: "Resume this program?",
    text: "Claims and payments work again straight away.",
    button: "Resume program",
    done: "The program is running again.",
    after: "Cards and vouchers work as before.",
  }),
  round: (s) => ({
    title: `Start round ${s.epoch + 1}?`,
    text: `All ${plural(s.households.length, "household")} can claim one more voucher with the card they already have. Cancelled cards stay cancelled.`,
    button: `Start round ${s.epoch + 1}`,
    done: `Round ${s.epoch} is open.`,
    after:
      "Households scan the same card again. It proves they are on the list and leaves a new anonymous code, so nobody can link the two rounds by code.",
  }),
  close: (s, data) => ({
    title: "Close claims now?",
    text: `No more vouchers can be claimed, and this cannot be undone. ${cash(data.unclaimed, s.asset)} can then be returned to its donors. Vouchers already claimed can still be spent.`,
    button: "Close claims",
    done: "Claims are closed.",
    after: "Next, return the unclaimed money to its donors.",
  }),
  refund: (s, data) => ({
    title: "Return money to donors?",
    text: `${cash(data.unclaimed, s.asset)} was never claimed. Each donor gets back an exact share of it. The vault cannot send it anywhere else, so no signature is needed.`,
    button: `Return ${cash(data.unclaimed, s.asset)}`,
    done: "The unclaimed money is back with its donors.",
    after: "Claimed vouchers can still be spent.",
  }),
  replace: (s, data, name) => ({
    title: "Cancel and replace this card?",
    text: `The lost card for ${name} stops working and its money stays in the pool. A sealed spare takes its place. Every other card stays valid.`,
    button: "Cancel and replace",
    done: `${name} has a new card.`,
    after:
      "Hand over the new card. The lost one is refused if anyone tries it.",
  }),
  remove: (s, data, name) => ({
    title: "Remove this household?",
    text: `The card for ${name} stops working, in this round and later ones. Its money stays in the pool.`,
    button: "Remove household",
    done: `${name} was removed.`,
    after: "Their card is refused from now on.",
  }),
};

/** Collect two signatures, then let the vault check them. */
export function GuardianDialog({ s, data, action, onChange, onClose, onShow }) {
  const [work, setWork] = useState(),
    [signed, setSigned] = useState({}),
    [signing, setSigning] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [result, setResult] = useState(null);
  const [name] = useState(
    () => s.households.find((h) => h.index === action.index)?.name,
  );
  const [words] = useState(() => copy[action.kind](s, data, name));
  const load = () => {
    setSigned({});
    return plan(s, action)
      .then(setWork)
      .catch((e) => setMsg(explain(e)));
  };
  useEffect(() => {
    load();
  }, []);
  const count = Object.keys(signed).length;
  // A refund, or a card that is already cancelled, needs no signature.
  const free =
    action.kind === "refund" || (work && !work.steps.some((x) => x.signed));
  async function sign(i) {
    setSigning(i);
    setMsg(null);
    try {
      const answer = await approve(s.guardians[i], work);
      setSigned((now) => ({ ...now, [i]: answer }));
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setSigning(null);
    }
  }
  async function send() {
    setMsg(null);
    setBusy("Sending to Stellar");
    try {
      const sent = s.log.length;
      const next = await submit(s, work, signed, setBusy);
      setResult({
        log: next.log.slice(sent),
        after: copy[action.kind](next, data, name),
      });
      onChange(next);
    } catch (e) {
      setMsg(explain(e));
      // The message includes a counter, so a retry needs fresh signatures.
      setWork(null);
      await load();
    } finally {
      setBusy("");
    }
  }
  if (result)
    return (
      <Dialog label={words.title} onClose={onClose}>
        <span className="donemark">
          <Check size={26} />
        </span>
        <h2>{action.kind === "round" ? result.after.done : words.done}</h2>
        <p>{words.after}</p>
        {result.log.length > 0 && (
          <Notice
            msg={{
              ...confirmed(result.log.at(-1)),
              ...(count && {
                text: `Stellar checked ${count} ML-DSA-87 signatures in ${(result.log.at(-1).ms / 1000).toFixed(1)} s`,
              }),
            }}
          />
        )}
        <div className="actions">
          {onShow && !["remove", "close", "refund"].includes(action.kind) && (
            <button
              className="outline"
              onClick={() => onShow(action.kind === "replace" ? name : null)}
            >
              {action.kind === "replace" ? "Show the new card" : "Try a card"}
            </button>
          )}
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Dialog>
    );
  return (
    <Dialog label={words.title} onClose={onClose}>
      <span className="eyebrow">
        <ShieldCheck size={16} />{" "}
        {action.kind === "refund" ? "RETURN TO DONORS" : "GUARDIAN APPROVAL"}
      </span>
      <h2>{words.title}</h2>
      <p>{words.text}</p>
      {!!work?.vouchers && (
        <p className="note">
          The treasury also adds{" "}
          {cash((work.vouchers * s.denomination) / 1e7, s.asset)}, so the pool
          covers everyone.
        </p>
      )}
      {!free && (
        <ol className="signers">
          {s.guardians.map((g, i) => (
            <li key={g.role} className={signed[i] ? "signed" : ""}>
              {signed[i] ? <Check size={17} /> : <KeyRound size={17} />}
              <div>
                <b>{g.role}</b>
                <small>
                  {signed[i]
                    ? `Signed in ${signed[i].ms} ms · ${signed[i].signatures.length * 4627} bytes`
                    : count >= THRESHOLD
                      ? "Not needed"
                      : "Has not signed"}
                </small>
              </div>
              {!signed[i] && count < THRESHOLD && (
                <button
                  className="outline"
                  disabled={!work || signing !== null || !!busy}
                  aria-label={"Sign as " + g.role}
                  onClick={() => sign(i)}
                >
                  {signing === i ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <PenLine size={15} />
                  )}
                  Sign
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <Notice busy={busy} msg={msg} />
      <button
        className="primary wide"
        disabled={!!busy || !work || (!free && count < THRESHOLD)}
        onClick={send}
      >
        {!work && !msg
          ? "Reading the vault…"
          : !free && count < THRESHOLD
            ? `${THRESHOLD - count} more ${THRESHOLD - count === 1 ? "signature" : "signatures"} needed`
            : words.button}
      </button>
      {!free && (
        <Explain title="What are they signing?">
          <p>
            A message that names this vault, this program, the exact action and
            a counter. The vault rebuilds it and checks each signature, so a
            signature cannot be reused for anything else.
          </p>
          {work?.steps[0] && (
            <code className="bytes">{work.steps[0].message}</code>
          )}
          <p>
            For developers: FIPS 204 ML-DSA-87, signed by WebAssembly in this
            browser and verified by Stellar’s native CAP-87 function. It is
            designed to resist quantum computers.
          </p>
          <p>
            In this demo your browser holds all three keys. In real use, three
            separate organizations would each hold one.
          </p>
        </Explain>
      )}
    </Dialog>
  );
}

/** Status of the program, and the actions that need guardians. */
export function Controls({ s, data, onAction }) {
  const left = useCountdown(data?.expires || 0);
  if (!data) return null;
  const over = closed(data),
    none = Number(data.unclaimed) === 0;
  const items = [
    data.paused
      ? {
          icon: CirclePlay,
          title: "Paused",
          text: "Claims and payments are stopped.",
          button: "Resume program",
          kind: "resume",
          strong: true,
        }
      : {
          icon: CirclePause,
          title: "Emergency pause",
          text: "Stop every claim and payment at once.",
          button: "Pause program",
          kind: "pause",
        },
    {
      icon: RotateCw,
      title: `Round ${data.epoch} ${over ? "closed" : "open"}`,
      text: over
        ? "The claim period is over, so no new round can open."
        : "Let every household claim again with the same card.",
      button: `Start round ${Number(data.epoch) + 1}`,
      kind: "round",
      off: over,
    },
    {
      icon: Undo2,
      title: "Unclaimed money",
      text: none
        ? "Nothing is waiting to be returned."
        : over
          ? `${cash(data.unclaimed, s.asset)} can go back to its donors.`
          : `Returns only to its donors, once claims close in ${left}.`,
      button: over ? "Return to donors" : "Close claims early",
      kind: over ? "refund" : "close",
      off: none,
      strong: over && !none,
    },
  ];
  return (
    <section className="panel controls" aria-label="Guardian controls">
      <div>
        <h3>
          <ShieldCheck size={18} /> Guardian controls
        </h3>
        <p className="note">
          Two of three guardians must sign each change with a quantum-resistant
          key. The agency cannot act alone.
        </p>
      </div>
      <div className="trio">
        {items.map(({ icon: Icon, title, text, button, kind, off, strong }) => (
          <div key={kind} className={data.paused && strong ? "alert" : ""}>
            <b>
              <Icon size={17} /> {title}
            </b>
            <p>{text}</p>
            <button
              className={strong ? "primary" : "outline"}
              disabled={off}
              onClick={() => onAction({ kind })}
            >
              {button}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
