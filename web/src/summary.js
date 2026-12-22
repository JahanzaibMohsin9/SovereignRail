// Turns vault totals and public events into the figures of a donor report.
const toUnits = (amount) => {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
};
const toAmount = (n) =>
  String(n / 10000000n) + "." + String(n % 10000000n).padStart(7, "0");
/** Everything the report shows, exact and complete, for another tool to check. */
export function auditBundle({ data, report, donors, shops, contract, at }) {
  const entry = ({ id, marker, merchant, detail, ...e }) => ({
    ...e,
    ...(marker && { nullifier: marker }),
    ...(merchant && { name: merchant }),
    ...(detail && { subject: detail }),
    time: new Date(e.time * 1000).toISOString(),
  });
  return {
    format: "sovereignrail-audit-1",
    generated: at.toISOString(),
    notice:
      "Test money on Stellar Testnet. Amounts are decimal strings with seven places. No household names are held on the ledger, so none are here.",
    verify: [
      "Every hash is a transaction on " + data.network + ".",
      `Call get_program(${data.program}) on ${data.vault} for the same totals.`,
      "funded = settled + outstanding + unclaimed + returned.",
      "The settled payments below add up to totals.settled when listing.complete is true.",
    ],
    contract,
    totals: data,
    listing: {
      complete: report.complete,
      missingClaims: report.missing.claims,
      missingPayments: report.missing.payments,
      missingGuardianActions: report.missing.decisions,
    },
    donors,
    // Null when a list could not be read, so it is never mistaken for empty.
    shops: shops?.map((s) => ({ ...s, settled: s.settled.toFixed(7) })) || null,
    days: report.days,
    entries: report.events.map(entry),
    guardianActions: report.guardian.map(entry),
    refunds: report.refunds.map(entry),
  };
}
const dayOf = (time) => {
  const d = new Date(time * 1000);
  const two = (n) => String(n).padStart(2, "0");
  return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join("-");
};

export function summarize(data, events) {
  const byTime = [...events].sort((a, b) => a.time - b.time);
  const ordered = byTime.filter((e) => ["claim", "payment"].includes(e.kind));
  const shops = new Map(),
    days = new Map();
  let listed = 0n;
  for (const e of ordered) {
    const day = days.get(dayOf(e.time)) || { claims: 0, payments: 0, paid: 0n };
    if (e.kind === "claim") day.claims++;
    else {
      const amount = toUnits(e.amount);
      // Two shops may share a name, but never an address.
      const key = e.shop || e.merchant;
      const shop = shops.get(key) || {
        name: e.merchant,
        ...(e.category && { category: e.category }),
        payments: 0,
        paid: 0n,
      };
      shop.payments++;
      shop.paid += amount;
      shops.set(key, shop);
      day.payments++;
      day.paid += amount;
      listed += amount;
    }
    days.set(dayOf(e.time), day);
  }
  const claims = ordered.filter((e) => e.kind === "claim").length;
  const payments = ordered.length - claims;
  const guardian = byTime.filter((e) => e.kind === "guardian");
  return {
    events: ordered,
    guardian,
    refunds: byTime.filter((e) => e.kind === "refund"),
    shops: [...shops.values()]
      .map((v) => ({ ...v, paid: toAmount(v.paid) }))
      .sort((a, b) => b.paid - a.paid),
    days: [...days].map(([date, v]) => ({
      date,
      ...v,
      paid: toAmount(v.paid),
    })),
    first: ordered[0]?.time,
    last: ordered.at(-1)?.time,
    // Money given that no household has spent yet, wherever it sits.
    remaining: toAmount(toUnits(data.unclaimed) + toUnits(data.outstanding)),
    missing: {
      claims: Number(data.claims) - claims,
      payments: Number(data.payments) - payments,
      // Every guardian decision uses one number, so a gap in them shows.
      decisions: Math.max(0, (data.decisions || 0) - guardian.length),
    },
    complete:
      String(claims) === data.claims &&
      String(payments) === data.payments &&
      listed === toUnits(data.settled),
  };
}
