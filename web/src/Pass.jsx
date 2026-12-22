import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  ClockAlert,
  LoaderCircle,
  Share2,
  ShieldCheck,
  TicketX,
  WifiOff,
} from "lucide-react";
import { onActivity, stroops } from "./ledger";
import { approveBill, remember, reserved, useCollected } from "./approvals";
import { Approved, OpenBill, Outstanding } from "./Bills";
import { locale, phrase, say } from "./i18n";
import {
  cancelPass,
  openPass,
  passPolicy,
  passState,
  payWithPass,
  restorePass,
  sharePass,
} from "./spending";
import { passLink, readPass } from "./roster";
import {
  Bill,
  CopyButton,
  History,
  Notice,
  Qr,
  Ticket,
  cash,
  confirmed,
  explain,
  figure,
  openShops,
  shopName,
  useOnline,
} from "./ui";

const states = {
  cancelled: phrase("This pass was cancelled by the household."),
  expired: phrase("This pass has expired."),
  "used up": phrase("This pass has been used up."),
};
const until = (seconds) =>
  new Date(seconds * 1000).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function SharedPass({ s, shops, pass, busy, onCancel }) {
  const [policy, setPolicy] = useState(),
    [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () =>
      passPolicy(s.owner, pass.key)
        .then((p) => active && setPolicy(p))
        .catch(() => {});
    load();
    const stop = onActivity(s.program, load);
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      stop();
      clearInterval(timer);
    };
  }, [pass.key, s.log.length]);
  const link = passLink({ ...s, seed: pass.seed, grant: pass.grant });
  const live = policy?.state === "active";
  return (
    <div className="shared">
      <div className="between">
        <div>
          <b>{policy ? shopName(policy.shop, shops) : say("Spending pass")}</b>
          <small>
            {policy
              ? say("{spent} of {limit} spent · purchases: {used} of {total}", {
                  spent: figure(policy.spent, s.asset),
                  limit: cash(policy.limit, s.asset),
                  used: policy.total - policy.uses,
                  total: policy.total,
                })
              : say("Reading Stellar Testnet…")}
          </small>
        </div>
        {policy && (
          <span className={"badge " + (live ? "on" : "off")}>
            {live
              ? say("Active")
              : say(
                  {
                    cancelled: phrase("Cancelled"),
                    expired: phrase("Expired"),
                    "used up": phrase("Used up"),
                  }[policy.state],
                )}
          </span>
        )}
      </div>
      {live && (
        <>
          {open && (
            <Qr text={link} label={say("QR code of the spending pass")} />
          )}
          <div className="actions">
            <button className="outline" onClick={() => setOpen(!open)}>
              {open ? say("Hide code") : say("Show code")}
            </button>
            <CopyButton
              className="outline"
              text={link}
              label={say("Copy pass link")}
              done={say("Link copied")}
            />
            <button
              className="outline danger"
              disabled={busy}
              onClick={() => onCancel(pass.key)}
            >
              {say("Cancel pass")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Household side: share, watch and cancel passes. */
export function Passes({ s, left, allowed, shops, onDone }) {
  const covered = openShops(allowed, shops);
  const [adding, setAdding] = useState(false),
    [shop, setShop] = useState(covered[0]?.address),
    [limit, setLimit] = useState(String(Math.round(left * 40) / 100)),
    [uses, setUses] = useState(2),
    [hours, setHours] = useState(24),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function run(text, job) {
    setMsg(null);
    setBusy(text);
    try {
      await job();
      setAdding(false);
      setMsg(confirmed(s.log.at(-1)));
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
      onDone(s);
    }
  }
  const choice = (label, value, set, options) => (
    <div className="field">
      <span>{label}</span>
      <div className="chips" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} aria-pressed={value === v} onClick={() => set(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <section className="panel context passes">
      <h3>
        <Share2 size={18} /> {say("Let someone shop for you")}
      </h3>
      <p className="note">
        {say(
          "Share a spending pass with a relative or carer. It pays one shop, within limits you set, and you can cancel it at any time.",
        )}
      </p>
      {(s.passes || []).map((pass) => (
        <SharedPass
          key={pass.key}
          s={s}
          shops={shops}
          pass={pass}
          busy={!!busy}
          onCancel={(key) =>
            run(phrase("Cancelling the pass"), () => cancelPass(s, key))
          }
        />
      ))}
      {!left ? null : !adding ? (
        <button
          className="outline"
          disabled={!!busy}
          onClick={() => setAdding(true)}
        >
          {say("Share a spending pass")}
        </button>
      ) : (
        <fieldset disabled={!!busy}>
          {choice(
            say("Which shop"),
            shop,
            setShop,
            covered.map((m) => [m.address, m.name]),
          )}
          <div className="field">
            <label htmlFor="limit">
              {say("Up to, in total ({asset})", { asset: s.asset })}
            </label>
            <input
              id="limit"
              value={limit}
              inputMode="decimal"
              onChange={(e) => setLimit(e.target.value.trim())}
            />
          </div>
          {choice(say("Purchases"), uses, setUses, [
            [1, "1"],
            [2, "2"],
            [5, "5"],
          ])}
          {choice(say("Works for"), hours, setHours, [
            [24, say("24 hours")],
            [168, say("7 days")],
          ])}
          <button
            className="primary wide"
            onClick={() =>
              run(phrase("Creating the pass"), async () => {
                if (Number(stroops(limit)) > Math.round(left * 1e7))
                  throw Error(
                    say("Only {amount} is left.", {
                      amount: cash(left, s.asset),
                    }),
                  );
                await sharePass(s, { shop, limit, uses, hours });
              })
            }
          >
            {say("Create pass")}
          </button>
        </fieldset>
      )}
      <Notice busy={busy} msg={msg} />
    </section>
  );
}

/** Helper side: pay with a pass someone shared. */
export default function Pass({ saved }) {
  const online = useOnline();
  const [s, setS] = useState(null),
    [state, setState] = useState(),
    [bill, setBill] = useState(null),
    [approval, setApproval] = useState(null),
    [amount, setAmount] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  useEffect(() => {
    let active = true,
      stop;
    (async () => {
      const session = saved
        ? await restorePass(saved)
        : await openPass(readPass(location.hash));
      if (!session)
        throw Error(phrase("This pass is not saved here. Open its link."));
      // The pass key should not stay in the address bar or history.
      window.history.replaceState(null, "", "/?pass=" + session.key);
      const load = async () => {
        const next = await remember(session, () => passState(session));
        if (active) setState(next);
      };
      await load();
      if (!active) return;
      setS(session);
      stop = onActivity(session.program, () => load().catch(() => {}));
    })().catch((e) => active && setError(e.message));
    return () => {
      active = false;
      stop?.();
    };
  }, []);
  useCollected(s?.approvals, busy, () =>
    remember(s, () => passState(s))
      .then(setState)
      .catch(() => {}),
  );
  if (error)
    return (
      <section className="household panel stop">
        <TicketX size={30} />
        <h1>{say("We can’t open this pass.")}</h1>
        <p role="alert">{say(error)}</p>
      </section>
    );
  if (!s || !state)
    return (
      <section className="household panel stop">
        <LoaderCircle size={30} className="spin" />
        <h2>{say("Checking the pass")}</h2>
        <p role="status">{say("Reading its limits from Stellar Testnet…")}</p>
      </section>
    );
  const { asset } = state;
  // Approvals no shop has collected yet count as spent.
  const usable = Math.max(
    0,
    Math.round(
      (Math.min(state.limit - state.spent, state.left) - reserved(s)) * 1e7,
    ) / 1e7,
  );
  const uses = state.uses - (s.approvals?.length || 0);
  const live = state.state === "active" && usable > 0 && uses > 0;
  const short = bill && usable < bill.amount;
  async function pay(offline) {
    setMsg(null);
    setBusy(phrase("Preparing"));
    try {
      if (offline) setApproval(await approveBill(s, bill));
      else {
        await payWithPass(
          s,
          state.shop,
          bill ? String(bill.amount) : amount,
          setBusy,
          bill?.reference,
        );
        setMsg(confirmed(s.log.at(-1)));
      }
      setAmount("");
      setBill(null);
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setState(await remember(s, () => passState(s)).catch(() => state));
      setBusy("");
    }
  }
  if (approval)
    return (
      <div className="household">
        <section className="panel">
          <Approved
            approval={approval}
            asset={asset}
            onDone={() => setApproval(null)}
          />
        </section>
      </div>
    );
  return (
    <div className="household">
      <Ticket
        title={state.name.toUpperCase()}
        status={live ? say("Pass active") : say("Not usable")}
        amount={live ? usable : 0}
        asset={asset}
        caption={say("You can pay")}
        purpose={state.shopName || say("One shop")}
      />
      <section className="panel">
        <h1>{live ? say("Shop for someone.") : say("This pass has ended.")}</h1>
        <p>
          {live
            ? say(
                "Purchases left: {uses}, until {time}. The household can cancel this pass at any time.",
                { uses, time: until(state.expires) },
              )
            : state.state === "active"
              ? uses > 0
                ? say("There is no money left to spend with it.")
                : say(states["used up"])
              : say(states[state.state]) +
                " " +
                say("Ask the household for a new one if you still need it.")}
        </p>
        {live && bill ? (
          <>
            <Bill bill={bill} asset={asset} />
            {short && (
              <p role="alert">
                {say(
                  "This pass can pay {amount} at most. Ask the shop to lower the bill.",
                  { amount: cash(usable, asset) },
                )}
              </p>
            )}
            <button
              className="primary wide"
              disabled={!!busy || short || (!online && !s.grant)}
              onClick={() => pay(!online)}
            >
              {say("Approve {amount}", { amount: cash(bill.amount, asset) })}
            </button>
            {online && s.grant && !busy && !short && (
              <button className="outline wide" onClick={() => pay(true)}>
                <WifiOff size={17} />
                {say("The shop has no connection")}
              </button>
            )}
            {!busy && (
              <button className="plain restart" onClick={() => setBill(null)}>
                {say("Not now")}
              </button>
            )}
          </>
        ) : live && !online ? (
          <p className="note">
            {s.grant
              ? say(
                  "You have no connection. Scan the shop’s code below to approve its bill.",
                )
              : say(
                  "You have no connection, and this older pass needs one. Ask the household for a new pass.",
                )}
          </p>
        ) : (
          live && (
            <>
              <label htmlFor="amount">{state.shopName}</label>
              <div className="amount">
                {asset === "USDC" && "$"}
                <input
                  id="amount"
                  aria-label={say("Payment amount")}
                  value={amount}
                  disabled={!!busy}
                  inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value.trim())}
                />
                {asset}
              </div>
              <button
                className="primary wide"
                disabled={!!busy || !amount}
                onClick={() => pay(false)}
              >
                {say("Pay {amount}", { amount: cash(amount || "0", asset) })}{" "}
                <ArrowRight size={18} />
              </button>
            </>
          )
        )}
        <Notice busy={busy} msg={msg} />
      </section>
      {live && !bill && (
        <OpenBill
          program={s.program}
          shops={state.shops}
          only={state.shop}
          busy={!!busy}
          onBill={(next) => {
            setBill(next);
            setMsg(null);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
      <Outstanding s={s} onShow={setApproval} />
      <section className="panel context">
        <h3>
          {live ? <ShieldCheck size={18} /> : <ClockAlert size={18} />}{" "}
          {say("How this pass is limited")}
        </h3>
        <p className="note">
          {say(
            "The household’s own account on Stellar enforces the shop, the amount, the number of purchases and the deadline. This page cannot go past them.",
          )}
        </p>
        {s.log.length > 0 && <History log={s.log} />}
      </section>
    </div>
  );
}
