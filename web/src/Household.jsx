import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  EyeOff,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  RotateCw,
  ShieldCheck,
  TicketX,
} from "lucide-react";
import {
  acceptClaim,
  balance,
  claimDue,
  merchants,
  nextRound,
  openClaim,
  pay,
  receipt,
  redeemClaim,
  restoreVoucher,
  snapshot,
} from "./ledger";
import { Passes } from "./Pass";
import { readClaim } from "./roster";
import {
  Approval,
  Checkout,
  History,
  Notice,
  Stages,
  Ticket,
  cash,
  confirmed,
  day,
  explain,
  firstShop,
  policy,
  sentence,
} from "./ui";

const problems = {
  used: [
    "This card was already used.",
    "Each card works once. If you did not claim it, contact the agency that gave you the card.",
  ],
  cancelled: [
    "This card was cancelled.",
    "The agency cancelled it because it was reported lost. Ask them for your new card.",
  ],
  paused: [
    "Claims are paused.",
    "The agency has paused this program. Keep your card and try again later.",
  ],
  closed: [
    "Claims have closed.",
    "The claim period for this program has ended. Contact the agency for help.",
  ],
  empty: [
    "This pool is empty.",
    "Every funded voucher has been claimed. Contact the agency for help.",
  ],
};
const stages = [
  ["Funding a separate", "Preparing your voucher"],
  ["Deploying", "Creating your private account"],
  ["Proving", "Proving you are eligible"],
  ["Verifying", "Claiming on Stellar"],
];
const hasClaimed = (s) => !!s?.log.some((t) => /claim$/i.test(t.label));

