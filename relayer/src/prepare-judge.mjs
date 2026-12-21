// Operator-only Testnet setup. No private inputs are sent to the web app.
import {
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
} from "@stellar/stellar-sdk";
import { server, ROOT_DIR, runPqcKeygen } from "./stellar-client.mjs";
import { randomBytes, createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
const file = (name) => path.join(ROOT_DIR, name);
const read = (name) => JSON.parse(fs.readFileSync(file(name)));
const runtime = read(".env.relayer.json");
const manifest = read("deployment.testnet.json");
const admin = Keypair.fromSecret(runtime.adminSecret);
const usdcIssuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const asset = new Asset("USDC", usdcIssuer);
const wasm = fs.readFileSync(
  file("target/wasm32v1-none/release/passkey_account.wasm"),
);
const sha = (data) => createHash("sha256").update(data).digest("hex");
async function send(kp, op, contract = false) {
  let tx = new TransactionBuilder(await server.getAccount(kp.publicKey()), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(90)
    .build();
  if (contract) tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  const r = await server.sendTransaction(tx);
  if (r.status !== "PENDING") throw Error("Submit " + r.status);
  for (let i = 0; i < 35; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const result = await server.getTransaction(r.hash);
    if (result.status === "SUCCESS") {
      console.log("Confirmed", r.hash);
      return r.hash;
    }
    if (result.status === "FAILED") throw Error("Failed " + r.hash);
  }
  throw Error("Pending " + r.hash);
}
const upload = await send(admin, Operation.uploadContractWasm({ wasm }), true);
const trusts = await Promise.all(
  runtime.merchants.map(async (m) => {
    const kp = Keypair.fromSecret(m.secret);
    if (kp.publicKey() !== m.address)
      throw Error("Merchant configuration mismatch");
    return send(kp, Operation.changeTrust({ asset }));
  }),
);
const keyFile = file(".env.judge-guardians.json");
if (!fs.existsSync(keyFile)) {
  const keys = Array.from({ length: 3 }, () =>
    runPqcKeygen(randomBytes(32).toString("hex")),
  );
  fs.writeFileSync(keyFile, JSON.stringify(keys), { mode: 0o600, flag: "wx" });
}
const guardians = JSON.parse(fs.readFileSync(keyFile)).map(
  (g) => g.public_key_hex,
);
const config = {
  vault: manifest.contracts.sovereignVault,
  accountWasm: sha(wasm),
  parameters: sha(fs.readFileSync(file("relayer/data/pk.bin"))),
  upload,
  trusts,
  usdcIssuer,
  guardians,
};
// The setup cannot be repeated, so the browser build needs these exact parameters.
fs.copyFileSync(
  file("relayer/data/pk.bin"),
  file("web/public/parameters.bin"),
);
fs.writeFileSync(
  file("web/src/judge.json"),
  JSON.stringify(config, null, 2) + "\n",
);
