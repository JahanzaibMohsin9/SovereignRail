import React, { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  GraduationCap,
  HeartPulse,
  House,
  Pill,
  Check,
  Copy,
  Download,
  FileCheck2,
  FileText,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  Plane,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  ShoppingBasket,
  Store,
  Undo2,
  X,
} from "lucide-react";
import { isolate, locale, phrase, say } from "./i18n";
import xlmRun from "./xlm-run.json";
import usdcRun from "./usdc-run.json";
import agencyRun from "./agency-run.json";
import guardianRun from "./guardian-run.json";
import {
  Refusal,
  activity,
  explorer,
  merchants,
  receipt,
  vault,
} from "./ledger";

export const recordedRuns = [xlmRun, usdcRun];
export { agencyRun, guardianRun };
export const short = (s) => s.slice(0, 6) + "…" + s.slice(-5);
export function show(n) {
  if (!/^\d+(\.\d*)?$/.test(String(n))) return "—";
  const [whole, decimal] = String(n).split(".");
  const tail = decimal?.replace(/0+$/, "");
  return (
    BigInt(whole || "0").toLocaleString("en-US") + (tail ? "." + tail : "")
  );
}
/** An amount without its asset. Test USDC is written as dollars and cents. */
export function figure(n, asset) {
  const text = show(n);
  if (asset !== "USDC" || text === "—") return text;
  const [whole, cents = ""] = text.split(".");
  return "$" + whole + "." + cents.padEnd(2, "0");
}
export const cash = (n, asset, lang) =>
  isolate(figure(n, asset) + " " + asset, lang);
export const plural = (n, word) =>
  `${n.toLocaleString("en-US")} ${word}${String(n) === "1" ? "" : "s"}`;
export const tx = (hash) => explorer + "/tx/" + hash;
const categories = [
  phrase("Food"),
  phrase("Medicine"),
  phrase("Shelter"),
  phrase("Education"),
  phrase("Software"),
  phrase("Travel"),
  phrase("Wellness"),
  phrase("General"),
];
export const policy = (allowed, lang) =>
  categories
    .filter((_, i) => allowed & (1 << i))
    .map((word) => say(word, {}, lang));