export default function Household({ saved }) {
  const [offer, setOffer] = useState(),
    [s, setS] = useState(null),
    [error, setError] = useState(""),
    [passkey, setPasskey] = useState(false),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [left, setLeft] = useState(null),
    [round, setRound] = useState(0),
    [shop, setShop] = useState(0),
    [amount, setAmount] = useState("");
  async function sync(session) {
    // The balance is read first, so a new step never appears without its amount.
    const [money, found] = hasClaimed(session)
      ? await Promise.all([
          balance(session).catch(() => null),
          receipt(session.program).catch(() => null),
        ])
      : [];
    setS(snapshot(session));
    setLeft(money ?? null);
    if (found) setRound(Number(found.epoch));
  }
  // Once the session is saved, the address no longer needs the credential.
  const settle = (session) =>
    window.history.replaceState(
      null,
      "",
      `/?voucher=${session.program}-${session.index}`,
    );
  function prefill(session) {
    setShop(firstShop(session.allowed));
    setAmount(String(Math.round(session.denomination * 0.4) / 1e7));
  }
  // A second card opened in this tab changes only the part after #.
  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener("hashchange", reload);
    return () => window.removeEventListener("hashchange", reload);
  }, []);
  useEffect(() => {
    (async () => {
      const link = saved ? null : readClaim(location.hash);
      const [program, index] = saved
        ? saved.split("-").map(Number)
        : [link.program, link.index];
      let session = await restoreVoucher(program, index);
      if (session) {
        // The same card opens a new round for a voucher that is saved here.
        const found =
          link && !session.pending && (await openClaim(link).catch(() => null));
        if (found && !found.problem && found.session.epoch > session.epoch)
          session = await nextRound(session, found.session);
        settle(session);
        setPasskey(!!session.identity.id);
        prefill(session);
        await sync(session);
      } else if (link) {
        const found = await openClaim(link);
        prefill(found.session);
        setOffer(found);
      } else
        throw Error("This voucher is not saved here. Open your card again.");
    })().catch((e) => setError(e.message));
  }, []);
  async function run(action) {
    if (busy) return;
    setMsg(null);
    setBusy(action === "pay" ? "Checking the rules and paying" : "Preparing");
    // Work on a copy. The screen changes once Stellar has confirmed the step.
    let current = snapshot(s);
    try {
      if (action === "claim") {
        current ||= await acceptClaim(offer.session, passkey);
        settle(current);
        setS(snapshot(current));
        await redeemClaim(current, setBusy);
      } else await pay(current, merchants[shop].address, amount);
      await sync(current);
      setMsg(confirmed(current.log.at(-1)));
    } catch (e) {
      if (current) await sync(current);
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  const v = s || offer?.session;
  if (error && !v)
    return (
      <section className="household panel stop">
        <TicketX size={30} />
        <h1>We can’t open this card.</h1>
        <p role="alert">{error}</p>
        <button className="outline" onClick={() => location.reload()}>
          Try again
        </button>
      </section>
    );
  if (!v)
    return (
      <section className="household panel stop">
        <LoaderCircle size={30} className="spin" />
        <h2>Checking your card</h2>
        <p role="status">Reading the program from Stellar Testnet…</p>
      </section>
    );
  const again = hasClaimed(s) && claimDue(s);
  const done = hasClaimed(s) && !again;
  const problem = !s && problems[offer.problem];
  const purpose = sentence(policy(v.allowed));
  return (
    <div className="household">
      <Ticket
        title={v.name.toUpperCase()}
        status={done ? "Yours" : problem ? "Unavailable" : "Ready to claim"}
        amount={done ? (left ?? "—") : v.denomination / 1e7}
        asset={v.asset}
        caption={done ? "Left to spend on" : "Spend on"}
        purpose={purpose}
      />
      <section className="panel">
        {problem ? (
          <>
            <h1>{problem[0]}</h1>
            <p>{problem[1]}</p>
            {offer.problem === "used" && (
              <a className="outline inline" href={"/?assist" + location.hash}>
                Did staff scan it for you? Check its balance
              </a>
            )}
          </>
        ) : !done ? (
          <>
            <h1>
              {again ? `Round ${s.epoch} is open.` : "Your voucher is ready."}
            </h1>
            <p>
              Claim it on this device, then pay at any approved shop. Claims
              close {day(v.expires)}.
            </p>
            {busy ? (
              <Stages list={stages} busy={busy} />
            ) : (
              <>
                {!s && (
                  <fieldset>
                    <b>How should this device approve payments?</b>
                    <Approval passkey={passkey} onChange={setPasskey} />
                  </fieldset>
                )}
                <button className="primary wide" onClick={() => run("claim")}>
                  {again
                    ? `Claim round ${s.epoch}`
                    : s
                      ? "Continue claiming"
                      : "Claim privately"}
                  <ArrowRight size={18} />
                </button>
              </>
            )}
            <div className="info">
              <EyeOff />
              <div>
                <b>Your name is not published</b>
                <p>
                  This device proves you are on the list without saying who you
                  are. Shops and donors see a payment, not a name.
                </p>
              </div>
            </div>
            {!s && !busy && (
              <a className="handoff" href={"/?assist" + location.hash}>
                <span>
                  <b>Helping someone without a smartphone?</b>
                  <small>Pay a shop from their card instead.</small>
                </span>
                <ArrowRight size={18} />
              </a>
            )}
          </>
        ) : (
          <>
            <h1>{left === 0 ? "All spent." : "Spend your voucher."}</h1>
            {round > s.epoch && (
              <div className="info">
                <RotateCw />
                <div>
                  <b>Round {round} is open</b>
                  <p>Scan your card again to claim your next voucher.</p>
                </div>
              </div>
            )}
            <p>
              {left === 0
                ? "Your voucher has been used in full."
                : `Choose a shop. This program covers ${purpose.toLowerCase()}.`}
            </p>
            {left !== 0 && (
              <>
                <fieldset disabled={!!busy}>
                  <Checkout
                    allowed={v.allowed}
                    shop={shop}
                    onShop={(i) => {
                      setShop(i);
                      setMsg(null);
                    }}
                    amount={amount}
                    onAmount={setAmount}
                    asset={v.asset}
                  />
                </fieldset>
                <button
                  className="primary wide"
                  disabled={!!busy}
                  onClick={() => run("pay")}
                >
                  {passkey ? <Fingerprint size={18} /> : <KeyRound size={17} />}
                  Pay {cash(amount || "0", v.asset)}
                </button>
              </>
            )}
          </>
        )}
        <Notice busy={done ? busy : ""} msg={msg} />
      </section>
      {done && left !== null && (
        <Passes s={s} left={left} allowed={v.allowed} onDone={sync} />
      )}
      {done && (
        <section className="panel context">
          <h3>
            <ShieldCheck size={18} /> What the public can see
          </h3>
          <div className="row">
            <span>Your anonymous code</span>
            <code>{v.marker.slice(0, 10)}…</code>
          </div>
          <div className="row">
            <span>Your name</span>
            <b>Not published</b>
          </div>
          <History log={s.log} />
          <p className="note">
            Your voucher is saved in this browser. Clearing its data removes
            access.
          </p>
        </section>
      )}
    </div>
  );
}
