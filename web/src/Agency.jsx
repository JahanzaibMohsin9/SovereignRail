import React, { useEffect, useState } from "react";
import {
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Globe2,
  Info,
  LockKeyhole,
} from "lucide-react";
import {
  beginAgency,
  canSwitchToXlm,
  forgetAgency,
  merchants,
  publish,
  restoreAgency,
  stroops,
  switchToXlm,
} from "./ledger";
import {
  Explain,
  Notice,
  Stages,
  Steps,
  Ticket,
  cash,
  confirmed,
  createStages,
  explain,
  plural,
  policy,
  sentence,
} from "./ui";
import { RestoreDialog } from "./Backup";
import Handout from "./Handout";
import Households from "./Households";

const steps = ["Set rules", "Add households", "Issue cards", "Hand out"];
// A new Testnet account starts with 10,000 XLM, which also buys the USDC.
const ceiling = { USDC: 4000, XLM: 9000 };
const usual = { USDC: "25", XLM: "50" };
const templates = {
  relief: {
    mode: 0,
    label: "Humanitarian relief",
    name: "Riverside flood relief",
    allowed: 3,
    covers: [
      [1, "Groceries"],
      [2, "Pharmacy"],
      [4, "Shelter"],
      [8, "Education"],
    ],
  },
  stipend: {
    mode: 1,
    label: "Organization stipend",
    name: "Team benefits",
    allowed: 48,
    covers: [
      [16, "Software"],
      [32, "Travel"],
      [64, "Wellness"],
    ],
  },
};
// Two minutes is long enough to claim once, then watch the rest be returned.
const period = (days) => (days ? days + " days" : "2 min test");
const hasShop = (bit) => merchants.some((m) => m.category & bit);

function total(amount, count) {
  try {
    return Number(stroops(amount) * BigInt(count)) / 1e7;
  } catch {
    return null;
  }
}

