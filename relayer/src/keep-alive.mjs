// Keep the recorded evidence readable. Testnet archives an unused entry after
// about a week, so this extends every entry that a recorded transaction used.
// Anyone can run it. A new Testnet account pays, and no contract is called.
//   npm run keep:alive --prefix relayer -- [days] [most XLM for one transaction]
import fs from "node:fs";
import path from "node:path";
import {
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  NETWORK_PASSPHRASE,
  ROOT_DIR,
  fundWithFriendbot,
  server,
  submit,
} from "./stellar-client.mjs";

const [days = 45, most = 2000] = process.argv.slice(2).map(Number);
const LEDGERS = days * 17_280;
const BATCH = 40;

const hashes = new Set(
  ["xlm", "usdc", "agency", "guardian", "cofund"].flatMap((name) =>
    fs
      .readFileSync(
        path.join(ROOT_DIR, "web", "src", name + "-run.json"),
        "utf8",
      )
      .match(/(?<="hash": ")[0-9a-f]{64}/g),
  ),
);
async function footprint(hash) {
  const url = "https://horizon-testnet.stellar.org/transactions/" + hash;
  for (let n = 1; ; n++)
    try {
      const { envelope_xdr } = await (await fetch(url)).json();
      const tx = TransactionBuilder.fromXDR(envelope_xdr, NETWORK_PASSPHRASE);
      const { ext } = (tx.innerTransaction || tx).toEnvelope().value.tx;
      if (ext.type !== "sorobanData") return [];
      const { readOnly, readWrite } = ext.value.resources.footprint;
      return [...readOnly, ...readWrite];
    } catch (e) {
      if (n === 5) throw e;
      await new Promise((resolve) => setTimeout(resolve, 1500 * n));
    }
}
const keys = new Map();
const queue = [...hashes];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let hash; (hash = queue.pop());)
      for (const key of await footprint(hash))
        if (
          key.type === "contractCode" ||
          key.value.durability?.name === "persistent" ||
          key.value.durability === "persistent"
        )
          keys.set(key.toXdr("base64"), key);
  }),
);

const all = [...keys.values()];
const ending = [];
for (let i = 0; i < all.length; i += 100) {
  const part = all.slice(i, i + 100);
  const { entries, latestLedger } = await server.getLedgerEntries(...part);
  for (const { key, liveUntilLedgerSeq } of entries)
    // Skip what already lasts nearly as long, so a second run costs little.
    if (liveUntilLedgerSeq - latestLedger < LEDGERS * 0.9) ending.push(key);
}
console.log(
  `${hashes.size} transactions used ${all.length} lasting entries. ${ending.length} end within ${days} days.`,
);
if (!ending.length) process.exit();

const payer = Keypair.random();
await fundWithFriendbot(payer.publicKey());
const code = ending.filter((key) => key.type === "contractCode");
const data = ending.filter((key) => key.type !== "contractCode");
const batches = code.map((key) => [key]);
for (let i = 0; i < data.length; i += BATCH)
  batches.unshift(data.slice(i, i + BATCH));
for (const batch of batches) {
  const what =
    batch[0].type === "contractCode"
      ? "contract code"
      : `${batch.length} entries`;
  const tx = new TransactionBuilder(
    await server.getAccount(payer.publicKey()),
    {
      fee: "100000",
      networkPassphrase: NETWORK_PASSPHRASE,
    },
  )
    .addOperation(Operation.extendFootprintTtl({ extendTo: LEDGERS }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(batch).build())
    .setTimeout(90)
    .build();
  const { minResourceFee, error } = await server.simulateTransaction(tx);
  if (error) throw Error(error);
  const price = Number(minResourceFee) / 1e7;
  if (price > most) {
    console.log(`Skipped ${what}: ${price.toFixed(1)} XLM is over ${most}.`);
    continue;
  }
  const { txHash } = await submit(tx, [payer], "extend " + what);
  console.log(
    `Kept ${what} for ${days} days: ${price.toFixed(1)} XLM, ${txHash}`,
  );
}
