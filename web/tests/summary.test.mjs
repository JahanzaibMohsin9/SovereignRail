import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { auditBundle, summarize } from "../src/summary.js";

const run = JSON.parse(
  fs.readFileSync(new URL("../src/agency-run.json", import.meta.url)),
);

test("the recorded run adds up", () => {
  const r = summarize(run.receipt, run.events);
  assert.equal(r.complete, true);
  assert.deepEqual(r.shops, [
    { name: "Fresh Grocer", category: 1, payments: 3, paid: "30.0000000" },
    {
      name: "MedCare Field Pharmacy",
      category: 2,
      payments: 1,
      paid: "15.0000000",
    },
  ]);
  assert.equal(r.remaining, "555.0000000");
  assert.equal(
    r.days.reduce((n, d) => n + d.claims, 0),
    4,
  );
});

test("a missing or altered payment is never called complete", () => {
  const payment = run.events.findIndex((e) => e.kind === "payment");
  const r = summarize(run.receipt, run.events.toSpliced(payment, 1));
  assert.equal(r.complete, false);
  assert.deepEqual(r.missing, { claims: 0, payments: 1, decisions: 0 });
  const altered = run.events.map((e, i) =>
    i === payment ? { ...e, amount: "20.0000001" } : e,
  );
  assert.equal(summarize(run.receipt, altered).complete, false);
});

test("an unused program gives an empty report", () => {
  const empty = {
    claims: "0",
    payments: "0",
    settled: "0.0000000",
    unclaimed: "5.0000000",
    outstanding: "0.0000000",
  };
  const r = summarize(empty, []);
  assert.equal(r.complete, true);
  assert.equal(r.first, undefined);
});

test("the audit file is exact, complete and says when it is not", () => {
  const units = (n) => BigInt(n.replace(".", ""));
  const bundle = (events, data = run.receipt) =>
    JSON.parse(
      JSON.stringify(
        auditBundle({
          data,
          report: summarize(data, events),
          donors: null,
          shops: [{ name: "Fresh Grocer", settled: 30, active: true }],
          contract: "",
          at: new Date(0),
        }),
      ),
    );
  const audit = bundle(run.events);
  const { funded, settled, outstanding, unclaimed, returned } = audit.totals;
  assert.equal(
    units(funded),
    [settled, outstanding, unclaimed, returned].reduce(
      (sum, n) => sum + units(n),
      0n,
    ),
  );
  assert.equal(
    audit.entries
      .filter((e) => e.kind === "payment")
      .reduce((sum, e) => sum + units(e.amount), 0n),
    units(settled),
  );
  assert(audit.entries.every((e) => /^[0-9a-f]{64}$/.test(e.hash)));
  assert.equal(audit.listing.complete, true);
  assert.equal(audit.shops[0].settled, "30.0000000");
  assert.equal(bundle(run.events.slice(1)).listing.complete, false);
  // A list that could not be read is not an empty one.
  const unread = auditBundle({
    data: run.receipt,
    report: summarize(run.receipt, []),
    donors: null,
    shops: null,
    contract: "",
    at: new Date(0),
  });
  assert.equal(unread.shops, null);
  // A guardian decision that is no longer listed still counts.
  const later = bundle(run.events, { ...run.receipt, decisions: 2 });
  assert.equal(later.listing.missingGuardianActions, 2);
});