function Rules({ form, setForm, onNext }) {
  const set = (patch) => setForm({ ...form, ...patch });
  const { covers } = templates[form.template];
  const each = total(form.amount, 1);
  const amountOk = !!each && each <= ceiling[form.asset];
  const waiting = covers.filter(([bit]) => form.allowed & bit && !hasShop(bit));
  const missing = !form.name.trim()
    ? "Name the program to continue."
    : !amountOk
      ? `Enter an amount up to ${cash(ceiling[form.asset], form.asset)}.`
      : !form.allowed
        ? "Choose at least one kind of shop."
        : !hasShop(form.allowed)
          ? "Add a category that has a shop in this demo."
          : "";
  function choose(template) {
    const known = Object.values(templates).some((t) => t.name === form.name);
    set({
      template,
      allowed: templates[template].allowed,
      ...(known && { name: templates[template].name }),
    });
  }
  return (
    <>
      <div className="eyebrow">
        <Building2 size={16} /> AGENCY CONSOLE
      </div>
      <h1>
        Run a program. <em>Keep the list private.</em>
      </h1>
      <p>Donors can check every total without seeing who is on it.</p>
      <div className="field">
        <span id="kind">Kind of program</span>
        <div className="choice" role="group" aria-labelledby="kind">
          {Object.entries(templates).map(([key, t]) => (
            <button
              key={key}
              aria-pressed={form.template === key}
              onClick={() => choose(key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>
          Program name <small>Shown publicly</small>
        </span>
        <input
          value={form.name}
          maxLength={48}
          onChange={(e) => set({ name: e.target.value })}
          placeholder={templates[form.template].name}
        />
      </label>
      <div className="pair">
        <div className="field">
          <label htmlFor="each">Amount per voucher</label>
          <div className="money">
            {form.asset === "USDC" && <b>$</b>}
            <input
              id="each"
              value={form.amount}
              inputMode="decimal"
              aria-invalid={!amountOk}
              onChange={(e) => set({ amount: e.target.value.trim() })}
            />
          </div>
        </div>
        <div className="field">
          <span id="paid-in">Paid in</span>
          <div className="choice" role="group" aria-labelledby="paid-in">
            {["USDC", "XLM"].map((asset) => (
              <button
                key={asset}
                aria-pressed={form.asset === asset}
                onClick={() => set({ asset, amount: usual[asset] })}
              >
                {asset}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="note under">
        {form.asset === "USDC"
          ? "USDC is a digital dollar: 1 USDC is meant to equal $1. This demo uses test dollars."
          : "XLM is Stellar’s own currency. Setup is quicker because the free test faucet pays it out directly."}
      </p>
      <div className="field">
        <span id="covers">Vouchers can pay for</span>
        <div className="chips" role="group" aria-labelledby="covers">
          {covers.map(([bit, label]) => (
            <button
              key={bit}
              aria-pressed={!!(form.allowed & bit)}
              onClick={() => set({ allowed: form.allowed ^ bit })}
            >
              {!!(form.allowed & bit) && <Check size={15} />}
              {label}
            </button>
          ))}
        </div>
      </div>
      {waiting.length > 0 && (
        <p className="note under">
          No {sentence(waiting.map(([, label]) => label)).toLowerCase()} shop is
          registered in this demo yet, so that part of a voucher cannot be
          spent.
        </p>
      )}
      <div className="field">
        <span id="open-for">Claims stay open for</span>
        <div className="chips" role="group" aria-labelledby="open-for">
          {[0, 7, 30, 90].map((days) => (
            <button
              key={days}
              aria-pressed={form.days === days}
              onClick={() => set({ days })}
            >
              {period(days)}
            </button>
          ))}
        </div>
      </div>
      <div className="pager">
        {missing && (
          <p className="why" role="status">
            <Info size={16} /> {missing}
          </p>
        )}
        <button className="primary" disabled={!!missing} onClick={onNext}>
          Add households <ArrowRight size={18} />
        </button>
      </div>
    </>
  );
}

function Review({ form, count, s, busy, msg, onBack, onPublish, onXlm }) {
  const sum = cash(total(form.amount, count), form.asset);
  return (
    <>
      <div className="eyebrow">
        <Globe2 size={16} /> 03 / ISSUE CARDS
      </div>
      <h1>{busy ? "Creating vouchers." : "Ready to issue cards."}</h1>
      {busy ? (
        <Stages list={createStages(form.asset)} busy={busy} />
      ) : (
        <>
          <div className="split">
            <div>
              <h3>
                <Globe2 size={17} /> Everyone can see
              </h3>
              <ul>
                <li>Program name and spending rules</li>
                <li>{sum} of funding</li>
                <li>One-way privacy verification code (no names or IDs)</li>
              </ul>
            </div>
            <div>
              <h3>
                <LockKeyhole size={17} /> Stays in this browser
              </h3>
              <ul>
                <li>{plural(count, "household name")} and references</li>
                <li>Each household’s private voucher code</li>
              </ul>
            </div>
          </div>
          <Explain title="How does the verification code work?">
            <p>
              The browser mixes all the private voucher codes into one short
              code. A card can later prove it was included, but nobody can work
              backwards from the code to a card or a name.
            </p>
            <p>
              For developers: it is a 32-byte Poseidon Merkle root over BN254.
              Each claim is a Groth16 proof of membership, checked by the
              Soroban vault.
            </p>
          </Explain>
          <div className="info">
            <Info />
            <div>
              <b>What happens next</b>
              <p>
                In about a minute you can print or export the cards, save a
                backup and open the donor report.
              </p>
            </div>
          </div>
        </>
      )}
      <Notice msg={busy ? null : msg} />
      {!busy && msg && canSwitchToXlm(s) && (
        <button className="plain restart" onClick={onXlm}>
          Test dollars unavailable? Use test XLM instead
        </button>
      )}
      <div className="pager">
        {!s && !busy && (
          <button className="outline" onClick={onBack}>
            <ArrowLeft size={17} /> Back
          </button>
        )}
        <button className="primary" disabled={!!busy} onClick={onPublish}>
          {busy
            ? "Keep this tab open"
            : s
              ? "Continue creating vouchers"
              : "Fund & create vouchers"}
          {!busy && <ArrowRight size={18} />}
        </button>
      </div>
    </>
  );
}

const blank = {
  template: "relief",
  name: templates.relief.name,
  allowed: templates.relief.allowed,
  asset: "USDC",
  amount: usual.USDC,
  days: 30,
};
const formOf = (s) => ({
  template: s.mode ? "stipend" : "relief",
  name: s.name,
  asset: s.asset,
  amount: String(s.denomination / 1e7),
  allowed: s.allowed,
  days: s.days,
});
export default function Agency() {
  const [ready, setReady] = useState(false),
    [s, setS] = useState(null),
    [step, setStep] = useState(0),
    [form, setForm] = useState(blank),
    [list, setList] = useState([]),
    [imported, setImported] = useState(0),
    [busy, setBusy] = useState(""),
    [restoring, setRestoring] = useState(false),
    [msg, setMsg] = useState(null);
  const live = !!s?.log.some((t) => t.label === "Funding");
  function resume(saved) {
    setS(saved);
    setForm(formOf(saved));
    setList(saved.households);
    setStep(2);
  }
  useEffect(() => {
    restoreAgency()
      .then((saved) => saved && resume(saved))
      .catch((e) => setMsg({ kind: "error", text: e.message }))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step, live]);
  async function start(saved) {
    if (busy) return;
    setMsg(null);
    setBusy("Committing");
    let current = saved;
    try {
      current ||= await beginAgency({
        ...form,
        mode: templates[form.template].mode,
        name: form.name.trim(),
        households: list,
        checks: {
          imported,
          removed: imported - list.length,
          kept: list.filter((h) => h.reviewed).length,
        },
      });
      await publish(current, setBusy);
      setMsg(confirmed(current.log.at(-1)));
    } catch (e) {
      setMsg(explain(e));
    } finally {
      if (current) setS({ ...current, log: [...current.log] });
      setBusy("");
    }
  }
  async function useXlm() {
    const next = await switchToXlm(s);
    setForm(formOf(next));
    await start(next);
  }
  async function reset() {
    if (
      !confirm(
        "Start another program? This browser forgets the current household list and its cards. Save a backup first if you still need them. Cards already handed out keep working.",
      )
    )
      return;
    await forgetAgency();
    setS(null);
    setList([]);
    setForm(blank);
    setMsg(null);
    setStep(0);
  }
  if (!ready) return <p className="loading">Opening the agency console…</p>;
  if (live)
    return (
      <div className="agency">
        <Steps names={steps} step={3} />
        <Handout s={s} setS={setS} onReset={reset} />
      </div>
    );
  const count = list.length;
  const sum = total(form.amount, count);
  return (
    <div className="agency">
      <Steps names={steps} step={step} />
      <div className="columns">
        <section className="panel task">
          {step === 0 ? (
            <Rules form={form} setForm={setForm} onNext={() => setStep(1)} />
          ) : step === 1 ? (
            <Households
              list={list}
              setList={setList}
              setImported={setImported}
              sum={sum}
              asset={form.asset}
              limit={ceiling[form.asset]}
              onBack={() => setStep(0)}
              onNext={() => setStep(2)}
            />
          ) : (
            <Review
              form={form}
              count={count}
              s={s}
              busy={busy}
              msg={msg}
              onBack={() => setStep(1)}
              onPublish={() => start(s)}
              onXlm={useXlm}
            />
          )}
        </section>
        <aside>
          <Ticket
            title={(form.name.trim() || "Voucher").toUpperCase()}
            status="Preview"
            amount={form.amount}
            asset={form.asset}
            caption="Each household can spend on"
            purpose={sentence(policy(form.allowed)) || "Choose a category"}
          />
          <section className="panel context">
            <h3>Program summary</h3>
            <div className="row">
              <span>Households</span>
              <b>{count || "—"}</b>
            </div>
            <div className="row">
              <span>Total to fund</span>
              <b>{count && sum ? cash(sum, form.asset) : "—"}</b>
            </div>
            <div className="row">
              <span>Claims open</span>
              <b>{period(form.days)}</b>
            </div>
            <p className="note">
              This is a practice run. The money is test money and has no value.
            </p>
            <Explain>
              <p>
                A new Stellar Testnet account, filled by the free Friendbot
                faucet, stands in for your treasury and pays the network fees.
              </p>
              <p>
                Pausing, cancelling a card, opening a new round and returning
                money each need two of three ML-DSA-87 guardian signatures. In
                this demo your browser holds all three keys. In real use,
                separate organizations would.
              </p>
            </Explain>
            {step === 0 && (
              <button
                className="plain restart"
                onClick={() => setRestoring(true)}
              >
                <ArchiveRestore size={16} /> Restore a program from a backup
              </button>
            )}
          </section>
        </aside>
      </div>
      {restoring && (
        <RestoreDialog
          onClose={() => setRestoring(false)}
          onRestored={(saved) => {
            setRestoring(false);
            resume(saved);
          }}
        />
      )}
    </div>
  );
}
