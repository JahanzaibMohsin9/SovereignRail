import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
fs.mkdirSync("web/public", { recursive: true });
const cargo = (args) =>
  execFileSync(
    "cargo",
    ["build", "--locked", "--profile", "prover", "-p", "zk-prover", ...args],
    { stdio: "inherit" },
  );
cargo(["--lib", "--target", "wasm32-unknown-unknown"]);
fs.copyFileSync(
  "target/wasm32-unknown-unknown/prover/zk_prover.wasm",
  "web/public/prover.wasm",
);
const dest = "web/public/parameters.bin";
const digest = () =>
  fs.existsSync(dest) &&
  createHash("sha256").update(fs.readFileSync(dest)).digest("hex");
const expected = JSON.parse(fs.readFileSync("web/src/judge.json")).parameters;
if (digest() !== expected)
  throw Error(
    "web/public/parameters.bin is missing or does not match web/src/judge.json",
  );
// Fails if the circuit changed after the vault was deployed.
cargo(["--bin", "zk-prover"]);
execFileSync(
  "target/prover/zk-prover" + (process.platform === "win32" ? ".exe" : ""),
  ["check", dest, "relayer/data/vk.json"],
  { stdio: "inherit" },
);
