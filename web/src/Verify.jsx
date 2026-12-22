import React, { useState } from "react";
import { Check, LoaderCircle, Minus, ShieldCheck, X } from "lucide-react";
import config from "./judge.json";
import cofund from "./cofund-run.json";
import { Link, agencyRun, guardianRun, recordedRuns } from "./ui";

const [xlm, usdc] = ["XLM", "USDC"].map((asset) =>
  recordedRuns.find((run) => run.receipt.asset === asset),
);
const evidence = {
  xlm,
  usdc,
  agency: agencyRun,
  guardian: guardianRun,
  cofund,
};
const icons = { pass: Check, fail: X, skip: Minus };
const words = { pass: "Pass", fail: "Fail", skip: "Skipped" };

/** Runs the same checks as `npm run judge`, in the visitor's own browser. */
export default function Verify() {
  const [rows, setRows] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function start() {
    setBusy(true);
    setError("");
    try {
      const { audit, checks } = await import("./audit");
      setRows(checks.map(({ name }) => ({ name })));
      await audit({ config, evidence }, (i, row) =>
        setRows((now) => now.with(i, row)),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const passed = rows?.filter((r) => r.state === "pass").length;
  return (
    <section className="sheet panel verify">
      <div className="between top">
        <div>
          <h2>Verify cryptographically</h2>
          <p>
            Your browser reads the recorded transactions from Stellar’s public
            servers. It checks the proof, the signatures and the sums again with
            separate libraries.
          </p>
        </div>
        <button className="primary" disabled={busy} onClick={start}>
          <ShieldCheck size={17} />{" "}
          {busy ? "Checking…" : rows ? "Check again" : "Verify now"}
        </button>
      </div>
      {rows && (
        <ul aria-live="polite">
          {rows.map(({ name, state, detail, links }) => {
            const Icon = icons[state] || LoaderCircle;
            return (
              <li key={name} className={state}>
                <span title={words[state]}>
                  <Icon size={16} className={state ? "" : "spin"} />
                </span>
                <div>
                  <b>{name}</b>
                  {detail && <p>{detail}</p>}
                  {links?.map(({ label, url }) => (
                    <Link key={url} href={url}>
                      {label}
                    </Link>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows && !busy && (
        <p className="score" role="status">
          <b>
            {passed} of {rows.length} passed
          </b>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="note">
        Prefer a terminal? Run <code>npm run judge</code> in the repository.
      </p>
    </section>
  );
}
