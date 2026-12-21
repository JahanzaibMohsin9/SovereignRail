// Optional local, read-only API for operators. The browser app is standalone.
// No HTTP process loads a signing key, a credential or the private deployment.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { nativeToScVal } from "@stellar/stellar-sdk";
import { ROOT_DIR, readContract, serializeBigInts } from "./stellar-client.mjs";
const manifest = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "deployment.testnet.json")),
);
const app = express();
app.disable("x-powered-by");
app.get("/api/health", (_, res) =>
  res.json({
    ok: true,
    network: manifest.network,
    contracts: manifest.contracts,
    readOnly: true,
  }),
);
app.get("/api/state", async (req, res) => {
  const ids = req.query.program
    ? [String(req.query.program)]
    : Object.keys(manifest.programs);
  if (ids.some((x) => !/^\d{1,19}$/.test(x)))
    return res.status(400).json({ error: "Invalid program number" });
  const read = (method, args = []) =>
    readContract({
      contractId: manifest.contracts.sovereignVault,
      method,
      args,
      sourcePublicKey: manifest.merchants[0].address,
    });
  try {
    const programs = await Promise.all(
      ids.map(async (id) => {
        const args = [nativeToScVal(BigInt(id), { type: "u64" })];
        const [p, utilization] = await Promise.all([
          read("get_program", args),
          read("get_utilization_bps", args),
        ]);
        return {
          id,
          name: p.name,
          token: p.token,
          claims: p.claims_count,
          redemptions: p.redemptions_count,
          funded: p.total_funded,
          claimed: p.total_claimed,
          settled: p.total_redeemed,
          returned: p.total_clawed_back,
          paused: p.paused,
          utilization,
        };
      }),
    );
    // Per-program amounts only. Global token totals can mix XLM and USDC.
    res.json(serializeBigInts({ network: manifest.network, programs }));
  } catch {
    res.status(502).json({ error: "Unable to read requested Testnet program" });
  }
});
app.listen(Number(process.env.PORT || 8787), "127.0.0.1", () =>
  console.log("Read-only Testnet API ready"),
);
