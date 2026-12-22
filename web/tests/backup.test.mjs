import { test } from "node:test";
import assert from "node:assert/strict";
import {
  openBackup,
  openGuardian,
  sealBackup,
  sealGuardian,
} from "../src/backup-file.js";

const vault = "CVAULT";
const session = {
  store: "agency-CVAULT",
  program: 42,
  name: "Riverside flood relief",
  asset: "USDC",
  denomination: 250000000,
  allowed: 3,
  days: 30,
  sponsor: "SPONSOR-KEY",
  source: "GSOURCE",
  log: [{ label: "Funding", hash: "ab", ledger: 1, ms: 5 }],
  households: [
    {
      index: 3,
      name: "Okafor family",
      ref: "HH-1",
      seed: "ab".repeat(16),
      siblings: ["cd".repeat(32)],
    },
  ],
  spares: [{ index: 9, seed: "ef".repeat(16), siblings: [] }],
  cancelled: [{ name: "Okafor family", seed: "12".repeat(16) }],
  cancelCount: 1,
  epoch: 2,
  guardians: [
    "Relief agency",
    "Independent auditor",
    "Donor representative",
  ].map((role, i) => ({
    role,
    seed: String(i).repeat(64),
    key: String(i).repeat(5184),
  })),
};
const password = "correct horse";

test("a backup restores the same program", async () => {
  const { store, ...want } = session;
  const file = await sealBackup(session, vault, password);
  assert.deepEqual(await openBackup(file, vault, password), want);
});

test("a backup keeps what this browser never held out of reach", async () => {
  const { store, ...want } = structuredClone(session);
  // This household and these guardians hold their own secrets.
  delete want.households[0].seed;
  want.households[0].commitment = "0a".repeat(32);
  for (const g of want.guardians.slice(1)) delete g.seed;
  const file = await sealBackup(want, vault, password);
  assert.deepEqual(await openBackup(file, vault, password), want);
});

test("a guardian key file is a different kind of file", async () => {
  const { role: name, seed, key } = session.guardians[1];
  const file = await sealGuardian({ name, seed, key }, vault, password);
  assert.deepEqual(await openGuardian(file, vault, password), {
    name,
    seed,
    key,
  });
  await assert.rejects(openBackup(file, vault, password), /not an agency/);
  await assert.rejects(openGuardian(file, "COTHER", password), /different/);
});

test("the file shows no names, codes or keys", async () => {
  const file = await sealBackup(session, vault, password);
  for (const word of [
    "Okafor",
    "HH-1",
    "Riverside",
    "SPONSOR",
    "abababab",
    "auditor",
  ])
    assert(!file.includes(word), word);
});

test("wrong passwords, altered files and other vaults are refused", async () => {
  const file = await sealBackup(session, vault, password);
  await assert.rejects(
    openBackup(file, vault, "wrong horse"),
    /Wrong password/,
  );
  await assert.rejects(openBackup(file, "COTHER", password), /different vault/);
  await assert.rejects(openBackup("{}", vault, password), /not an agency/);
  await assert.rejects(openBackup("no", vault, password), /not an agency/);
  const altered = JSON.parse(file);
  altered.data = "AAAA" + altered.data.slice(4);
  await assert.rejects(
    openBackup(JSON.stringify(altered), vault, password),
    /Wrong password/,
  );
  await assert.rejects(sealBackup(session, vault, "short"), /at least 8/);
  for (const change of [
    { program: "x" },
    { spares: undefined },
    { guardians: session.guardians.slice(1) },
    { households: [{ ...session.households[0], index: 4096 }] },
  ]) {
    const broken = await sealBackup({ ...session, ...change }, vault, password);
    await assert.rejects(openBackup(broken, vault, password), /incomplete/);
  }
});
