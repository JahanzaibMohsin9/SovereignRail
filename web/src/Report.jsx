import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Download,
  FileJson,
  Info,
  HandCoins,
  Printer,
  TriangleAlert,
} from "lucide-react";
import {
  activity,
  explorer,
  onActivity,
  receipt,
  restoreAgency,
  saveDetails,
  units,
  vault,
} from "./ledger";
import { donors as readDonors } from "./governance";
import { auditBundle, summarize } from "./summary";
import { ShopBar, StatusBar, Swatch, share } from "./Breakdown";
import { toCsv } from "./roster";
import CoFund from "./Fund";
import {
  CopyButton,
  Link,
  cash,
  day,
  figure,
  guardianActions,
  plural,
  policy,
  saveFile,
  sentence,
  short,
  show,
  tx,
} from "./ui";

const when = (time) =>
  new Date(time * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const inUnits = (d) => ({
  ...d,
  given: Number(d.given) / 1e7,
  share: Number(d.share) / 1e7,
  refunded: Number(d.refunded) / 1e7,
  since: Number(d.since),
  exact: {
    donor: d.donor,
    since: new Date(Number(d.since) * 1000).toISOString(),
    given: units(d.given),
    unclaimedShare: units(d.share),
    refunded: units(d.refunded),
  },
});
const count = (n) => Number(n).toLocaleString("en-US");

function Details({ agency, onChange }) {
  const details = agency.details || {};
  const field = (key, label, placeholder) => (
    <label className="field">
      <span>{label}</span>
      <input
        value={details[key] || ""}
        maxLength={90}
        placeholder={placeholder}
        onChange={(e) => onChange({ ...details, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <details className="panel details noprint">
      <summary>Add your organization, area and costs</summary>
      <p className="note">
        Optional. These stay in this browser and appear on your printed copy
        only. Leave out household names and ID numbers.
      </p>
      <div className="trio">
        {field("organization", "Organization", "Your organization")}
        {field("location", "Distribution area", "City or district")}
        {field("costs", "Administrative costs", "Paid separately, amount")}
      </div>
    </details>
  );
}

function Table({ head, rows, label }) {
  return (
    <table aria-label={label}>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i}>
            {cells.map((c, n) => (
              <td key={n}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Everything a donor usually asks for, without a household's identity. */
/** `invited` visitors scanned the pool's code, so giving comes first. */
export default function Report({ id, invited }) {
  const [data, setData] = useState(),
    [report, setReport] = useState(),
    [agency, setAgency] = useState(null),
    [donors, setDonors] = useState(null),
    [shops, setShops] = useState(null),
    [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const refresh = () => !document.hidden && setTick((n) => n + 1);
    const timer = setInterval(refresh, 20000);
    const stop = onActivity(id, refresh);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [id]);
  useEffect(() => {
    (async () => {
      const [found, mine] = await Promise.all([
        receipt(id),
        restoreAgency().catch(() => null),
      ]);
      setData(found);
      readDonors(id)
        .then((list) => setDonors(list.map(inUnits)))
        .catch(() => {});
      if (!agency && String(mine?.program) === String(id)) setAgency(mine);
      const { events, shops } = await activity(id, found.created);
      if (shops) setShops(shops);
      setReport(summarize(found, events));
    })().catch((e) => data || setError(e.message));
  }, [id, tick]);
  if (error)
    return (
      <section className="sheet panel">
        <h2>Report unavailable</h2>
        <p role="alert">{error}</p>
        <button className="outline" onClick={() => location.reload()}>
          Try again
        </button>
      </section>
    );
  if (!data || !report)
    return (
      <p className="loading" role="status">
        Preparing the report from Stellar Testnet…
      </p>
    );
  const { asset } = data;
  const money = (n) => cash(n, asset);
  const own = agency?.details || {};
  const checks = agency?.checks;
  const closed = data.expires * 1000 <= Date.now();
  const cofund = (
    <CoFund data={data} donors={donors} onDone={() => setTick((n) => n + 1)} />
  );
  const held = [
    ["settled", data.settled, "Paid to approved shops"],
    ["outstanding", data.outstanding, "Held in claimed vouchers"],
    ["unclaimed", data.unclaimed, "Not claimed yet"],
    ["returned", data.returned, "Returned to donors"],
  ];
  const missing = report.missing.claims + report.missing.payments;
  function download() {
    const csv = toCsv([
      ["Date", "Type", "Shop or anonymous code", "Amount", "Asset", "Proof"],
      ...report.events.map((e) => [
        new Date(e.time * 1000).toISOString(),
        e.kind === "claim" ? "Voucher claimed" : "Shop paid",
        e.merchant || e.marker,
        show(e.amount).replace(/,/g, ""),
        asset,
        tx(e.hash),
      ]),
    ]);
    saveFile(`distribution-${id}.csv`, csv, "text/csv");
  }
  function downloadAudit() {
    const bundle = auditBundle({
      data,
      report,
      donors: donors?.map((d) => d.exact) || null,
      shops,
      contract: explorer + "/contract/" + vault,
      at: new Date(),
    });
    saveFile(
      `audit-${id}.json`,
      JSON.stringify(bundle, null, 2) + "\n",
      "application/json",
    );
  }
  return (
    <div className="reportpage">
      <div className="between reportbar noprint">
        <p className="note">
          Built from the public ledger. Anyone with the link sees the same
          figures.
        </p>
        <div className="tools">
          <button className="primary" onClick={() => window.print()}>
            <Printer size={16} /> Print or PDF
          </button>
          <button className="outline" onClick={download}>
            <Download size={16} /> CSV
          </button>
          {!invited && !closed && (
            <a className="outline tocofund" href="#fund">
              <HandCoins size={16} /> Co-fund
            </a>
          )}
          <CopyButton
            className="outline"
            text={location.origin + "/?report=" + id}
            label="Copy link"
            done="Link copied"
          />
        </div>
      </div>
      {data.claims === "0" && (
        <div className="info next noprint" role="status">
          <Info />
          <div>
            <b>No claims yet</b>
            <p>
              {agency
                ? "Hand out the cards next. Each claim and payment appears here within seconds, and the report fills itself in."
                : "The money is in place and the totals below are live. Claims and payments appear here as households use their cards."}
            </p>
          </div>
          {agency && (
            <a className="outline" href="/?agency">
              Hand out cards <ArrowRight size={16} />
            </a>
          )}
        </div>
      )}
      {agency && (
        <Details
          agency={agency}
          onChange={async (details) => {
            setAgency({ ...agency, details });
            await saveDetails(agency, details);
          }}
        />
      )}
      {invited && cofund}
      <article className="panel report">
        <header>
          <div>
            <span className="eyebrow">DISTRIBUTION REPORT</span>
            <h1>{data.name}</h1>
            <p>
              {[own.organization, own.location].filter(Boolean).join(" · ")}
              {(own.organization || own.location) && <br />}
              Program #{id} ·{" "}
              {report.first
                ? day(report.first) === day(report.last)
                  ? day(report.first)
                  : day(report.first) + " to " + day(report.last)
                : "No activity yet"}
            </p>
          </div>
          <span className="badge">Testnet · no real money</span>
        </header>
        <div className="stats four">
          <div>
            <strong>{count(data.claims)}</strong>
            <span>
              {data.epoch === "1"
                ? `of ${plural(count(data.vouchers), "household")} received a voucher`
                : `of ${plural(count(data.vouchers), "voucher")} claimed in ${data.epoch} rounds`}
            </span>
          </div>
          <div>
            <strong>
              {figure(data.funded, asset)}
              {asset !== "USDC" && <small> {asset}</small>}
            </strong>
            <span>funds received</span>
          </div>
          <div>
            <strong>
              {figure(data.settled, asset)}
              {asset !== "USDC" && <small> {asset}</small>}
            </strong>
            <span>paid to shops</span>
          </div>
          <div>
            <strong>
              {figure(report.remaining, asset)}
              {asset !== "USDC" && <small> {asset}</small>}
            </strong>
            <span>not yet spent</span>
          </div>
        </div>
        <section>
          <h3>Where the money is</h3>
          <StatusBar
            rows={held}
            total={Number(data.funded)}
            label={held
              .map(([, n, name]) => `${name} ${share(n, data.funded)}`)
              .join(", ")}
          />
          <Table
            label="Where the money is"
            head={["", "Share", "Amount"]}
            rows={[
              ...held.map(([key, amount, name]) => [
                <>
                  <Swatch of={key} /> {name}
                </>,
                share(amount, data.funded),
                money(amount),
              ]),
              [<b>Total received</b>, "", <b>{money(data.funded)}</b>],
            ]}
          />
          <p className="note">
            Vouchers cover {sentence(policy(data.allowed)).toLowerCase()} only.
            Network fees were paid separately, not from this pool.
            {own.costs && " Administrative costs: " + own.costs + "."}
          </p>
        </section>
        {!!donors?.length && (
          <section className="donors">
            <h3>Who funded this pool</h3>
            <Table
              label="Who funded this pool"
              head={[
                "Donor account",
                "Since",
                "Given",
                closed ? "Returned" : "Unclaimed share",
              ]}
              rows={donors.map((d) => [
                <a
                  href={explorer + "/account/" + d.donor}
                  target="_blank"
                  rel="noreferrer"
                >
                  <code>{short(d.donor)}</code>
                </a>,
                when(d.since),
                money(d.given),
                closed
                  ? d.refunded
                    ? money(d.refunded)
                    : d.share
                      ? "Waiting"
                      : "Nothing left"
                  : money(d.share),
              ])}
            />
            <p className="note">
              {closed
                ? "The vault returns unclaimed money in proportion to each gift, to the last unit."
                : "The unclaimed share is what would go back to each donor if claims closed now. It shrinks as households claim."}
            </p>
          </section>
        )}
        <section>
          <h3>Paid to each shop</h3>
          {report.shops.length ? (
            <Table
              label="Paid to each shop"
              head={["Shop", "Type", "Payments", "Amount"]}
              rows={report.shops.map((s) => [
                <>
                  {s.name}
                  <ShopBar part={s.paid / data.settled} />
                </>,
                policy(s.category)[0] || "",
                s.payments,
                money(s.paid),
              ])}
            />
          ) : (
            <p className="note">No shop has been paid yet.</p>
          )}
        </section>
        {!shops && (
          <section>
            <h3>Shops this program can pay</h3>
            <p className="note" role="status">
              This list could not be read just now. The page tries again every
              20 seconds.
            </p>
          </section>
        )}
        {!!shops?.length && (
          <section>
            <h3>Shops this program can pay</h3>
            <Table
              label="Approved shops"
              head={["Shop", "Type", "Approved by", "Account"]}
              rows={shops.map((s) => [
                <>
                  {s.name}
                  {!s.active && <span className="stopped"> Stopped</span>}
                </>,
                policy(s.category)[0] || "",
                s.local ? "This program’s guardians" : "The vault, for all",
                <a
                  href={explorer + "/account/" + s.address}
                  target="_blank"
                  rel="noreferrer"
                  title="Open this shop’s account in a public explorer"
                >
                  {s.address.slice(0, 4)}…{s.address.slice(-4)}{" "}
                  <ArrowUpRight size={13} />
                </a>,
              ])}
            />
            <p className="note">
              Read from the vault. It refuses a payment to any other account.
            </p>
          </section>
        )}
        {!!report.days.length && (
          <section>
            <h3>Distribution dates</h3>
            <Table
              label="Distribution dates"
              head={["Date", "Vouchers claimed", "Payments", "Paid to shops"]}
              rows={report.days.map((d) => [
                day(new Date(d.date + "T12:00:00") / 1000),
                d.claims,
                d.payments,
                money(d.paid),
              ])}
            />
          </section>
        )}
        <section>
          <h3>Checks</h3>
          <ul className="checks">
            <li>
              <Check size={16} />
              <span>
                The balances add up to every {asset} received. The vault keeps
                these totals, so the agency cannot edit them.
              </span>
            </li>
            <li>
              <Check size={16} />
              <span>
                Each claim card was accepted at most once
                {data.epoch === "1" ? "" : " per round"}.
                {data.cancelled !== "0" &&
                  ` ${plural(data.cancelled, "card cancellation")} recorded, counting each round.`}
              </span>
            </li>
            <li className={report.complete ? "" : "warn"}>
              {report.complete ? (
                <Check size={16} />
              ) : (
                <TriangleAlert size={16} />
              )}
              <span>
                {report.complete
                  ? "Every claim and payment is listed below and matches the totals."
                  : missing > 0
                    ? `${plural(missing, "older entry").replace("entrys", "entries")} not listed below. Stellar's free service drops details after about a week. The totals above still include them.`
                    : "New activity arrived while this report was loading. Reload to include it."}
              </span>
            </li>
            {checks && (
              <li className="stated">
                <Check size={16} />
                <span>
                  Stated by the agency, not on the ledger: {checks.imported}{" "}
                  rows checked before the vouchers were created,{" "}
                  {checks.removed} removed, {checks.kept} possible{" "}
                  {checks.kept === 1 ? "match" : "matches"} reviewed and kept.
                  Spare cards were sealed with the list to replace lost ones.
                  The pool only pays for the vouchers it was funded for.
                </span>
              </li>
            )}
          </ul>
        </section>
        {!!report.events.length && (
          <section className="entries">
            <h3>Every claim and payment</h3>
            <table aria-label="Every claim and payment">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entry</th>
                  <th>Amount</th>
                  <th>Proof</th>
                </tr>
              </thead>
              <tbody>
                {report.events.map((e) => (
                  <tr key={e.id}>
                    <td>{when(e.time)}</td>
                    <td>
                      {e.kind === "claim" ? (
                        <>
                          Household <code>{e.marker.slice(0, 8)}</code> claimed
                        </>
                      ) : (
                        "Paid to " + e.merchant
                      )}
                    </td>
                    <td>{money(e.amount)}</td>
                    <td>
                      <a
                        href={tx(e.hash)}
                        target="_blank"
                        rel="noreferrer"
                        title="Open this transaction in a public explorer"
                      >
                        {e.hash.slice(0, 8)} <ArrowUpRight size={13} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <section className="guarded">
          <h3>Guardian actions</h3>
          {!!report.guardian.length && (
            <Table
              label="Guardian actions"
              head={["Date", "Action", "Signatures", "Proof"]}
              rows={report.guardian.map((e) => [
                when(e.time),
                (guardianActions[e.action] || e.action) +
                  (e.detail ? ": " + e.detail : ""),
                `${e.approvals} of ${data.guardians}`,
                <a href={tx(e.hash)} target="_blank" rel="noreferrer">
                  {e.hash.slice(0, 8)} <ArrowUpRight size={13} />
                </a>,
              ])}
            />
          )}
          <p className="note">
            {report.missing.decisions
              ? `${plural(report.missing.decisions, "older action")} not listed here. The vault still counts them.`
              : report.guardian.length
                ? "The vault numbers every guardian decision, and all of them are listed."
                : "None. The guardians have not paused the program, cancelled a card, opened a round or changed a shop."}{" "}
            Each one needs {data.threshold} of {data.guardians} signatures.
          </p>
        </section>
        {!!report.refunds.length && (
          <section className="guarded">
            <h3>Returned to donors</h3>
            <Table
              label="Returned to donors"
              head={["Date", "Donor account", "Amount", "Proof"]}
              rows={report.refunds.map((e) => [
                when(e.time),
                <code>{short(e.donor)}</code>,
                money(e.amount),
                <a href={tx(e.hash)} target="_blank" rel="noreferrer">
                  {e.hash.slice(0, 8)} <ArrowUpRight size={13} />
                </a>,
              ])}
            />
          </section>
        )}
        <section className="takeaway noprint">
          <div>
            <h3>Check it yourself</h3>
            <p className="note">
              One file with every total, donor, shop, payment and guardian
              action, and its transaction. It holds no household names.
            </p>
          </div>
          <button className="outline" onClick={downloadAudit}>
            <FileJson size={16} /> Download full audit JSON
          </button>
        </section>
        <section className="reading">
          <h3>How to read this report</h3>
          <dl>
            <div>
              <dt>Household code</dt>
              <dd>
                An anonymous code for one claim. It shows that a listed
                household claimed once, without saying which.
              </dd>
            </div>
            <div>
              <dt>Proof</dt>
              <dd>
                The start of a transaction’s ID on Stellar. Open it to check the
                amount and time in a public explorer, without trusting this
                page.
              </dd>
            </div>
            <div>
              <dt>Ledger {data.ledger}</dt>
              <dd>
                The numbered page of Stellar’s public record that these totals
                were read from. A new page is added about every five seconds.
              </dd>
            </div>
          </dl>
          <p className="note">
            Figures come from{" "}
            <Link href={explorer + "/contract/" + vault}>the vault</Link>, and
            anyone with the link sees the same ones. They show that shops were
            paid, not which items were handed over. Times are in this device’s
            time zone.
          </p>
        </section>
      </article>
      {!invited && cofund}
    </div>
  );
}
