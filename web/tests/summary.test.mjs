import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { summarize } from "../src/summary.js";

const run = JSON.parse(
  fs.readFileSync(new URL("../src/agency-run.json", import.meta.url)),
);

test("the recorded run adds up", () => {
  const r = summarize(run.receipt, run.events);
  assert.equal(r.complete, true);
  assert.deepEqual(r.shops, [
    { name: "Amman Fresh Grocer", payments: 3, paid: "60.0000000" },
    { name: "MedCare Field Pharmacy", payments: 1, paid: "30.0000000" },
  ]);
  assert.equal(r.remaining, "1110.0000000");
  assert.equal(
    r.days.reduce((n, d) => n + d.claims, 0),
    4,
  );
});

test("a missing or altered payment is never called complete", () => {
  const payment = run.events.findIndex((e) => e.kind === "payment");
  const r = summarize(run.receipt, run.events.toSpliced(payment, 1));
  assert.equal(r.complete, false);
  assert.deepEqual(r.missing, { claims: 0, payments: 1 });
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
