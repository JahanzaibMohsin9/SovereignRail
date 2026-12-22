import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  CirclePause,
  CirclePlay,
  KeyRound,
  LoaderCircle,
  PenLine,
  RotateCw,
  Send,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { THRESHOLD, approve, plan, submit } from "./governance";
import {
  addReply,
  checkRequest,
  dropRequest,
  enough,
  propose,
  sendReply,
  toText,
} from "./ceremony";
import { frameReader } from "./packet";
import { ReadCode } from "./Scanner";
import ShareRequest from "./Share";
import {
  Dialog,
  Explain,
  Notice,
  cash,
  confirmed,
  explain,
  plural,
  policy,
  short,
  useCountdown,
} from "./ui";

const closed = (data) => data.expires * 1000 <= Date.now();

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
  shop: (s, data, name, { shop }) =>
    shop.active
      ? {
          title: `Approve ${shop.name}?`,
          text: `Vouchers of this program can then pay it for ${policy(shop.category)[0].toLowerCase()}. Its account is ${short(shop.address)}. The name is public.`,
          button: "Approve shop",
          done: `${shop.name} is approved.`,
          after: "It can open its till and charge vouchers now.",
        }
      : {
          title: `Stop ${shop.name}?`,
          text: "Vouchers can no longer pay this shop. Money it has already received is not affected.",
          button: "Stop shop",
          done: `${shop.name} is stopped.`,
          after: "The vault refuses any new payment to it.",
        },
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
export function GuardianDialog({
  s,
  data,
  action,
  onChange,
  onClose,
  onShow,
  onWaiting,
}) {
  const [work, setWork] = useState(),
    [signed, setSigned] = useState({}),
    [signing, setSigning] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [result, setResult] = useState(null);
  const [name] = useState(
    () => s.households.find((h) => h.index === action.index)?.name,
  );
  const [words] = useState(() => copy[action.kind](s, data, name, action));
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
  // Some guardians sign on their own devices, with keys this one never had.
  const apart = s.guardians.some((g) => !g.seed);
  async function handOver() {
    setMsg(null);
    setBusy("Preparing the request");
    try {
      onChange(await propose(s, work, signed, setBusy));
      onWaiting();
    } catch (e) {
      setMsg(explain(e));
      setBusy("");
    }
  }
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
        after: copy[action.kind](next, data, name, action),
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
          {onShow &&
            !["remove", "close", "refund", "shop"].includes(action.kind) && (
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
                      : g.seed
                        ? "Has not signed"
                        : "Signs on its own device"}
                </small>
              </div>
              {g.seed && !signed[i] && count < THRESHOLD && (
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
      {apart && !free ? (
        <button
          className="primary wide"
          disabled={!!busy || !count}
          onClick={handOver}
        >
          {count ? "Ask another guardian to sign" : "Sign first, then ask"}
          <Send size={16} />
        </button>
      ) : (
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
      )}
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
            {apart
              ? "This browser holds only the agency’s key. The other guardians made theirs on their own devices."
              : "In this demo your browser holds all three keys. You can also create a program whose guardians each keep a key on their own device."}
          </p>
        </Explain>
      )}
    </Dialog>
  );
}

/**
 * Follow a request that is out for signature. Another guardian may send it to
 * Stellar without telling this browser, so look at the vault now and then.
 */
export function useRequest(s, onChange) {
  const [state, setState] = useState("waiting"),
    [done, setDone] = useState("");
  const nonce = s.request?.nonce;
  // The list may change while a request is out, so always use the newest.
  const latest = useRef();
  latest.current = s;
  useEffect(() => {
    if (nonce === undefined) return;
    let active = true,
      timer;
    setState("waiting");
    setDone("");
    const title = requestTitle(s);
    const look = async () => {
      const next = await checkRequest(latest.current).catch(() => null);
      if (!active) return;
      if (next === "done") {
        setDone(title);
        return onChange(latest.current);
      }
      if (next) setState(next);
      timer = setTimeout(look, 4000);
    };
    look();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [nonce]);
  return { state, done, setDone };
}
const titles = {
  pause: () => "Pause the program",
  resume: () => "Resume the program",
  round: (s) => `Start round ${s.epoch + 1}`,
  close: () => "Close claims early",
  shop: (s, { shop }) => `${shop.active ? "Approve" : "Stop"} ${shop.name}`,
  replace: () => "Cancel and replace a card",
  remove: () => "Remove a household",
};
const requestTitle = (s) => titles[s.request.action.kind](s, s.request.action);

/** The strip above the controls while a request is out. */
export function RequestBar({ s, request, onOpen }) {
  if (!s.request && !request.done) return null;
  return (
    <section
      className={"panel requestbar" + (request.done ? " done" : "")}
      aria-label="Signing request"
    >
      {request.done ? <Check size={20} /> : <Send size={20} />}
      <div role="status">
        <b>{request.done || requestTitle(s)}</b>
        <p>
          {request.done
            ? "Two guardians signed and Stellar made the change."
            : request.state === "outdated"
              ? "The program changed before this was signed. Start it again."
              : "Waiting for another guardian to sign."}
        </p>
      </div>
      {request.done ? (
        <button className="outline" onClick={() => request.setDone("")}>
          OK
        </button>
      ) : (
        <button className="primary" onClick={onOpen}>
          Open request
        </button>
      )}
    </section>
  );
}

/** Pass a signed request on, and take back the other guardian's signature. */
export function RequestDialog({ s, state, onChange, onDone, onClose }) {
  const [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  const reader = useRef(frameReader());
  if (!s.request) return null;
  const title = requestTitle(s);
  const { approvals, names } = s.request;
  async function run(text, job) {
    setMsg(null);
    setBusy(text);
    try {
      await job();
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  const reply = (text) =>
    run("Checking the signature", async () => {
      await addReply(s, text);
      if (enough(s.request) && (await sendReply(s, setBusy)) === "done")
        onDone(title);
      onChange(s);
    });
  const outdated = state === "outdated";
  return (
    <Dialog label={"Request: " + title} onClose={onClose}>
      <span className="eyebrow">
        <ShieldCheck size={16} /> SIGNING REQUEST
      </span>
      <h2>{title}</h2>
      <p>
        {outdated
          ? "Something else changed in the program first, so these signatures no longer fit. Discard this request and start again."
          : `${Object.keys(approvals)
              .map((i) => names[i])
              .join(
                " and ",
              )} signed. Send the request to another guardian. They check it on their own device and can finish it there.`}
      </p>
      {!outdated && (
        <>
          <ShareRequest text={toText(s.request)} program={s.program} />
          <h3>Did they send it back?</h3>
          <ReadCode
            button="Scan their code"
            label="Or paste their signature"
            disabled={!!busy}
            onRead={(value) => {
              const frame = reader.current(value);
              const text = frame ? frame.text : value;
              if (text) reply(text);
              return !!text;
            }}
          />
        </>
      )}
      <Notice busy={busy} msg={msg} />
      <button
        className="plain restart"
        disabled={!!busy}
        onClick={() =>
          run("Discarding", async () => {
            onChange(await dropRequest(s));
            onClose();
          })
        }
      >
        Discard this request
      </button>
      {!outdated && (
        <p className="note under">
          Discarding forgets it here. A guardian who already has a copy can
          still sign it until another change is made.
        </p>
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
              disabled={off || (!!s.request && kind !== "refund")}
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
