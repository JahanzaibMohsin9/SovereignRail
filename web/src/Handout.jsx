import React, { useEffect, useState } from "react";
import {
  Check,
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
} from "lucide-react";
import { explorer, merchants, receipt, seal } from "./ledger";
import { claimLink, toCsv } from "./roster";
import { BackupDialog } from "./Backup";
import {
  Activity,
  CopyButton,
  Dialog,
  Explain,
  History,
  LedgerNumber,
  Link,
  Qr,
  Totals,
  cash,
  figure,
  policy,
  saveFile,
  sentence,
  short,
} from "./ui";

function CardDialog({ s, household, onClose }) {
  const link = claimLink({ ...s, ...household });
  return (
    <Dialog label={"Claim card for " + household.name} onClose={onClose}>
      <span className="eyebrow">CLAIM CARD</span>
      <h2>{household.name}</h2>
      <p>
        {household.ref && household.ref + " · "}
        {cash(s.denomination / 1e7, s.asset)}
      </p>
      <Qr text={link} label={"QR code for " + household.name} />
      <p className="note">
        Scan with a phone camera. Whoever holds this card can claim, so hand it
        over in person.
      </p>
      <div className="actions">
        <CopyButton
          className="outline"
          text={link}
          label="Copy claim link"
          done="Link copied"
        />
        <a className="primary" href={link} target="_blank" rel="noreferrer">
          <Smartphone size={16} /> Open as household
        </a>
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
      "Which household claimed",
      onlyYou(sealed ? [false, "Codes cleared"] : [true, "Until cleared"]),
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

function Dashboard({ s }) {
  const [data, setData] = useState(),
    [tick, setTick] = useState(0),
    [stale, setStale] = useState(false);
  useEffect(() => {
    let active = true;
    receipt(s.program)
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
  }, [s.program, tick]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) setTick((n) => n + 1);
    };
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return (
    <div className="dash">
      <section className="panel">
        <div className="between top">
          <div>
            <div className="eyebrow">
              <ShieldCheck size={16} /> PROGRAM LIVE
            </div>
            <h2>{s.name}</h2>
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
          </div>
        </div>
        <div className="stats">
          <div>
            <strong>
              {data ? data.claims : "—"}
              <small> of {s.households.length}</small>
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
            refresh={data.claims + "/" + data.payments}
          />
        ) : (
          <p role="status">Reading Stellar Testnet…</p>
        )}
      </section>
    </div>
  );
}

function PrintCards({ s }) {
  const shops = merchants
    .filter((m) => m.category & s.allowed)
    .map((m) => m.name);
  return (
    <div className="printout">
      {s.households.map((h, index) => (
        <article key={index}>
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
              Scan with your phone camera to claim. It works once.
              <br />
              No smartphone? Take this card to{" "}
              {shops.join(" or ") || "an approved shop"}. Staff can scan it for
              you.
              <br />
              Keep this card safe, like cash.
            </small>
          </div>
          <Qr
            text={claimLink({ ...s, ...h, index })}
            label={"QR code for " + h.name}
          />
        </article>
      ))}
    </div>
  );
}

function Cards({ s, onSeal, onPrint }) {
  const [query, setQuery] = useState(""),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(false),
    [open, setOpen] = useState(null);
  const rows = s.households
    .map((h, index) => ({ ...h, index }))
    .filter((h) =>
      (h.name + " " + h.ref).toLowerCase().includes(query.trim().toLowerCase()),
    );
  function download() {
    const csv = toCsv([
      ["Household", "Reference", "Claim link"],
      ...s.households.map((h, index) => [
        h.name,
        h.ref,
        claimLink({ ...s, ...h, index }),
      ]),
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
            <button className="primary" onClick={onPrint}>
              <Printer size={16} /> Print cards
            </button>
            <button className="outline" onClick={download}>
              <Download size={16} /> Links as CSV
            </button>
            <button className="outline" onClick={() => setSaving(true)}>
              {saved ? <Check size={16} /> : <Save size={16} />}
              {saved ? "Backup saved" : "Save backup"}
            </button>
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
            <small>{h.index + 1}</small>
            <b>{h.name}</b>
            <span>{h.ref}</span>
            {!s.sealed && (
              <button
                className="plain"
                onClick={() => setOpen(h)}
                aria-label={"Show card for " + h.name}
              >
                <QrCode size={16} /> Show card
              </button>
            )}
          </div>
        ))}
        {!rows.length && <p className="note">No household matches.</p>}
      </div>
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
      {open && (
        <CardDialog s={s} household={open} onClose={() => setOpen(null)} />
      )}
      {saving && (
        <BackupDialog
          s={s}
          onClose={() => setSaving(false)}
          onSaved={() => {
            setSaving(false);
            setSaved(true);
          }}
        />
      )}
    </section>
  );
}

export default function Handout({ s, setS, onReset }) {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    window.print();
    return () => window.removeEventListener("afterprint", after);
  }, [printing]);
  async function finish() {
    if (
      confirm(
        "Clear the private codes from this browser? Printed cards keep working. This browser can no longer link claims to names, and it cannot print or copy cards again unless you restore a backup.",
      )
    )
      setS({ ...(await seal(s)) });
  }
  return (
    <>
      <Dashboard s={s} />
      <Cards s={s} onSeal={finish} onPrint={() => setPrinting(true)} />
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
      {printing && <PrintCards s={s} />}
    </>
  );
}
