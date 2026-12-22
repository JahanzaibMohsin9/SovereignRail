import React, { useEffect, useState } from "react";
import {
  Check,
  Columns2,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  LockKeyhole,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Store,
  Trash2,
  UserPlus,
} from "lucide-react";
import {
  enrollHousehold,
  explorer,
  getShops,
  onActivity,
  receipt,
  seal,
} from "./ledger";
import { claimLink, toCsv } from "./roster";
import { BackupDialog } from "./Backup";
import Beside from "./Beside";
import {
  Controls,
  GuardianDialog,
  RequestBar,
  RequestDialog,
  useRequest,
} from "./Guardians";
import { RegisterShop, Shops } from "./Shops";
import {
  Activity,
  CopyButton,
  Dialog,
  Explain,
  History,
  LedgerNumber,
  Link,
  Notice,
  Qr,
  Totals,
  cash,
  explain,
  figure,
  openShops,
  policy,
  saveFile,
  sentence,
  short,
} from "./ui";

function CardDialog({ s, household, closed, onClose, onBeside, onAction }) {
  const waiting = !!s.request;
  const link = claimLink({ ...s, ...household });
  // This household made its own secret, so the link is only a public path.
  const own = !household.seed;
  return (
    <Dialog
      label={"Claim card for " + household.name}
      onClose={onClose}
      className="claimcard"
    >
      <div>
        <span className="eyebrow">{own ? "VOUCHER LINK" : "CLAIM CARD"}</span>
        <h2>{household.name}</h2>
        <p>
          {household.ref && household.ref + " · "}
          {cash(s.denomination / 1e7, s.asset)}
        </p>
      </div>
      <Qr text={link} label={"QR code for " + household.name} />
      <div>
        <p className="note">
          {own
            ? "It opens only on the phone that enrolled. This household keeps its own secret, so nobody here can claim, follow or cancel its voucher."
            : "Scan with a phone camera. Whoever holds this card can claim, so hand it over in person."}
        </p>
        {!own && (
          <button className="primary wide" onClick={() => onBeside(household)}>
            <Columns2 size={16} /> Try it beside this console
          </button>
        )}
        <div className="actions">
          <CopyButton
            className="outline"
            text={link}
            label={own ? "Copy voucher link" : "Copy claim link"}
            done="Link copied"
          />
          <a className="outline" href={link} target="_blank" rel="noreferrer">
            <Smartphone size={16} /> Open as household
          </a>
        </div>
        {!closed && !own && (
          <div className="lost">
            <span>
              <b>Lost or stolen?</b> Two guardians can cancel this card until it
              is claimed.
            </span>
            <div className="actions">
              <button
                className="outline"
                disabled={waiting || !s.spares.length}
                onClick={() => onAction("replace", household)}
              >
                Cancel and replace
              </button>
              <button
                className="outline"
                disabled={waiting}
                onClick={() => onAction("remove", household)}
              >
                Remove household
              </button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Visibility({ sealed }) {
  const all = (text) => [
    [true, text],
    [true, text],
    [true, text],
  ];
  const onlyYou = (cell) => [cell, [false, "Hidden"], [false, "Hidden"]];
  const rows = [
    ["Household names", onlyYou([true, "Your list"])],
    [
      "Which printed card claimed",
      onlyYou(sealed ? [false, "Codes cleared"] : [true, "Until cleared"]),
    ],
    [
      "Which self-enrolled household claimed",
      [
        [false, "Impossible (household-owned secret)"],
        [false, "Hidden"],
        [false, "Hidden"],
      ],
    ],
    ["That a claim happened", all("As a code")],
    ["Merchant and amount", all("Live")],
    ["Program totals", all("Live")],
  ];
  return (
    <section className="panel visibility">
      <h3>Who can see what</h3>
      <div className="matrix" role="table" aria-label="Who can see what">
        <div role="row" className="head">
          <span role="columnheader">Information</span>
          <span role="columnheader">You</span>
          <span role="columnheader">Donor</span>
          <span role="columnheader">Public</span>
        </div>
        {rows.map(([label, cells]) => (
          <div role="row" key={label}>
            <span role="rowheader">{label}</span>
            {cells.map(([seen, text], i) => (
              <span role="cell" key={i} className={seen ? "seen" : "unseen"}>
                {seen ? <Eye size={16} /> : <EyeOff size={16} />}
                {text}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="note">
        Wallet addresses, amounts and timing are public. If a household shares
        its address, anyone who has it can follow its payments.
      </p>
    </section>
  );
}

/** Program totals, refreshed on a timer and as soon as this browser acts. */
function useReceipt(program) {
  const [data, setData] = useState(),
    [tick, setTick] = useState(0),
    [stale, setStale] = useState(false);
  useEffect(() => {
    let active = true;
    receipt(program)
      .then((r) => {
        if (active) {
          setData(r);
          setStale(false);
        }
      })
      .catch(() => active && setStale(true));
    return () => {
      active = false;
    };
  }, [program, tick]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) setTick((n) => n + 1);
    };
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    const stop = onActivity(program, refresh);
    return () => {
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [program]);
  return { data, stale };
}

function Dashboard({ s, data, stale, onBeside }) {
  return (
    <div className="dash">
      <section className="panel">
        <div className="between top">
          <div>
            <div className="eyebrow">
              <ShieldCheck size={16} />{" "}
              {data?.paused
                ? "PROGRAM PAUSED"
                : data && data.expires * 1000 <= Date.now()
                  ? "CLAIMS CLOSED"
                  : "PROGRAM LIVE"}
            </div>
            <h1>{s.name}</h1>
            <p className="note">
              #{s.program} · {cash(s.denomination / 1e7, s.asset)} each ·{" "}
              {sentence(policy(s.allowed))}
            </p>
          </div>
          <div className="tools">
            <a className="primary" href={"/?report=" + s.program}>
              <FileText size={16} /> Donor report
            </a>
            <a
              className="outline"
              href={"/?receipt=" + s.program}
              target="_blank"
              rel="noreferrer"
            >
              <FileCheck2 size={16} /> Live totals page
            </a>
            <button className="outline wideonly" onClick={onBeside}>
              <Columns2 size={16} /> Live split view
            </button>
          </div>
        </div>
        <div className="stats">
          <div>
            <strong>
              {data ? data.claims : "—"}
              <small>
                {" "}
                of{" "}
                {Number(
                  data ? data.vouchers : s.households.length,
                ).toLocaleString("en-US")}
              </small>
            </strong>
            <span>vouchers claimed</span>
          </div>
          <div>
            <strong>{data ? data.payments : "—"}</strong>
            <span>merchant payments</span>
          </div>
          <div>
            <strong>
              {data ? figure(data.settled, s.asset) : "—"}
              {s.asset !== "USDC" && <small> {s.asset}</small>}
            </strong>
            <span>paid to merchants</span>
          </div>
        </div>
        {data && <Totals data={data} />}
        <p className="note live">
          <RefreshCw size={13} />
          {stale
            ? "Testnet is slow to respond. Retrying."
            : data
              ? "Live from Stellar · ledger " + data.ledger
              : "Reading Stellar Testnet…"}
        </p>
        {data && <LedgerNumber />}
      </section>
      <section className="panel feed">
        {data ? (
          <Activity
            id={s.program}
            created={data.created}
            asset={s.asset}
            refresh={[
              data.claims,
              data.payments,
              data.cancelled,
              data.epoch,
              data.paused,
              data.returned,
            ].join("/")}
          />
        ) : (
          <p role="status">Reading Stellar Testnet…</p>
        )}
      </section>
    </div>
  );
}

const SHEET = 200;
function PrintCards({ s, from, list }) {
  const shops = openShops(s.allowed, list)
    .slice(0, 3)
    .map((m) => m.name);
  return (
    <div className="printout">
      {s.households.slice(from, from + SHEET).map((h) => (
        <article key={h.index}>
          <div>
            <h2>{h.name}</h2>
            <p>{h.ref}</p>
            <strong>{cash(s.denomination / 1e7, s.asset)}</strong>
            <p>
              {s.name}
              <br />
              {sentence(policy(s.allowed))}
            </p>
            <small>
              {h.seed ? (
                <>
                  Scan with your phone camera to claim. It works once.
                  <br />
                  No smartphone? Take this card to{" "}
                  {shops.join(" or ") || "an approved shop"}. Staff can scan it
                  for you.
                  <br />
                  Keep this card safe, like cash.
                </>
              ) : (
                <>
                  Scan with the phone you enrolled with. It opens on no other
                  phone.
                  <br />
                  New phone? Enter your recovery code there first.
                </>
              )}
            </small>
          </div>
          <Qr
            text={claimLink({ ...s, ...h })}
            label={"QR code for " + h.name}
          />
        </article>
      ))}
    </div>
  );
}

/** A late arrival gets one of the sealed spare cards. */
function AddDialog({ s, onClose, onChange }) {
  const [name, setName] = useState(""),
    [ref, setRef] = useState(""),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function add(e) {
    e.preventDefault();
    setMsg(null);
    setBusy("Funding one more voucher");
    try {
      onChange(
        await enrollHousehold(
          s,
          { name: name.trim(), ref: ref.trim() },
          setBusy,
        ),
      );
      onClose();
    } catch (e) {
      setMsg(explain(e));
      setBusy("");
    }
  }
  return (
    <Dialog label="Add a household" onClose={onClose}>
      <span className="eyebrow">ADD A HOUSEHOLD</span>
      <h2>Someone was missed?</h2>
      <p>
        They get a spare card that was sealed with your list, so no other card
        changes. The treasury adds {cash(s.denomination / 1e7, s.asset)} for
        their voucher.
      </p>
      <form onSubmit={add}>
        <label className="field">
          <span>Household</span>
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span>
            Reference <small>Optional</small>
          </span>
          <input
            value={ref}
            maxLength={40}
            onChange={(e) => setRef(e.target.value)}
          />
        </label>
        <Notice busy={busy} msg={msg} />
        <button className="primary wide" disabled={!!busy || !name.trim()}>
          Add household
        </button>
      </form>
      <p className="note">
        {s.spares.length} spare {s.spares.length === 1 ? "card" : "cards"} left.
        The name stays in this browser.
      </p>
    </Dialog>
  );
}

function Cards({
  s,
  closed,
  open,
  setOpen,
  onSeal,
  onPrint,
  onChange,
  onBeside,
  onAction,
}) {
  const [query, setQuery] = useState(""),
    [adding, setAdding] = useState(false),
    [sheet, setSheet] = useState(0),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(null);
  const rows = s.households
    .map((h, i) => ({ ...h, row: i + 1 }))
    .filter((h) =>
      (h.name + " " + h.ref).toLowerCase().includes(query.trim().toLowerCase()),
    );
  // A backup made before the last change would bring a cancelled card back.
  const version = s.households.length + "/" + s.cancelCount;
  const many = s.households.length > SHEET;
  const shown = !s.sealed && s.households.find((h) => h.index === open);
  function download() {
    const csv = toCsv([
      ["Household", "Reference", "Claim link"],
      ...s.households.map((h) => [h.name, h.ref, claimLink({ ...s, ...h })]),
    ]);
    saveFile(`claim-links-${s.program}.csv`, csv, "text/csv");
  }
  return (
    <section className="panel handout">
      <div className="between top">
        <div>
          <h3>Claim cards</h3>
          <p className="note">
            {s.sealed
              ? "Hand-out finished. The private codes are cleared from this browser."
              : "One private card per household. Names are never uploaded."}
          </p>
        </div>
        {!s.sealed && (
          <div className="tools">
            {many && (
              <select
                aria-label="Cards to print"
                value={sheet}
                onChange={(e) => setSheet(Number(e.target.value))}
              >
                {Array.from(
                  { length: Math.ceil(s.households.length / SHEET) },
                  (_, i) => (
                    <option key={i} value={i * SHEET}>
                      {i * SHEET + 1} to{" "}
                      {Math.min((i + 1) * SHEET, s.households.length)}
                    </option>
                  ),
                )}
              </select>
            )}
            <button className="primary" onClick={() => onPrint(sheet)}>
              <Printer size={16} /> Print cards
            </button>
            <button className="outline" onClick={download}>
              <Download size={16} /> Links as CSV
            </button>
            <button className="outline" onClick={() => setSaving(true)}>
              {saved === version ? <Check size={16} /> : <Save size={16} />}
              {saved === version
                ? "Backup saved"
                : saved
                  ? "Save a new backup"
                  : "Save backup"}
            </button>
            {!closed && s.spares.length > 0 && (
              <button className="outline" onClick={() => setAdding(true)}>
                <UserPlus size={16} /> Add household
              </button>
            )}
          </div>
        )}
      </div>
      {s.households.length > 8 && (
        <label className="search">
          <Search size={16} />
          <input
            value={query}
            placeholder="Find a household"
            aria-label="Find a household"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="cards" tabIndex={0} role="region" aria-label="Households">
        {rows.map((h) => (
          <div key={h.index}>
            <small>{h.row}</small>
            <b>{h.name}</b>
            <span>{h.commitment ? "Own secret" : h.ref}</span>
            {!s.sealed && (
              <button
                className="plain"
                onClick={() => setOpen(h.index)}
                aria-label={"Show card for " + h.name}
              >
                <QrCode size={16} /> {h.seed ? "Show card" : "Show link"}
              </button>
            )}
          </div>
        ))}
        {!rows.length && <p className="note">No household matches.</p>}
      </div>
      {s.cancelled.length > 0 && !s.sealed && (
        <Explain title={`Cancelled cards (${s.cancelled.length})`}>
          <ul className="cancelled">
            {s.cancelled.map((c) => (
              <li key={c.seed}>
                {c.name} · {c.replaced ? "replaced with a new card" : "removed"}
              </li>
            ))}
          </ul>
        </Explain>
      )}
      <div className="info sealbox">
        <Store />
        <div>
          <b>Someone without a smartphone?</b>
          <p>
            Give them a printed card. Trusted staff or a shop can scan it in
            assisted checkout and pay while the household is there.
          </p>
        </div>
        <div className="tools">
          <a className="outline" href="/?assist" target="_blank">
            Open assisted checkout
          </a>
          <CopyButton
            className="outline"
            text={location.origin + "/?assist"}
            label="Copy its link"
            done="Link copied"
          />
        </div>
      </div>
      {!s.sealed && (
        <div className="info sealbox">
          <LockKeyhole />
          <div>
            <b>Finished handing out?</b>
            <p>
              Clear the private codes. Printed cards keep working; this browser
              can no longer link claims to names. Backups, exported links and
              the cards themselves still can, so keep them safe.
            </p>
          </div>
          <button className="outline" onClick={onSeal}>
            <Trash2 size={16} /> Clear private codes from this browser
          </button>
        </div>
      )}
      {shown && (
        <CardDialog
          key={shown.index}
          s={s}
          household={shown}
          closed={closed}
          onClose={() => setOpen(null)}
          onBeside={onBeside}
          onAction={onAction}
        />
      )}
      {adding && (
        <AddDialog s={s} onClose={() => setAdding(false)} onChange={onChange} />
      )}
      {saving && (
        <BackupDialog
          s={s}
          onClose={() => setSaving(false)}
          onSaved={() => {
            setSaving(false);
            setSaved(version);
          }}
        />
      )}
    </section>
  );
}

export default function Handout({ s, setS, onReset }) {
  const { data, stale } = useReceipt(s.program);
  const [printing, setPrinting] = useState(null),
    [open, setOpen] = useState(null),
    [action, setAction] = useState(null),
    [adding, setAdding] = useState(false),
    [asking, setAsking] = useState(false),
    [beside, setBeside] = useState(null);
  const closed = !!data && data.expires * 1000 <= Date.now();
  const change = (next) => setS({ ...next });
  const request = useRequest(s, change);
  // The first card nobody has opened beside the console yet.
  const [tried, setTried] = useState([]);
  function show(card, view = "household", shop) {
    card ||=
      !s.sealed &&
      (s.households.find((h) => h.seed && !tried.includes(h.index)) ||
        s.households.find((h) => h.seed));
    if (card) setTried((now) => [...now, card.index]);
    setOpen(null);
    setBeside({
      card: card || null,
      shop,
      view: card || shop ? view : "report",
    });
  }
  useEffect(() => {
    if (!printing) return;
    const after = () => setPrinting(null);
    window.addEventListener("afterprint", after);
    window.print();
    return () => window.removeEventListener("afterprint", after);
  }, [printing]);
  // The cards name the shops that are approved on the day they are printed.
  const print = (from) =>
    getShops(s.program)
      .catch(() => undefined)
      .then((list) => setPrinting({ from, list }));
  async function finish() {
    if (
      confirm(
        "Clear the private codes from this browser? Printed cards keep working. This browser can no longer link claims to names, and it cannot print, copy or replace cards again unless you restore a backup.",
      )
    )
      change(await seal(s));
  }
  return (
    <>
      <Dashboard
        s={s}
        data={data}
        stale={stale}
        onBeside={() => (beside ? setBeside(null) : show())}
      />
      <RequestBar s={s} request={request} onOpen={() => setAsking(true)} />
      <Controls s={s} data={data} onAction={setAction} />
      <Shops
        s={s}
        version={data?.ledger}
        closed={closed}
        waiting={!!s.request}
        onAdd={() => setAdding(true)}
        onAction={(shop) => setAction({ kind: "shop", shop })}
        onTill={(shop) => show(beside?.card, "till", shop)}
      />
      <Cards
        s={s}
        closed={closed}
        open={open}
        setOpen={setOpen}
        onSeal={finish}
        onPrint={print}
        onChange={change}
        onBeside={show}
        onAction={(kind, { index }) => {
          setOpen(null);
          setAction({ kind, index });
        }}
      />
      <div className="columns">
        <Visibility sealed={s.sealed} />
        <section className="panel">
          <h3>What is on the public record</h3>
          <div className="row">
            <span>Privacy verification code</span>
            <code>{short(s.root)}</code>
          </div>
          <div className="row">
            <span>Funded by</span>
            <Link href={explorer + "/account/" + s.source}>
              {short(s.source)}
            </Link>
          </div>
          <Explain title="What are these?">
            <p>
              The verification code lets a card prove it belongs to this
              program. It holds no names or IDs. For developers: it is the
              32-byte Poseidon Merkle root of the list.
            </p>
            <p>Each number below opens one transaction in a public explorer.</p>
          </Explain>
          <History log={s.log} />
          <button className="plain restart" onClick={onReset}>
            Start another program
          </button>
        </section>
      </div>
      {printing && <PrintCards s={s} {...printing} />}
      {action && data && (
        <GuardianDialog
          s={s}
          data={data}
          action={action}
          onChange={change}
          onClose={() => setAction(null)}
          onWaiting={() => {
            setAction(null);
            setAsking(true);
          }}
          onShow={
            s.sealed
              ? null
              : (name) => {
                  setAction(null);
                  if (name)
                    setOpen(s.households.find((h) => h.name === name).index);
                  else show();
                }
          }
        />
      )}
      {adding && (
        <RegisterShop
          s={s}
          onClose={() => setAdding(false)}
          onReady={(shop) => {
            setAdding(false);
            setAction({ kind: "shop", shop });
          }}
        />
      )}
      {asking && s.request && (
        <RequestDialog
          s={s}
          state={request.state}
          onDone={request.setDone}
          onChange={change}
          onClose={() => setAsking(false)}
        />
      )}
      {beside && (
        <Beside
          s={s}
          {...beside}
          onView={(view) => setBeside({ ...beside, view })}
          onClose={() => setBeside(null)}
        />
      )}
    </>
  );
}
