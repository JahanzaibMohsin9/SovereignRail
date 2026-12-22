import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  EyeOff,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  ReceiptText,
  RotateCw,
  ShieldCheck,
  TicketX,
} from "lucide-react";
import {
  acceptClaim,
  balance,
  claimDue,
  getShops,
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
import { readBill } from "./packet";
import { checkBill, findBill, vouchersFor } from "./till";
import { ownSeed } from "./enrollment";
import { ReadCode } from "./Scanner";
import {
  Approval,
  Bill,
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
/** Find a bill by the shop's QR code or by the six digits on its till. */
function OpenBill({ program, busy, onBill }) {
  const [error, setError] = useState(""),
    [looking, setLooking] = useState(false);
  async function open(find) {
    setError("");
    setLooking(true);
    try {
      const bill = await find();
      if (bill.program !== program)
        throw Error("This bill is for a different program.");
      onBill(await checkBill(bill));
    } catch (e) {
      setError(e.message);
    } finally {
      setLooking(false);
    }
  }
  function read(value, typed) {
    const code = value.replace(/\s/g, "");
    if (typed && /^\d{6}$/.test(code)) {
      open(() => findBill(program, Number(code)));
      return true;
    }
    if (!value.includes("?pay#")) {
      setError("Enter the six digits on the till, or scan its code.");
      return false;
    }
    open(async () => readBill(value));
    return true;
  }
  return (
    <section className="panel context">
      <h3>
        <ReceiptText size={18} /> Does the shop show a bill?
      </h3>
      <p className="note">
        Scan it or type its six digits. The shop and amount fill in by
        themselves.
      </p>
      <ReadCode
        button="Scan the shop’s code"
        label="Six-digit till code"
        disabled={busy || looking}
        onRead={read}
      />
      {looking && (
        <p className="note" role="status">
          Looking up the bill…
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

const hasClaimed = (s) => !!s?.log.some((t) => /claim$/i.test(t.label));

export default function Household({ saved, paying }) {
  const [offer, setOffer] = useState(),
    [s, setS] = useState(null),
    [error, setError] = useState(""),
    [passkey, setPasskey] = useState(false),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [left, setLeft] = useState(null),
    [round, setRound] = useState(0),
    [shops, setShops] = useState(),
    [bill, setBill] = useState(null),
    [shop, setShop] = useState(),
    [amount, setAmount] = useState("");
  async function sync(session) {
    // The balance is read first, so a new step never appears without its amount.
    const [money, found, list] = hasClaimed(session)
      ? await Promise.all([
          balance(session).catch(() => null),
          receipt(session.program).catch(() => null),
          getShops(session.program).catch(() => null),
        ])
      : [];
    if (list) {
      setShops(list);
      setShop((now) => now || firstShop(session.allowed, list));
    }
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
      const asked = paying ? readBill(location.hash) : null;
      if (asked) {
        // The shop's code opens this page, and the voucher is already here.
        [saved] = await vouchersFor(asked.program);
        if (!saved)
          throw Error(
            "This phone holds no voucher for the shop’s program. Scan the bill with the phone that claimed it, or give the shop your printed card.",
          );
      }
      const link = saved ? null : readClaim(location.hash);
      const [program, index] = saved
        ? saved.split("-").map(Number)
        : [link.program, link.index];
      let session = await restoreVoucher(program, index);
      if (session) {
        // The same card opens a new round for a voucher that is saved here.
        if (link && !link.seed) link.seed = await ownSeed(link).catch(() => "");
        const found =
          link?.seed &&
          !session.pending &&
          (await openClaim(link).catch(() => null));
        if (found && !found.problem && found.session.epoch > session.epoch)
          session = await nextRound(session, found.session);
        settle(session);
        setPasskey(!!session.identity.id);
        prefill(session);
        await sync(session);
        if (asked) setBill(await checkBill(asked));
      } else if (link) {
        // A household that enrolled itself holds the secret its link leaves out.
        link.seed ||= await ownSeed(link);
        const found = await openClaim(link);
        prefill(found.session);
        setOffer(found);
      } else
        throw Error("This voucher is not saved here. Open your card again.");
    })().catch((e) => {
      setError(e.message);
      if (paying) setMsg({ kind: "error", text: e.message });
    });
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
      } else if (bill) {
        await pay(current, bill.shop, bill.amount, bill.reference);
        setBill(null);
      } else await pay(current, shop, amount);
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
            {!s && !busy && readClaim(location.hash).seed && (
              <a className="handoff" href={"/?assist" + location.hash}>
                <span>
                  <b>Helping someone without a smartphone?</b>
                  <small>Pay a shop from their card instead.</small>
                </span>
                <ArrowRight size={18} />
              </a>
            )}
          </>
        ) : bill ? (
          <>
            <h1>Pay this bill?</h1>
            <Bill bill={bill} asset={v.asset} />
            {left !== null && left < bill.amount && (
              <p role="alert">
                Your voucher has {cash(left, v.asset)} left. Ask the shop to
                lower the bill.
              </p>
            )}
            <button
              className="primary wide"
              disabled={!!busy || left === null || left < bill.amount}
              onClick={() => run("pay")}
            >
              {s.identity.id ? (
                <Fingerprint size={18} />
              ) : (
                <KeyRound size={17} />
              )}
              Approve {cash(bill.amount, v.asset)}
            </button>
            {!busy && (
              <button
                className="plain restart"
                onClick={() => {
                  setBill(null);
                  setMsg(null);
                }}
              >
                Not now
              </button>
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
            {left !== 0 && shops && (
              <>
                <fieldset disabled={!!busy}>
                  <Checkout
                    allowed={v.allowed}
                    shops={shops}
                    shop={shop}
                    onShop={(next) => {
                      setShop(next);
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
      {done && !!left && !bill && (
        <OpenBill
          program={v.program}
          busy={!!busy}
          onBill={(next) => {
            setBill(next);
            setMsg(null);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
      {done && left !== null && shops && !bill && (
        <Passes
          s={s}
          left={left}
          allowed={v.allowed}
          shops={shops}
          onDone={sync}
        />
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
