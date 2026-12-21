import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  EyeOff,
  FileUp,
  Globe2,
  LockKeyhole,
  TriangleAlert,
  UsersRound,
  X,
} from "lucide-react";
import {
  beginAgency,
  forgetAgency,
  publish,
  restoreAgency,
  stroops,
} from "./ledger";
import { MAX_HOUSEHOLDS, SAMPLE, duplicates, parseRoster } from "./roster";
import {
  Notice,
  Stages,
  Steps,
  Ticket,
  confirmed,
  explain,
  policy,
  sentence,
  show,
} from "./ui";
import Handout from "./Handout";

const steps = ["Set rules", "Add households", "Publish", "Hand out"];
const stages = [
  ["Committing", "Commit the list to one root"],
  ["Funding a separate", "Open a sponsor account"],
  ["Exchanging", "Exchange test XLM for USDC"],
  ["Registering", "Register the program"],
  ["Funding the dedicated", "Fund every voucher"],
];
// Testnet faucet accounts start with 10,000 XLM.
const ceiling = { XLM: 9000, USDC: 50 };
const covered = [
  [1, "Groceries"],
  [2, "Pharmacy"],
  [16, "Software"],
  [32, "Travel"],
];
// Below this, an outsider could narrow a claim down by guessing.
const SMALL_GROUP = 10;

function total(amount, count) {
  try {
    return Number(stroops(amount) * BigInt(count)) / 1e7;
  } catch {
    return null;
  }
}

