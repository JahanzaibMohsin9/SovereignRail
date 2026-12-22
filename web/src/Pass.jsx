import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  ClockAlert,
  LoaderCircle,
  Share2,
  ShieldCheck,
  TicketX,
} from "lucide-react";
import { merchants, onActivity, stroops } from "./ledger";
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
  CopyButton,
  History,
  Notice,
  Qr,
  Ticket,
  cash,
  confirmed,
  explain,
  figure,
  plural,
} from "./ui";

const until = (seconds) =>
  new Date(seconds * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function SharedPass({ s, pass, busy, onCancel }) {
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
  const link = passLink({ ...s, seed: pass.seed });
  const live = policy?.state === "active";
  return (
    <div className="shared">
      <div className="between">
        <div>
          <b>{policy ? merchants[policy.shop]?.name : "Spending pass"}</b>
          <small>
            {policy
              ? `${figure(policy.spent, s.asset)} of ${cash(policy.limit, s.asset)} spent · ${policy.total - policy.uses} of ${plural(policy.total, "purchase")}`
              : "Reading Stellar Testnet…"}
          </small>
        </div>
        {policy && (
          <span className={"badge " + (live ? "on" : "off")}>
            {live ? "Active" : policy.state}
          </span>
        )}
      </div>
      {live && (
        <>
          {open && <Qr text={link} label="QR code of the spending pass" />}
          <div className="actions">
            <button className="outline" onClick={() => setOpen(!open)}>
              {open ? "Hide code" : "Show code"}
            </button>
            <CopyButton
              className="outline"
              text={link}
              label="Copy pass link"
              done="Link copied"
            />
            <button
              className="outline danger"
              disabled={busy}
              onClick={() => onCancel(pass.key)}
            >
              Cancel pass
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Household side: share, watch and cancel passes. */
export function Passes({ s, left, allowed, onDone }) {
  const covered = merchants
    .map((m, i) => [m, i])
    .filter(([m]) => m.category & allowed);
  const [adding, setAdding] = useState(false),
    [shop, setShop] = useState(covered[0]?.[1]),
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
        <Share2 size={18} /> Let someone shop for you
      </h3>
      <p className="note">
        Share a spending pass with a relative or carer. It pays one shop, within
        limits you set, and you can cancel it at any time.
      </p>
      {(s.passes || []).map((pass) => (
        <SharedPass
          key={pass.key}
          s={s}
          pass={pass}
          busy={!!busy}
          onCancel={(key) =>
            run("Cancelling the pass", () => cancelPass(s, key))
          }
        />
      ))}
      {!left ? null : !adding ? (
        <button
          className="outline"
          disabled={!!busy}
          onClick={() => setAdding(true)}
        >
          Share a spending pass
        </button>
      ) : (
        <fieldset disabled={!!busy}>
          {choice(
            "Which shop",
            shop,
            setShop,
            covered.map(([m, i]) => [i, m.name]),
          )}
          <div className="field">
            <label htmlFor="limit">Up to, in total ({s.asset})</label>
            <input
              id="limit"
              value={limit}
              inputMode="decimal"
              onChange={(e) => setLimit(e.target.value.trim())}
            />
          </div>
          {choice("Purchases", uses, setUses, [
            [1, "1"],
            [2, "2"],
            [5, "5"],
          ])}
          {choice("Works for", hours, setHours, [
            [24, "24 hours"],
            [168, "7 days"],
          ])}
          <button
            className="primary wide"
            onClick={() =>
              run("Creating the pass", async () => {
                if (Number(stroops(limit)) > Math.round(left * 1e7))
                  throw Error(`Only ${cash(left, s.asset)} is left.`);
                await sharePass(s, { shop, limit, uses, hours });
              })
            }
          >
            Create pass
          </button>
        </fieldset>
      )}
      <Notice busy={busy} msg={msg} />
    </section>
  );
}

/** Helper side: pay with a pass someone shared. */
export default function Pass({ saved }) {
  const [s, setS] = useState(null),
    [state, setState] = useState(),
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
      if (!session) throw Error("This pass is not saved here. Open its link.");
      // The pass key should not stay in the address bar or history.
      window.history.replaceState(null, "", "/?pass=" + session.key);
      const load = async () => {
        const next = await passState(session);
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
  if (error)
    return (
      <section className="household panel stop">
        <TicketX size={30} />
        <h1>We can’t open this pass.</h1>
        <p role="alert">{error}</p>
      </section>
    );
  if (!s || !state)
    return (
      <section className="household panel stop">
        <LoaderCircle size={30} className="spin" />
        <h2>Checking the pass</h2>
        <p role="status">Reading its limits from Stellar Testnet…</p>
      </section>
    );
  const { asset } = state;
  const usable = Math.min(
    Math.round((state.limit - state.spent) * 1e7) / 1e7,
    state.left,
  );
  const live = state.state === "active" && usable > 0;
  async function pay() {
    setMsg(null);
    setBusy("Preparing");
    try {
      await payWithPass(s, state.shop, amount, setBusy);
      setMsg(confirmed(s.log.at(-1)));
      setAmount("");
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setState(await passState(s).catch(() => state));
      setBusy("");
    }
  }
  return (
    <div className="household">
      <Ticket
        title={state.name.toUpperCase()}
        status={live ? "Pass active" : "Not usable"}
        amount={live ? usable : 0}
        asset={asset}
        caption="You can pay"
        purpose={merchants[state.shop]?.name || "One shop"}
      />
      <section className="panel">
        <h1>{live ? "Shop for someone." : "This pass has ended."}</h1>
        <p>
          {live
            ? `${plural(state.uses, "purchase")} left, until ${until(state.expires)}. The household can cancel this pass at any time.`
            : state.state === "active"
              ? "The voucher behind it has no money left."
              : `It is ${state.state}. Ask the household for a new one if you still need it.`}
        </p>
        {live && (
          <>
            <label htmlFor="amount">{merchants[state.shop]?.name}</label>
            <div className="amount">
              {asset === "USDC" && "$"}
              <input
                id="amount"
                aria-label="Payment amount"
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
              onClick={pay}
            >
              Pay {cash(amount || "0", asset)} <ArrowRight size={18} />
            </button>
          </>
        )}
        <Notice busy={busy} msg={msg} />
      </section>
      <section className="panel context">
        <h3>
          {live ? <ShieldCheck size={18} /> : <ClockAlert size={18} />} How this
          pass is limited
        </h3>
        <p className="note">
          The household’s own account on Stellar enforces the shop, the amount,
          the number of purchases and the deadline. This page cannot go past
          them.
        </p>
        {s.log.length > 0 && <History log={s.log} />}
      </section>
    </div>
  );
}
