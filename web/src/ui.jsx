import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  Copy,
  Download,
  FileCheck2,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  Plane,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  ShoppingBasket,
} from "lucide-react";
import xlmRun from "./xlm-run.json";
import usdcRun from "./usdc-run.json";
import agencyRun from "./agency-run.json";
import {
  Refusal,
  activity,
  explorer,
  merchants,
  receipt,
  vault,
} from "./ledger";

export const recordedRuns = [xlmRun, usdcRun];
export { agencyRun };
export const short = (s) => s.slice(0, 6) + "…" + s.slice(-5);
export function show(n) {
  if (!/^\d+(\.\d*)?$/.test(String(n))) return "—";
  const [whole, decimal] = String(n).split(".");
  const tail = decimal?.replace(/0+$/, "");
  return (
    BigInt(whole || "0").toLocaleString("en-US") + (tail ? "." + tail : "")
  );
}
export const tx = (hash) => explorer + "/tx/" + hash;
const categories = [
  "Food",
  "Medicine",
  "Shelter",
  "Education",
  "Software",
  "Travel",
  "Wellness",
  "General",
];
export const policy = (allowed) =>
  categories.filter((_, i) => allowed & (1 << i));
export function sentence(words) {
  const text = words
    .join(", ")
    .toLowerCase()
    .replace(/, (?=[^,]*$)/, " & ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
export const day = (seconds) =>
  new Date(seconds * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Turn an error into a message for the notice line. */
export function explain(e) {
  const rejected = e instanceof Refusal && [9, 13, 16, 17].includes(e.code);
  return {
    kind: rejected ? "blocked" : "error",
    text: rejected
      ? e.message + ". Simulation rejected. No funds moved."
      : e.name === "NotAllowedError"
        ? "Authorization cancelled. Try again or use a browser key in a new session."
        : e.message,
  };
}
export const confirmed = (t) => ({
  kind: "success",
  text: t.label + " confirmed in " + (t.ms / 1000).toFixed(1) + " s",
  hash: t.hash,
});

export function Link({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children} <ArrowUpRight size={15} />
    </a>
  );
}
export function CopyButton({ text, label, done = "Copied", className }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          prompt("Copy this link", text);
        }
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
      {copied ? done : label}
    </button>
  );
}
export function Notice({ busy, msg }) {
  if (busy)
    return (
      <div role="status" className="notice">
        <LoaderCircle size={18} className="spin" />
        {busy}…
      </div>
    );
  if (!msg) return null;
  return (
    <div role="status" className={"notice " + msg.kind}>
      {msg.text}
      {msg.hash && <Link href={tx(msg.hash)}>View</Link>}
    </div>
  );
}
export function Steps({ names, step }) {
  return (
    <div className="steps">
      {names.map((name, i) => (
        <div
          key={name}
          className={i === step ? "active" : i < step ? "done" : ""}
          aria-current={i === step ? "step" : undefined}
        >
          <span>{i < step ? <Check size={15} /> : i + 1}</span>
          {name}
        </div>
      ))}
    </div>
  );
}
/** Progress through a multi-transaction job. `busy` is the current message. */
export function Stages({ list, busy }) {
  const at = list.findIndex(([key]) => busy.startsWith(key));
  return (
    <ol className="stages" aria-live="polite">
      {list.map(([key, label], i) => (
        <li key={key} className={i < at ? "done" : i === at ? "active" : ""}>
          <span>
            {i < at ? (
              <Check size={15} />
            ) : i === at ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              i + 1
            )}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
export function Approval({ passkey, onChange }) {
  return (
    <div className="choice">
      <button aria-pressed={!passkey} onClick={() => onChange(false)}>
        <KeyRound size={16} /> Browser key
      </button>
      <button aria-pressed={passkey} onClick={() => onChange(true)}>
        <Fingerprint size={17} /> Passkey
      </button>
    </div>
  );
}
export function Ticket({ title, status, amount, asset, caption, purpose }) {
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
          <ScanLine size={20} /> <span className="clip">{title}</span>
        </span>
        <span className="badge">{status}</span>
      </div>
      <div className="value">
        {show(amount)} <span>{asset}</span>
      </div>
      <div className="ticketfoot">
        <div>
          <small>{caption}</small>
          <strong>{purpose}</strong>
        </div>
        <div className="barcode" />
      </div>
    </div>
  );
}
export function Checkout({ allowed, shop, onShop, amount, onAmount, asset }) {
  return (
    <>
      <div className="shops">
        {merchants.map((m, i) => {
          const Icon = [ShoppingBasket, ShieldCheck, BriefcaseBusiness, Plane][
            i
          ];
          return (
            <button
              key={m.address}
              aria-pressed={shop === i}
              onClick={() => onShop(i)}
            >
              <Icon size={17} />
              {["Grocer", "Pharmacy", "Software", "Airline"][i]}
              {allowed != null && !(allowed & m.category) && (
                <small>Not covered</small>
              )}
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
          onChange={(e) => onAmount(e.target.value)}
          inputMode="decimal"
        />
        {asset}
      </div>
    </>
  );
}
export function History({ log }) {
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

const ago = (time) => {
  const s = Math.max(0, Date.now() / 1000 - time);
  return s < 90
    ? "just now"
    : s < 5400
      ? Math.round(s / 60) + " min ago"
      : s < 129600
        ? Math.round(s / 3600) + " h ago"
        : Math.round(s / 86400) + " days ago";
};
/** Every claim and payment, exactly as the public ledger records them. */
export function Activity({ id, created, asset, refresh }) {
  const [feed, setFeed] = useState(),
    [failed, setFailed] = useState(false),
    [all, setAll] = useState(false);
  useEffect(() => {
    let active = true;
    activity(id, created)
      .then((f) => {
        if (active) {
          setFeed(f);
          setFailed(false);
        }
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [id, created, refresh]);
  // Saved rows stand in once Stellar RPC has dropped a recorded program's events.
  const saved =
    feed?.partial &&
    !feed.events.length &&
    agencyRun.receipt.program === String(id);
  const events = saved ? agencyRun.events : feed?.events || [];
  return (
    <div className="activity">
      <h3>Public activity</h3>
      <p className="note">
        Each claim shows an anonymous marker. It proves an enrolled household
        claimed once, without saying which.
        {saved && " Saved Dec 21. Each amount links to its transaction."}
      </p>
      {failed && !feed ? (
        <p className="note" role="alert">
          Activity is unavailable right now. The totals are unaffected.
        </p>
      ) : !feed ? (
        <p className="note" role="status">
          Reading public events…
        </p>
      ) : !events.length ? (
        <p className="note">
          {feed.partial
            ? "Stellar RPC keeps events for about a week. Nothing recent to show."
            : "No claims yet."}
        </p>
      ) : (
        <>
          {(all ? events : events.slice(0, 6)).map((e) => (
            <div className="event" key={e.id}>
              <i className={e.kind}>
                {e.kind === "claim" ? (
                  <Fingerprint size={16} />
                ) : (
                  <ShoppingBasket size={16} />
                )}
              </i>
              <div>
                <b>{e.kind === "claim" ? "A household claimed" : e.merchant}</b>
                <small>
                  {e.kind === "claim" ? (
                    <code>marker {e.marker.slice(0, 6)}…</code>
                  ) : (
                    "Paid from a voucher"
                  )}
                  {" · "}
                  {ago(e.time)}
                </small>
              </div>
              <a href={tx(e.hash)} target="_blank" rel="noreferrer">
                {show(e.amount)} {asset} <ArrowUpRight size={14} />
              </a>
            </div>
          ))}
          {events.length > 6 && (
            <button className="plain" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${events.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function Totals({ data }) {
  const rows = [
    ["Unclaimed", data.unclaimed],
    ["In vouchers", data.outstanding],
    ["Paid to merchants", data.settled],
    ["Returned", data.returned],
  ];
  return (
    <>
      <div className="bar">
        {rows.map(([key, v]) => (
          <i key={key} style={{ flex: Number(v) }} />
        ))}
      </div>
      <div className="totals">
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
      </div>
      <p className="success">
        <Check size={18} /> {rows.map(([, v]) => show(v)).join(" + ")} ={" "}
        {show(data.funded)} {data.asset}
      </p>
    </>
  );
}
const plural = (n, word) => `${n} ${word}${String(n) === "1" ? "" : "s"}`;
export function Sheet({ id, log = [] }) {
  const recorded = recordedRuns.find((r) => r.receipt.program === String(id));
  if (!log.length && recorded) log = recorded.log;
  const [data, setData] = useState(),
    [error, setError] = useState(""),
    [again, reload] = useState(0);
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
  }, [id, again]);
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
          <Totals data={data} />
          <p>
            {plural(data.claims, "claim")} · {plural(data.payments, "payment")}{" "}
            · {data.threshold} of {data.guardians} guardians
            <br />
            Pool covers {plural(data.capacity, "voucher")} of{" "}
            {show(data.voucher)} {data.asset}
            <br />
            Eligible categories · {policy(data.allowed).join(", ")}
          </p>
          <div className="actions">
            <CopyButton
              className="primary"
              text={location.origin + "/?receipt=" + id}
              label="Copy public link"
              done="Link copied"
            />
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
          {log.length ? (
            <History log={log} />
          ) : (
            <Activity
              id={id}
              created={data.created}
              asset={data.asset}
              refresh={again}
            />
          )}
        </>
      )}
    </section>
  );
}