function Rules({ form, setForm, onNext }) {
  const set = (patch) => setForm({ ...form, ...patch });
  const each = total(form.amount, 1);
  const amountOk = !!each && each <= ceiling[form.asset];
  return (
    <>
      <div className="eyebrow">
        <Building2 size={16} /> AGENCY CONSOLE
      </div>
      <h1>
        Run a program.
        <br />
        <em>Keep the list private.</em>
      </h1>
      <p>
        Set the rules, import your households and hand out claim cards. Donors
        can check every total without seeing who is enrolled.
      </p>
      <label className="field">
        <span>
          Program name <small>Shown publicly</small>
        </span>
        <input
          value={form.name}
          maxLength={48}
          onChange={(e) => set({ name: e.target.value })}
          placeholder="Riverside flood relief"
        />
      </label>
      <div className="pair">
        <label className="field">
          <span>Per household</span>
          <input
            value={form.amount}
            inputMode="decimal"
            aria-invalid={!amountOk}
            onChange={(e) => set({ amount: e.target.value.trim() })}
          />
        </label>
        <div className="field">
          <span>Asset</span>
          <div className="choice">
            {["XLM", "USDC"].map((asset) => (
              <button
                key={asset}
                aria-pressed={form.asset === asset}
                onClick={() =>
                  set({ asset, amount: asset === "XLM" ? "50" : "0.50" })
                }
              >
                {asset}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="field">
        <span>Vouchers can pay for</span>
        <div className="chips">
          {covered.map(([bit, label]) => (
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
      <div className="field">
        <span>Claims stay open for</span>
        <div className="chips">
          {[7, 30, 90].map((days) => (
            <button
              key={days}
              aria-pressed={form.days === days}
              onClick={() => set({ days })}
            >
              {days} days
            </button>
          ))}
        </div>
      </div>
      <button
        className="primary wide"
        disabled={!form.name.trim() || !amountOk || !form.allowed}
        onClick={onNext}
      >
        Add households <ArrowRight size={18} />
      </button>
    </>
  );
}

function ImportList({ onLoad }) {
  const [over, setOver] = useState(false),
    [pasting, setPasting] = useState(false),
    [text, setText] = useState(""),
    [error, setError] = useState("");
  const input = useRef();
  function load(content) {
    const found = parseRoster(content);
    if (!found.length) return setError("No households found in that list.");
    onLoad(found);
  }
  async function read(file) {
    if (!file) return;
    if (file.size > 1e6) return setError("Choose a CSV file under 1 MB.");
    const content = await file.text();
    if (content.includes("\0"))
      return setError("That is not a text file. Export the sheet as CSV.");
    load(content);
  }
  return (
    <>
      <button
        className={"drop" + (over ? " over" : "")}
        onClick={() => input.current.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          read(e.dataTransfer.files[0]);
        }}
      >
        <FileUp size={26} />
        <b>Drop a CSV or choose a file</b>
        <small>One household per row · name and optional reference</small>
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/plain"
        hidden
        aria-label="Household list file"
        onChange={(e) => {
          read(e.target.files[0]);
          e.target.value = "";
        }}
      />
      {pasting ? (
        <div className="field">
          <textarea
            autoFocus
            rows={6}
            value={text}
            aria-label="Household list"
            placeholder={"Household, Reference\nOkafor family, HH-1041"}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="outline" onClick={() => load(text)}>
            Import pasted list
          </button>
        </div>
      ) : (
        <div className="between quick">
          <button className="outline" onClick={() => load(SAMPLE)}>
            Use a sample list
          </button>
          <button className="plain" onClick={() => setPasting(true)}>
            Paste from a spreadsheet
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function Households({ list, setList, form, onBack, onNext }) {
  const repeated = useMemo(() => duplicates(list), [list]);
  const sum = total(form.amount, list.length);
  const tooMany = list.length > MAX_HOUSEHOLDS;
  const tooMuch = sum > ceiling[form.asset];
  return (
    <>
      <div className="eyebrow">
        <UsersRound size={16} /> 02 / HOUSEHOLDS
      </div>
      <h1>Who is eligible?</h1>
      <div className="info">
        <LockKeyhole />
        <div>
          <b>This list stays in your browser</b>
          <p>
            Names are used for your claim cards only. The ledger receives one
            fingerprint of the whole list.
          </p>
        </div>
      </div>
      {!list.length ? (
        <ImportList onLoad={setList} />
      ) : (
        <>
          <div className="between rosterhead">
            <b>
              {list.length} {list.length === 1 ? "household" : "households"}
            </b>
            <button className="plain" onClick={() => setList([])}>
              Replace list
            </button>
          </div>
          {!!repeated.size && (
            <div className="notice blocked" role="alert">
              <TriangleAlert size={17} />
              <span>
                {repeated.size === 1
                  ? "1 household appears twice"
                  : repeated.size + " rows repeat an earlier household"}
                . Each row receives its own voucher.
              </span>
              <button
                className="plain"
                onClick={() => setList(list.filter((_, i) => !repeated.has(i)))}
              >
                Remove {repeated.size === 1 ? "duplicate" : "duplicates"}
              </button>
            </div>
          )}
          <div
            className="roster"
            tabIndex={0}
            role="region"
            aria-label="Imported households"
          >
            {list.map((h, i) => (
              <div key={i} className={repeated.has(i) ? "repeat" : ""}>
                <small>{i + 1}</small>
                <b>{h.name}</b>
                <span>{h.ref}</span>
                <button
                  aria-label={"Remove " + h.name}
                  onClick={() => setList(list.filter((_, n) => n !== i))}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          {list.length < SMALL_GROUP && (
            <p className="note hint">
              <EyeOff size={16} /> Small groups are easier to guess. With{" "}
              {SMALL_GROUP} or more households, each claim blends in better.
            </p>
          )}
          {tooMany && (
            <p role="alert">
              A program holds up to {MAX_HOUSEHOLDS} households. Split this list
              into several programs.
            </p>
          )}
          {!tooMany && tooMuch && (
            <p role="alert">
              This pool needs {show(sum)} {form.asset}. This Testnet demo can
              fund up to {show(ceiling[form.asset])} {form.asset}. Lower the
              voucher amount.
            </p>
          )}
        </>
      )}
      <div className="pager">
        <button className="outline" onClick={onBack}>
          <ArrowLeft size={17} /> Rules
        </button>
        <button
          className="primary"
          disabled={!list.length || !!repeated.size || tooMany || tooMuch}
          onClick={onNext}
        >
          Review <ArrowRight size={18} />
        </button>
      </div>
    </>
  );
}

function Review({ form, count, s, busy, msg, onBack, onPublish }) {
  const sum = show(total(form.amount, count));
  return (
    <>
      <div className="eyebrow">
        <Globe2 size={16} /> 03 / PUBLISH
      </div>
      <h1>{busy ? "Publishing." : "Ready to publish."}</h1>
      {busy ? (
        <Stages
          list={stages.filter((_, i) => i !== 2 || form.asset === "USDC")}
          busy={busy}
        />
      ) : (
        <div className="split">
          <div>
            <h3>
              <Globe2 size={17} /> Goes on the public ledger
            </h3>
            <ul>
              <li>Program name and spending rules</li>
              <li>
                {sum} {form.asset} of funding
              </li>
              <li>One 32-byte fingerprint of the list</li>
            </ul>
          </div>
          <div>
            <h3>
              <LockKeyhole size={17} /> Stays in this browser
            </h3>
            <ul>
              <li>
                {count} household {count === 1 ? "name" : "names"} and
                references
              </li>
              <li>The claim key on each card</li>
            </ul>
          </div>
        </div>
      )}
      <Notice msg={busy ? null : msg} />
      <div className="pager">
        {!s && !busy && (
          <button className="outline" onClick={onBack}>
            <ArrowLeft size={17} /> Households
          </button>
        )}
        <button className="primary" disabled={!!busy} onClick={onPublish}>
          {busy
            ? "Keep this tab open"
            : s
              ? "Resume publishing"
              : `Fund ${sum} ${form.asset} and publish`}
          {!busy && <ArrowRight size={18} />}
        </button>
      </div>
    </>
  );
}

const blank = {
  name: "Riverside flood relief",
  asset: "XLM",
  amount: "50",
  allowed: 3,
  days: 30,
};
export default function Agency() {
  const [ready, setReady] = useState(false),
    [s, setS] = useState(null),
    [step, setStep] = useState(0),
    [form, setForm] = useState(blank),
    [list, setList] = useState([]),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  const live = !!s?.log.some((t) => t.label === "Funding");
  useEffect(() => {
    restoreAgency()
      .then((saved) => {
        if (!saved) return;
        setS(saved);
        setForm({
          name: saved.name,
          asset: saved.asset,
          amount: String(saved.denomination / 1e7),
          allowed: saved.allowed,
          days: saved.days,
        });
        setList(saved.households);
        setStep(2);
      })
      .catch((e) => setMsg({ kind: "error", text: e.message }))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step, live]);
  async function start() {
    if (busy) return;
    setMsg(null);
    setBusy(stages[0][0]);
    let current = s;
    try {
      current ||= await beginAgency({
        ...form,
        name: form.name.trim(),
        households: list,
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
  async function reset() {
    if (
      !confirm(
        "Start another program? This browser forgets the current household list and its claim cards. Cards already handed out keep working.",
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
              form={form}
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
              onPublish={start}
            />
          )}
        </section>
        <aside>
          <Ticket
            title={(form.name.trim() || "Relief voucher").toUpperCase()}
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
              <span>Pool to fund</span>
              <b>{count && sum ? show(sum) + " " + form.asset : "—"}</b>
            </div>
            <div className="row">
              <span>Claims open</span>
              <b>{form.days} days</b>
            </div>
            <p className="note">
              Testnet only. A faucet account stands in for your treasury, and
              one operator holds the emergency guardian keys.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
