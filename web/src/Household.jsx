import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  EyeOff,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  RotateCw,
  ShieldCheck,
  TicketX,
  WifiOff,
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
import { checkBill, vouchersFor } from "./till";
import { approveBill, remember, reserved, useCollected } from "./approvals";
import { ownSeed } from "./enrollment";
import { Approved, OpenBill, Outstanding } from "./Bills";
import { phrase, say } from "./i18n";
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
  clockTime,
  explain,
  firstShop,
  policy,
  sentence,
  useOnline,
} from "./ui";

const problems = {
  used: [
    phrase("This card was already used."),
    phrase(
      "Each card works once. If you did not claim it, contact the agency that gave you the card.",
    ),
  ],
  cancelled: [
    phrase("This card was cancelled."),
    phrase(
      "The agency cancelled it because it was reported lost. Ask them for your new card.",
    ),
  ],
  paused: [
    phrase("Claims are paused."),
    phrase(
      "The agency has paused this program. Keep your card and try again later.",
    ),
  ],
  closed: [
    phrase("Claims have closed."),
    phrase(
      "The claim period for this program has ended. Contact the agency for help.",
    ),
  ],
  empty: [
    phrase("This pool is empty."),
    phrase(
      "Every funded voucher has been claimed. Contact the agency for help.",
    ),
  ],
};
const stages = [
  ["Funding a separate", phrase("Preparing your voucher")],
  ["Deploying", phrase("Creating your private account")],
  ["Proving", phrase("Proving you are eligible")],
  ["Verifying", phrase("Claiming on Stellar")],
];
const round7 = (n) => Math.max(0, Math.round(n * 1e7) / 1e7);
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
    [approval, setApproval] = useState(null),
    [stale, setStale] = useState(0),
    [shop, setShop] = useState(),
    [amount, setAmount] = useState("");
  const online = useOnline();
  async function sync(session) {
    // The balance is read first, so a new step never appears without its amount.
    const view =
      hasClaimed(session) &&
      (await remember(session, async () => {
        const [money, { epoch }, list] = await Promise.all([
          balance(session),
          receipt(session.program),
          getShops(session.program),
        ]);
        return { money, round: Number(epoch), shops: list };
      }).catch(() => null));
    if (view) {
      setShops(view.shops);
      setShop((now) => now || firstShop(session.allowed, view.shops));
      setRound(view.round);
    }
    setStale(view?.stale ? view.clock.time : 0);
    setS(snapshot(session));
    setLeft(view ? round7(view.money - reserved(session)) : null);
  }
  // A step waits for this, so an older copy is never saved over a newer one.
  const refreshing = useRef();
  const refresh = () => (refreshing.current = sync(snapshot(s)));
  // Money set aside offline settles while this page is away. Read it again.
  useEffect(() => {
    if (online && s && !busy) refresh();
  }, [online]);
  useCollected(s?.approvals, busy, refresh);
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
            phrase(
              "This phone holds no voucher for the shop’s program. Scan the bill with the phone that claimed it, or give the shop your printed card.",
            ),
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
          navigator.onLine &&
          link?.seed &&
          !session.pending &&
          (await openClaim(link).catch(() => null));
        if (found && !found.problem && found.session.epoch > session.epoch)
          session = await nextRound(session, found.session);
        settle(session);
        setPasskey(!!session.identity.id);
        prefill(session);
        await sync(session);
        if (asked) setBill(await checkBill(asked, session.view?.shops));
      } else if (link) {
        // A household that enrolled itself holds the secret its link leaves out.
        link.seed ||= await ownSeed(link);
        const found = await openClaim(link);
        prefill(found.session);
        setOffer(found);
      } else
        throw Error(
          phrase("This voucher is not saved here. Open your card again."),
        );
    })().catch((e) => {
      setError(e.message);
      if (paying) setMsg({ kind: "error", text: say(e.message) });
    });
  }, []);
  async function run(action) {
    if (busy) return;
    setMsg(null);
    setBusy(
      action === "claim"
        ? phrase("Preparing")
        : action === "pay"
          ? phrase("Checking the rules and paying")
          : phrase("Approving on this device"),
    );
    // Work on a copy. The screen changes once Stellar has confirmed the step.
    await refreshing.current;
    let current = snapshot(s);
    try {
      if (action === "claim") {
        current ||= await acceptClaim(offer.session, passkey);
        settle(current);
        setS(snapshot(current));
        await redeemClaim(current, setBusy);
      } else if (action === "approve") {
        setApproval(await approveBill(current, bill));
        setBill(null);
        // The balance drops at once. Nothing here waits for a connection.
        setS(snapshot(current));
        setLeft(round7(current.view.money - reserved(current)));
        return;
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
        <h1>{say("We can’t open this card.")}</h1>
        <p role="alert">{say(error)}</p>
        <button className="outline" onClick={() => location.reload()}>
          {say("Try again")}
        </button>
      </section>
    );
  if (!v)
    return (
      <section className="household panel stop">
        <LoaderCircle size={30} className="spin" />
        <h2>{say("Checking your card")}</h2>
        <p role="status">{say("Reading the program from Stellar Testnet…")}</p>
      </section>
    );
  const again = hasClaimed(s) && claimDue(s);
  const done = hasClaimed(s) && !again;
  const problem = !s && problems[offer.problem];
  const purpose = sentence(policy(v.allowed));
  const Key = s?.identity.id ? Fingerprint : KeyRound;
  const short = left !== null && bill && left < bill.amount;
  return (
    <div className="household">
      <Ticket
        title={v.name.toUpperCase()}
        status={say(
          done
            ? phrase("Yours")
            : problem
              ? phrase("Unavailable")
              : phrase("Ready to claim"),
        )}
        amount={done ? (left ?? "—") : v.denomination / 1e7}
        asset={v.asset}
        caption={done ? say("Left to spend on") : say("Spend on")}
        purpose={purpose}
      />
      <section className="panel">
        {problem ? (
          <>
            <h1>{say(problem[0])}</h1>
            <p>{say(problem[1])}</p>
            {offer.problem === "used" && (
              <a className="outline inline" href={"/?assist" + location.hash}>
                {say("Did staff scan it for you? Check its balance")}
              </a>
            )}
          </>
        ) : !done ? (
          <>
            <h1>
              {again
                ? say("Round {round} is open.", { round: s.epoch })
                : say("Your voucher is ready.")}
            </h1>
            <p>
              {say(
                "Claim it on this device, then pay at any approved shop. Claims close {day}.",
                { day: day(v.expires) },
              )}
            </p>
            {busy ? (
              <Stages list={stages} busy={busy} />
            ) : (
              <>
                {!s && (
                  <fieldset>
                    <b>{say("How should this device approve payments?")}</b>
                    <Approval passkey={passkey} onChange={setPasskey} />
                  </fieldset>
                )}
                <button
                  className="primary wide"
                  disabled={!online}
                  onClick={() => run("claim")}
                >
                  {again
                    ? say("Claim round {round}", { round: s.epoch })
                    : s
                      ? say("Continue claiming")
                      : say("Claim privately")}
                  <ArrowRight size={18} />
                </button>
              </>
            )}
            <div className="info">
              <EyeOff />
              <div>
                <b>{say("Your name is not published")}</b>
                <p>
                  {say(
                    "This device proves you are on the list without saying who you are. Shops and donors see a payment, not a name.",
                  )}
                </p>
              </div>
            </div>
            {!s && !busy && readClaim(location.hash).seed && (
              <a className="handoff" href={"/?assist" + location.hash}>
                <span>
                  <b>{say("Helping someone without a smartphone?")}</b>
                  <small>{say("Pay a shop from their card instead.")}</small>
                </span>
                <ArrowRight size={18} />
              </a>
            )}
          </>
        ) : approval ? (
          <Approved
            approval={approval}
            asset={v.asset}
            onDone={() => setApproval(null)}
          />
        ) : bill ? (
          <>
            <h1>{say("Pay this bill?")}</h1>
            <Bill bill={bill} asset={v.asset} />
            {short && (
              <p role="alert">
                {say(
                  "Your voucher has {amount} left. Ask the shop to lower the bill.",
                  { amount: cash(left, v.asset) },
                )}
              </p>
            )}
            {!online && (
              <p className="note">
                {say(
                  "You have no connection. You can still approve this bill, and the shop collects the money later.",
                )}
              </p>
            )}
            <button
              className="primary wide"
              disabled={!!busy || left === null || short}
              onClick={() => run(online ? "pay" : "approve")}
            >
              <Key size={18} />
              {say("Approve {amount}", { amount: cash(bill.amount, v.asset) })}
            </button>
            {online && !busy && !short && (
              <button className="outline wide" onClick={() => run("approve")}>
                <WifiOff size={17} />
                {say("The shop has no connection")}
              </button>
            )}
            {!busy && (
              <button
                className="plain restart"
                onClick={() => {
                  setBill(null);
                  setMsg(null);
                }}
              >
                {say("Not now")}
              </button>
            )}
          </>
        ) : (
          <>
            <h1>
              {left === 0 ? say("All spent.") : say("Spend your voucher.")}
            </h1>
            {round > s.epoch && (
              <div className="info">
                <RotateCw />
                <div>
                  <b>{say("Round {round} is open", { round })}</b>
                  <p>
                    {say("Scan your card again to claim your next voucher.")}
                  </p>
                </div>
              </div>
            )}
            <p>
              {left === 0
                ? say("Your voucher has been used in full.")
                : online
                  ? say("Choose a shop. This program covers {purpose}.", {
                      purpose: purpose.toLowerCase(),
                    })
                  : say(
                      "You have no connection. Scan the shop’s code below to approve its bill.",
                    )}
              {!!stale && (
                <small>
                  {say("Balance from {time}.", { time: clockTime(stale) })}
                </small>
              )}
            </p>
            {left !== 0 && shops && online && (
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
                  <Key size={18} />
                  {say("Pay {amount}", {
                    amount: cash(amount || "0", v.asset),
                  })}
                </button>
              </>
            )}
          </>
        )}
        <Notice busy={done ? busy : ""} msg={msg} />
      </section>
      {done && !!left && !bill && !approval && (
        <OpenBill
          program={v.program}
          shops={shops}
          busy={!!busy}
          onBill={(next) => {
            setBill(next);
            setMsg(null);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
      {done && !approval && <Outstanding s={s} onShow={setApproval} />}
      {done && left !== null && shops && online && !bill && !approval && (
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
            <ShieldCheck size={18} /> {say("What the public can see")}
          </h3>
          <div className="row">
            <span>{say("Your anonymous code")}</span>
            <code>{v.marker.slice(0, 10)}…</code>
          </div>
          <div className="row">
            <span>{say("Your name")}</span>
            <b>{say("Not published")}</b>
          </div>
          <History log={s.log} />
          <p className="note">
            {say(
              "Your voucher is saved in this browser. Clearing its data removes access.",
            )}
          </p>
        </section>
      )}
    </div>
  );
}
