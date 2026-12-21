import xlmRun from "./xlm-run.json";
import usdcRun from "./usdc-run.json";
import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Fingerprint,
  Globe2,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Play,
  RefreshCw,
  ShieldCheck,
  ShoppingBasket,
  Plane,
  BriefcaseBusiness,
  FileCheck2,
  ScanLine,
  Wallet,
  SlidersHorizontal,
  RotateCcw,
} from "lucide-react";
import {
  restore,
  begin,
  prepare,
  claim,
  pay,
  receipt,
  balance,
  merchants,
  explorer,
  evidence,
  vault,
  Refusal,
} from "./ledger";

const short = (s) => s.slice(0, 6) + "…" + s.slice(-5);
function show(n) {
  if (!/^\d+(\.\d*)?$/.test(String(n))) return "—";
  const [whole, decimal] = String(n).split(".");
  const tail = decimal?.replace(/0+$/, "");
  return (
    BigInt(whole || "0").toLocaleString("en-US") + (tail ? "." + tail : "")
  );
}
const tx = (hash) => explorer + "/tx/" + hash;
const repo = "https://github.com/JahanzaibMohsin9/SovereignRail";
const steps = [
  "Fund program",
  "Claim voucher",
  "Pay merchant",
  "Verify receipt",
];
function Link({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children} <ArrowUpRight size={15} />
    </a>
  );
}
function Ticket({ s, asset, amount, stipend, claimed }) {
  return (
    <div className="ticket">
      <svg
        viewBox="0 0 500 260"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="foil">
            <stop stopColor="#a1efd0" />
            <stop offset="1" stopColor="#e4ff80" />
          </linearGradient>
        </defs>
        {Array.from({ length: 47 }, (_, i) => (
          <path
            key={i}
            d={`M ${140 + i * 3} 320 C ${40 + i * 6} ${160 - i * 5} ${590 - i * 7} ${285 + i * 3} ${428 + i * 3} -45`}
            fill="none"
            stroke="url(#foil)"
            strokeWidth="1.25"
            opacity=".64"
          />
        ))}
      </svg>
      <div className="between">
        <span className="mono">
          <ScanLine size={20} /> {stipend ? "WORK BENEFIT" : "RELIEF VOUCHER"}
        </span>
        <span className="badge">
          {claimed ? "Issued" : s?.owner ? "Ready to claim" : "Preview"}
        </span>
      </div>
      <div className="value">
        {show(amount)} <span>{asset}</span>
      </div>
      <div className="ticketfoot">
        <div>
          <small>{claimed ? "Available to spend" : "Voucher value"}</small>
          <strong>{stipend ? "Travel & software" : "Food & medicine"}</strong>
        </div>
        <div className="barcode" />
      </div>
    </div>
  );
}
function Sheet({ id, log = [], refresh = 0 }) {
  const recorded = [xlmRun, usdcRun].find(
    (r) => r.receipt.program === String(id),
  );
  if (!log.length && recorded) log = recorded.log;
  const [data, setData] = useState(),
    [error, setError] = useState(""),
    [again, reload] = useState(0),
    [copied, copy] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    receipt(id)
      .then((r) => {
        if (active) setData(r);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id, again, refresh]);
  const url = location.origin + "/?receipt=" + id;
  const rows = data
    ? [
        ["Unclaimed", data.unclaimed],
        ["In vouchers", data.outstanding],
        ["Paid to merchants", data.settled],
        ["Returned", data.returned],
      ]
    : [];
  return (
    <section className="sheet panel">
      <div className="between">
        <span className="eyebrow">
          <FileCheck2 size={18} /> DONOR RECEIPT
        </span>
        <button className="plain" onClick={() => reload(again + 1)}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      <h2>Program #{id}</h2>
      {error ? (
        <p role="alert">
          {error} · Live data unavailable.{" "}
          <a href="/?replay">View saved evidence</a>
        </p>
      ) : !data ? (
        <p role="status">Reading Stellar Testnet…</p>
      ) : (
        <>
          <p>
            {data.name} ·{" "}
            {data.paused
              ? "Paused"
              : data.expires * 1000 < Date.now()
                ? "Claims closed"
                : "Open"}{" "}
            · Ledger {data.ledger}
          </p>
          <div className="total">
            {show(data.funded)} {data.asset} <small>funded</small>
          </div>
          <div className="bar">
            {rows.map(([key, v]) => (
              <i key={key} style={{ flex: Number(v) }} />
            ))}
          </div>
          {rows.map(([key, v]) => (
            <div key={key} className="row">
              <span>
                <i />
                {key}
              </span>
              <b>
                {show(v)} {data.asset}
              </b>
            </div>
          ))}
          <p className="success">
            <Check size={18} /> {rows.map(([, v]) => show(v)).join(" + ")} ={" "}
            {show(data.funded)} {data.asset}
          </p>
          <p>
            {data.claims} {data.claims === "1" ? "claim" : "claims"} ·{" "}
            {data.payments} {data.payments === "1" ? "payment" : "payments"} ·{" "}
            {data.threshold} of {data.guardians} guardians
          </p>
          <p>
            Eligible categories ·{" "}
            {[
              "Food",
              "Medicine",
              "Shelter",
              "Education",
              "Software",
              "Travel",
              "Wellness",
              "General",
            ]
              .filter((_, i) => data.allowed & (1 << i))
              .join(", ")}
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  copy(true);
                } catch {
                  prompt("Receipt address", url);
                }
              }}
            >
              <Copy size={16} />
              {copied ? "Link copied" : "Copy public link"}
            </button>
            <a
              className="outline"
              download={"program-" + id + ".json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(data, null, 2))
              }
            >
              <Download size={16} /> Export JSON
            </a>
          </div>
          <p className="note">
            Read directly from{" "}
            <Link href={explorer + "/contract/" + vault}>
              vault {short(vault)}
            </Link>
            . Totals reflect merchant settlement. They cannot establish which
            items were delivered.
          </p>
          {!!log.length && <History log={log} />}
        </>
      )}
    </section>
  );
}
function History({ log }) {
  return (
    <div className="history">
      <h3>Confirmed on Testnet</h3>
      {log.map((t) => (
        <div className="between" key={t.hash}>
          <span>{t.label}</span>
          <Link href={tx(t.hash)}>Ledger {t.ledger}</Link>
        </div>
      ))}
    </div>
  );
}
function Replay() {
  const log = Object.entries({
    fund_program_1001_cap84_muxed: "Pool funded",
    claim_voucher_zk_cap80_bn254: "Voucher claimed",
    redeem_voucher_food_merchant: "Grocer paid",
    pqc_pause_ml_dsa_87_2of3: "Guardian pause",
    pqc_unpause_ml_dsa_87_2of3: "Guardian resume",
  }).map(([step, label]) => {
    const t = evidence.find((t) => t.step === step);
    return { label, hash: t.txHash, ledger: t.ledger };
  });
  return (
    <>
      <section className="sheet panel">
        <div className="eyebrow">SAVED EVIDENCE · DEC 21, 2026</div>
        <h2>Two verified purchases</h2>
        <p>
          These Testnet runs used separate fee sponsors, browser proofs and
          recipient approval. The passkey test used a virtual authenticator. The
          recording shows an earlier vault.
        </p>
        <a className="primary" href="/demo.mp4">
          <Play size={16} /> Watch the 69-second walkthrough
        </a>
        {[xlmRun, usdcRun].map(({ receipt: r, log }) => (
          <div className="record" key={r.asset}>
            <h3>
              {r.asset} ·{" "}
              {r.asset === "XLM" ? "Browser key" : "WebAuthn passkey"}
            </h3>
            <p>
              {show(r.unclaimed)} unclaimed + {show(r.outstanding)} in vouchers
              + {show(r.settled)} paid = {show(r.funded)} {r.asset}
            </p>
            <Link href={"/?receipt=" + r.program}>Check live totals</Link>
            <History log={log} />
          </div>
        ))}
      </section>
      <section className="sheet panel">
        <div className="eyebrow">DEPLOYMENT RUN · DEC 21, 2026</div>
        <h2>Guardian approvals</h2>
        <p>
          The deployment run used a native prover and funded classic checkout.
          Two guardian signatures authorized each pause and resume. One operator
          controlled the demonstration keys.
        </p>
        <History log={log} />
      </section>
    </>
  );
}
function Walkthrough() {
  const [s, setS] = useState(),
    [ready, setReady] = useState(false),
    [asset, setAsset] = useState("XLM"),
    [method, setMethod] = useState(false),
    [stipend, setStipend] = useState(false),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(),
    [amount, setAmount] = useState("20"),
    [shop, setShop] = useState(0),
    [available, setAvailable] = useState(null),
    [fresh, setFresh] = useState(false),
    [view, setView] = useState(false);
  useEffect(() => {
    if (msg || busy)
      document
        .querySelector(".notice")
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [msg, busy]);
  const applied = (label) => s?.log.some((t) => t.label === label);
  const claimed = applied("Claim");
  const paid = applied("Payment");
  const step = view ? 3 : claimed ? 2 : applied("Funding") ? 1 : 0;
  const denomination = asset === "XLM" ? 50 : 0.5;
  const limit = asset === "XLM" ? "20" : "0.20";
  const sync = async (session) => {
    setS({ ...session, log: [...session.log] });
    setAsset(session.asset);
    setStipend(session.stipend);
    setMethod(!!session.identity.id);
    if (session.log.some((t) => t.label === "Claim"))
      setAvailable(await balance(session));
  };
  useEffect(() => {
    restore()
      .then(async (session) => {
        if (session) {
          setAmount(session.asset === "USDC" ? "0.20" : "20");
          setShop(session.stipend ? 2 : 0);
          await sync(session);
        }
      })
      .catch((e) => setMsg({ kind: "error", text: e.message }))
      .finally(() => setReady(true));
  }, []);
  async function run(action) {
    if (busy) return;
    if (action !== "resume" && s?.pending) {
      setMsg({
        kind: "blocked",
        text: "Check the pending transaction before continuing.",
      });
      return;
    }
    setMsg(null);
    setBusy("Preparing your session");
    let current = s;
    try {
      if (action === "start") {
        current = s || (await begin(asset, method, stipend));
        setFresh(false);
        setS({ ...current });
        await prepare(current, setBusy);
        setAmount(limit);
        setShop(stipend ? 2 : 0);
      } else if (action === "claim") {
        setBusy("Verifying the proof on Stellar");
        await claim(current);
      } else if (action === "resume") {
        setBusy("Checking the pending transaction");
        await prepare(current, setBusy);
      } else {
        setBusy("Checking policy and authorizing payment");
        await pay(current, merchants[shop].address, amount);
      }
      await sync(current);
      const last = current.log.at(-1);
      setMsg({
        kind: "success",
        text:
          last.label + " confirmed in " + (last.ms / 1000).toFixed(1) + " s",
        hash: last.hash,
      });
    } catch (e) {
      if (current) await sync(current).catch(() => setAvailable(null));
      const rejected = e instanceof Refusal && [13, 16, 17, 9].includes(e.code);
      setMsg({
        kind: rejected ? "blocked" : "error",
        text: rejected
          ? e.message + ". Simulation rejected. No funds moved."
          : e.name === "NotAllowedError"
            ? "Authorization cancelled. Try again or use a browser key in a new session."
            : e.message,
      });
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <div className="steps">
        {steps.map((name, i) => (
          <div
            key={name}
            className={i === step ? "active" : i < step ? "done" : ""}
          >
            <span>{i < step ? <Check size={15} /> : i + 1}</span>
            {name}
          </div>
        ))}
      </div>
      <div className="columns">
        <section className="panel task">
          {view ? (
            <>
              <div className="eyebrow">04 / ACCOUNTABILITY</div>
              <h1>Follow the funds.</h1>
              <p>
                Share the receipt with a donor. They can independently read
                program totals without an account or access to your device.
              </p>
              <button className="outline" onClick={() => setView(false)}>
                Back to checkout
              </button>
            </>
          ) : step === 0 ? (
            <>
              <div className="eyebrow">
                <Globe2 size={16} /> STELLAR TESTNET · GUIDED DEMO
              </div>
              <h1>
                {stipend ? (
                  "Benefits with clear limits."
                ) : (
                  <>
                    Verifiable aid.
                    <br />
                    <em>Private eligibility.</em>
                  </>
                )}
              </h1>
              <p>
                {stipend ? "Fund an employee stipend" : "Fund a relief program"}
                , prove eligibility in your browser and pay an approved
                merchant. No wallet or XLM required from the recipient.
              </p>
              <fieldset disabled={!!busy || !!s || !ready}>
                <div className="between">
                  <b>Program funding</b>
                  <span className="note">Test assets only</span>
                </div>
                <div className="choice">
                  {["XLM", "USDC"].map((t) => (
                    <button
                      key={t}
                      aria-pressed={asset === t}
                      onClick={() => setAsset(t)}
                    >
                      {t === "XLM" ? "500 XLM" : "5 USDC"}
                    </button>
                  ))}
                </div>
                <b>Purchase approval</b>
                <div className="choice">
                  <button
                    aria-pressed={!method}
                    onClick={() => setMethod(false)}
                  >
                    <KeyRound size={16} /> Browser key
                  </button>
                  <button aria-pressed={method} onClick={() => setMethod(true)}>
                    <Fingerprint size={17} /> Passkey
                  </button>
                </div>
                <details>
                  <summary>Program options</summary>
                  <label>
                    <input
                      type="checkbox"
                      checked={stipend}
                      onChange={(e) => setStipend(e.target.checked)}
                    />{" "}
                    Run employee benefits instead of relief
                  </label>
                </details>
              </fieldset>
              <button
                className="primary wide"
                disabled={!ready || !!busy}
                onClick={() => run("start")}
              >
                {s ? "Resume setup" : "Start live demo"}
                <ArrowRight size={18} />
              </button>
              {fresh && (
                <button className="plain" onClick={() => location.reload()}>
                  Return to previous session
                </button>
              )}
            </>
          ) : step === 1 ? (
            <>
              <div className="eyebrow">02 / RECIPIENT</div>
              <h1>Claim your voucher.</h1>
              <p>
                Your eligibility proof was generated locally in {s.provingMs}{" "}
                ms. The vault checks it against the funded program. Your sponsor
                pays the network fee.
              </p>
              <div className="info">
                <ShieldCheck />
                <div>
                  <b>One claim per credential</b>
                  <p>
                    Each round has a unique claim marker. After claiming, try
                    using it again.
                  </p>
                </div>
              </div>
              <button
                className="primary wide"
                disabled={!!busy}
                onClick={() => run("claim")}
              >
                Claim {denomination} {asset} <ArrowRight size={18} />
              </button>
            </>
          ) : (
            <>
              <div className="eyebrow">03 / MERCHANT CHECKOUT</div>
              <h1>{paid ? "Payment settled." : "Choose a merchant."}</h1>
              <p>
                {paid
                  ? "Your voucher balance reflects the confirmed payment. Open the donor receipt to check the entire pool."
                  : stipend
                    ? "Try the grocer to test the restriction, then pay for software."
                    : "Try the airline to test the restriction, then pay the grocer."}
              </p>
              <button
                className="plain"
                disabled={!!busy}
                onClick={() => run("claim")}
              >
                <RotateCcw size={15} /> Try duplicate claim
              </button>
              <fieldset disabled={!!busy}>
                <div className="shops">
                  {merchants.map((m, i) => {
                    const Icon = [
                      ShoppingBasket,
                      ShieldCheck,
                      BriefcaseBusiness,
                      Plane,
                    ][i];
                    return (
                      <button
                        key={m.address}
                        aria-pressed={shop === i}
                        onClick={() => {
                          setShop(i);
                          setMsg(null);
                        }}
                      >
                        <Icon size={17} />
                        {["Grocer", "Pharmacy", "Software", "Airline"][i]}
                      </button>
                    );
                  })}
                </div>
                <label htmlFor="amount">{merchants[shop].name}</label>
                <div className="amount">
                  <input
                    id="amount"
                    aria-label="Payment amount"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal"
                  />
                  {asset}
                </div>
              </fieldset>
              <button
                className={paid ? "outline wide" : "primary wide"}
                disabled={!!busy || available === 0}
                onClick={() => run("pay")}
              >
                {method ? <Fingerprint size={18} /> : <KeyRound size={17} />}{" "}
                Approve {show(amount)} {asset}
              </button>
              {paid && (
                <button
                  className="primary wide"
                  disabled={!!busy}
                  onClick={() => {
                    setMsg(null);
                    setView(true);
                  }}
                >
                  Verify donor receipt <ArrowRight size={18} />
                </button>
              )}
            </>
          )}
          {busy ? (
            <div role="status" className="notice">
              <LoaderCircle size={18} className="spin" />
              {busy}…
            </div>
          ) : (
            msg && (
              <div role="status" className={"notice " + msg.kind}>
                {msg.text}
                {msg.hash && <Link href={tx(msg.hash)}>View</Link>}
              </div>
            )
          )}
          {s?.pending && !busy && (
            <button className="plain" onClick={() => run("resume")}>
              Check confirmation
            </button>
          )}
          {s && !busy && (
            <button
              className="plain restart"
              onClick={() => {
                if (
                  confirm(
                    "Replace this Testnet session? Once you start another, you lose access to this voucher in this browser.",
                  )
                ) {
                  setS(null);
                  setFresh(true);
                  setView(false);
                  setMsg(null);
                  setAvailable(null);
                }
              }}
            >
              Start another session
            </button>
          )}
        </section>
        {view ? (
          <Sheet id={s.program} log={s.log} />
        ) : (
          <aside>
            <Ticket
              s={s}
              amount={claimed ? (available ?? "—") : denomination}
              asset={asset}
              stipend={stipend}
              claimed={claimed}
            />
            <section className="panel context">
              <h3>{s ? "Program #" + s.program : "How the demo works"}</h3>
              {s ? (
                <>
                  <div className="row">
                    <span>Proof generation</span>
                    <b>{s.provingMs ? s.provingMs + " ms" : "Pending"}</b>
                  </div>
                  <div className="row">
                    <span>Fee payer</span>
                    <Link href={explorer + "/account/" + s.source}>
                      Sponsor {short(s.source)}
                    </Link>
                  </div>
                  {s.owner && (
                    <div className="row">
                      <span>Recipient</span>
                      <Link href={explorer + "/contract/" + s.owner}>
                        {short(s.owner)}
                      </Link>
                    </div>
                  )}
                  {s.log.length > 0 && <History log={s.log} />}
                </>
              ) : (
                <>
                  {[
                    [
                      Wallet,
                      "An isolated test pool",
                      "A separate faucet-funded sponsor pays every fee.",
                    ],
                    [
                      LockKeyhole,
                      "Local proof generation",
                      "Your eligibility secret stays in this browser.",
                    ],
                    [
                      FileCheck2,
                      "An independent receipt",
                      "Check every balance against the Stellar vault.",
                    ],
                  ].map(([Icon, title, detail]) => (
                    <div key={title} className="feature">
                      <Icon size={20} />
                      <div>
                        <b>{title}</b>
                        <small>{detail}</small>
                      </div>
                    </div>
                  ))}
                  <Link href="/demo.mp4">Watch the walkthrough</Link>
                </>
              )}
            </section>
          </aside>
        )}
      </div>
    </>
  );
}
export default function App() {
  const q = new URLSearchParams(location.search);
  const id = q.get("receipt");
  const replay = q.has("replay");
  return (
    <>
      <header>
        <nav>
          <a href="/" className="logo">
            <span>
              <i />
              <i />
            </span>
            SovereignRail
          </a>
          <div className="tabs">
            <a href="/" aria-current={!id && !replay}>
              Live demo
            </a>
            <a href={"/?receipt=" + xlmRun.receipt.program} aria-current={!!id}>
              Donor receipt
            </a>
            <a href="/?replay" aria-current={replay}>
              Evidence
            </a>
          </div>
          <span className="network">
            <i />
            Testnet
          </span>
        </nav>
      </header>
      <main>
        {id ? (
          /^[0-9]{1,19}$/.test(id) ? (
            <Sheet id={id} />
          ) : (
            <p>Invalid program number.</p>
          )
        ) : replay ? (
          <Replay />
        ) : (
          <Walkthrough />
        )}
      </main>
      <footer>
        <span>
          Synthetic eligibility · Addresses, amounts and timing are public.
        </span>
        <Link href={repo}>Source code</Link>
      </footer>
    </>
  );
}