export function sentence(words, lang) {
  const list = words.map((w) => w.toLowerCase());
  const last = list.pop() || "";
  const text = list.length
    ? say("{list} & {last}", { list: list.join(", "), last }, lang)
    : last;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** What the vault records when guardians act. */
export const guardianActions = {
  PAUSE: "Program paused",
  UNPAUSE: "Program resumed",
  UPDATE_ROOT: "New round opened",
  REVOKE_CARDS: "Card cancelled",
  CLOSE_PROGRAM: "Claims closed early",
  SET_MERCHANT: "Shop approved",
  STOP_MERCHANT: "Shop stopped",
};
export const day = (seconds, lang) =>
  new Date(seconds * 1000).toLocaleDateString(locale(lang), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Turn an error into a message for the notice line. */
export function explain(e) {
  const rejected =
    e instanceof Refusal && [9, 10, 13, 15, 16, 17, 25, 28].includes(e.code);
  return {
    kind: rejected ? "blocked" : "error",
    text: rejected
      ? say("{reason}. Simulation rejected. No funds moved.", {
          reason: say(e.message),
        })
      : e.name === "NotAllowedError"
        ? say(
            "Authorization cancelled. Try again or use a browser key in a new session.",
          )
        : say(e.message),
  };
}
/** The step's name in the language on screen. The log keeps it in English. */
export function stepName(label) {
  const round = label.match(/^Round (\d+) claim$/)?.[1];
  return round ? say("Round {round} claim", { round }) : say(label);
}
export const confirmed = (t) => ({
  kind: "success",
  text: say("{step} confirmed in {seconds} s", {
    step: stepName(t.label),
    seconds: (t.ms / 1000).toFixed(1),
  }),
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
          prompt(say("Copy this link"), text);
        }
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
      {copied ? done : label}
    </button>
  );
}
export function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function Explain({ title = "Technical details", children }) {
  return (
    <details className="explain">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}
export const LedgerNumber = () => (
  <Explain title="What is a ledger number?">
    <p>
      Stellar adds a numbered page to its public record about every five
      seconds. The number says which page this was read from, so anyone can
      check the same moment.
    </p>
  </Explain>
);
export function Dialog({ label, onClose, className = "", children }) {
  const ref = useRef();
  useEffect(() => ref.current.showModal(), []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      aria-label={label}
      className={className}
    >
      <div className="cardview">
        <button
          className="close"
          aria-label="Close"
          onClick={() => ref.current.close()}
        >
          <X size={18} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function Qr({ text, label }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "L");
    qr.addData(text);
    qr.make();
    const size = qr.getModuleCount();
    let path = "";
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { size, path };
  }, [text]);
  return (
    <svg
      className="qr"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#0b2b24" />
    </svg>
  );
}
export function Notice({ busy, msg }) {
  if (busy)
    return (
      <div role="status" className="notice">
        <LoaderCircle size={18} className="spin" />
        {say(busy)}…
      </div>
    );
  if (!msg) return null;
  return (
    <div role="status" className={"notice " + msg.kind}>
      {msg.text}
      {msg.hash && <Link href={tx(msg.hash)}>{say("View")}</Link>}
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
/** What the agency sees while its vouchers are being created. */
export const createStages = (asset) =>
  [
    ["Committing", phrase("Create the private verification code")],
    ["Funding a separate", phrase("Open a test treasury")],
    ["Exchanging", phrase("Get test USDC")],
    ["Registering", phrase("Register the spending rules")],
    ["Funding the dedicated", phrase("Fund every voucher")],
  ].filter((_, i) => i !== 2 || asset === "USDC");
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
          {say(label)}
        </li>
      ))}
    </ol>
  );
}
export function Approval({ passkey, onChange }) {
  return (
    <div className="choice">
      <button aria-pressed={!passkey} onClick={() => onChange(false)}>
        <KeyRound size={16} /> {say("Browser key")}
      </button>
      <button aria-pressed={passkey} onClick={() => onChange(true)}>
        <Fingerprint size={17} /> {say("Passkey")}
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
        {figure(amount, asset)} <span>{asset}</span>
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
const kinds = {
  1: [phrase("Grocer"), ShoppingBasket],
  2: [phrase("Pharmacy"), Pill],
  4: [phrase("Lodging"), House],
  8: [phrase("Learning"), GraduationCap],
  16: [phrase("Software"), BriefcaseBusiness],
  32: [phrase("Airline"), Plane],
  64: [phrase("Wellness"), HeartPulse],
};
/** Follows the device's connection, for pages that carry on without one. */
export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  return online;
}
/** A time of day, with the date when it was not today. */
export function clockTime(ms) {
  const d = new Date(ms),
    today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(locale(), {
    ...(today ? {} : { day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}
/** Time left until claims close, to the second in the last hour. */
export function useCountdown(expires) {
  const [, tick] = useState(0);
  const left = Math.max(0, Math.round(expires - Date.now() / 1000));
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(
      () => tick((n) => n + 1),
      left < 3700 ? 1000 : 60000,
    );
    return () => clearTimeout(timer);
  });
  if (!left) return "";
  if (left < 3600)
    return Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  return left < 129600
    ? plural(Math.round(left / 3600), "hour")
    : plural(Math.round(left / 86400), "day");
}

/** The kinds of shop a program covers, to choose from. */
export const kindChoices = (allowed) =>
  Object.entries(kinds)
    .map(([bit, [label]]) => [Number(bit), say(label)])
    .filter(([bit]) => bit & allowed);
/** Open shops of the kinds a program covers. */
export const openShops = (allowed, shops = merchants) =>
  shops.filter((m) => m.category & allowed && m.active !== false);
export const firstShop = (allowed, shops) =>
  openShops(allowed, shops)[0]?.address;
export const shopName = (address, shops = []) =>
  [...shops, ...merchants].find((m) => m.address === address)?.name ||
  say("Shop");
/** Default shops go by their kind. Shops a program added go by their name. */
export function ShopLabel({ shop }) {
  const [kind, Icon] = kinds[shop.category] || ["Shop", Store];
  return (
    <>
      <Icon size={17} />
      {shop.local ? shop.name : say(kind)}
    </>
  );
}
/** An amount to type. It reads left to right in every language: $ 12.50 USDC. */
export function AmountField({
  asset,
  onChange,
  className = "amount",
  ...input
}) {
  return (
    <div className={className} dir="ltr">
      {asset === "USDC" && <b>$</b>}
      <input
        inputMode="decimal"
        autoComplete="off"
        onChange={(e) => onChange(e.target.value.trim())}
        {...input}
      />
      {asset}
    </div>
  );
}
/** Covered shops, and one that is not, to try the restriction. */
export function Checkout({
  allowed,
  shops,
  coveredOnly,
  quiet,
  shop,
  onShop,
  amount,
  onAmount,
  asset,
}) {
  const refused =
    !coveredOnly &&
    merchants.find((m) => m.category === (allowed & 32 ? 1 : 32));
  const open = openShops(allowed, shops);
  return (
    <>
      <div className="shops">
        {[...open, refused].filter(Boolean).map((m) => (
          <button
            key={m.address}
            aria-pressed={shop === m.address}
            onClick={() => onShop(m.address)}
          >
            <ShopLabel shop={m} />
            {m === refused && !quiet && <small>{say("Not covered")}</small>}
          </button>
        ))}
      </div>
      {!open.length && (
        <p role="alert">{say("No shop is open for this program right now.")}</p>
      )}
      <label htmlFor="amount">{shopName(shop, shops)}</label>
      <AmountField
        id="amount"
        asset={asset}
        aria-label={say("Payment amount")}
        value={amount}
        onChange={onAmount}
      />
    </>
  );
}
/** A shop's bill, with the shop's name as the vault knows it. */
export function Bill({ bill, asset }) {
  return (
    <div className="bill">
      <span>
        <Store size={20} />
      </span>
      <div>
        <b>{bill.name}</b>
        <small>{say("Approved for this program")}</small>
      </div>
      <strong>{cash(bill.amount, asset)}</strong>
    </div>
  );
}
export function History({ log }) {
  return (
    <div className="history">
      <h3>{say("Confirmed on Testnet")}</h3>
      {log.map((t) => (
        <div className="between" key={t.hash}>
          <span>{stepName(t.label)}</span>
          <Link href={tx(t.hash)}>
            {say("Ledger {ledger}", { ledger: t.ledger })}
          </Link>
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
  const events = feed?.events || [];
  return (
    <div className="activity">
      <h3>Public activity</h3>
      <p className="note">
        Each claim shows an anonymous code. It proves a listed household claimed
        once, without saying which.
        {feed?.partial &&
          feed.remembered &&
          " Older entries were saved earlier. Each amount links to its transaction."}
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
                ) : e.kind === "guardian" ? (
                  <ShieldCheck size={16} />
                ) : e.kind === "refund" ? (
                  <Undo2 size={16} />
                ) : (
                  <ShoppingBasket size={16} />
                )}
              </i>
              <div>
                <b>
                  {e.kind === "claim"
                    ? "A household claimed"
                    : e.kind === "guardian"
                      ? (guardianActions[e.action] || e.action) +
                        (e.detail ? " · " + e.detail : "")
                      : e.kind === "refund"
                        ? "Returned to a donor"
                        : e.merchant}
                </b>
                <small>
                  {e.kind === "claim" ? (
                    <code>code {e.marker.slice(0, 6)}…</code>
                  ) : e.kind === "guardian" ? (
                    `${e.approvals} guardians signed`
                  ) : e.kind === "refund" ? (
                    <code>{short(e.donor)}</code>
                  ) : (
                    "Paid from a voucher"
                  )}
                  {" · "}
                  {ago(e.time)}
                </small>
              </div>
              <a href={tx(e.hash)} target="_blank" rel="noreferrer">
                {e.kind === "guardian" ? "View" : cash(e.amount, asset)}{" "}
                <ArrowUpRight size={14} />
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
            <b>{cash(v, data.asset)}</b>
          </div>
        ))}
      </div>
      <p className="success">
        <Check size={18} />
        {rows.map(([, v]) => figure(v, data.asset)).join(" + ")} ={" "}
        {cash(data.funded, data.asset)}
      </p>
    </>
  );
}
export function Sheet({ id, log = [], heading: Heading = "h1" }) {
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
          <FileCheck2 size={18} /> LIVE TOTALS
        </span>
        <button className="plain" onClick={() => reload(again + 1)}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      <Heading className="number">Program #{id}</Heading>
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
            {cash(data.funded, data.asset)} <small>funded</small>
          </div>
          <Totals data={data} />
          <p>
            {plural(data.claims, "claim")} · {plural(data.payments, "payment")}{" "}
            · {data.threshold} of {data.guardians} guardians
            {data.epoch !== "1" && " · Round " + data.epoch}
            {data.cancelled !== "0" && " · " + data.cancelled + " cancelled"}
            <br />
            Pool covers {plural(data.capacity, "voucher")} of{" "}
            {cash(data.voucher, data.asset)}
            <br />
            Eligible categories · {policy(data.allowed).join(", ")}
          </p>
          <div className="actions">
            <a className="primary" href={"/?report=" + id}>
              <FileText size={16} /> Open donor report
            </a>
            <CopyButton
              className="outline"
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
          <LedgerNumber />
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
