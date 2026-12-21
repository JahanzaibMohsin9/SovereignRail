import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
fs.mkdirSync("web/public", { recursive: true });
const cargo = (args) =>
  execFileSync(
    "cargo",
    ["build", "--locked", "--release", "-p", "zk-prover", ...args],
    { stdio: "inherit" },
  );
cargo(["--lib", "--target", "wasm32-unknown-unknown"]);
fs.copyFileSync(
  "target/wasm32-unknown-unknown/release/zk_prover.wasm",
  "web/public/prover.wasm",
);
const dest = "web/public/parameters.bin";
const digest = () =>
  fs.existsSync(dest) &&
  createHash("sha256").update(fs.readFileSync(dest)).digest("hex");
const expected = JSON.parse(fs.readFileSync("web/src/judge.json")).parameters;
if (digest() !== expected) {
  cargo(["--bin", "zk-prover"]);
  execFileSync(
    "target/release/zk-prover" + (process.platform === "win32" ? ".exe" : ""),
    ["setup", dest, "target/browser-vk.json"],
  );
  if (digest() !== expected)
    throw Error("Parameters do not match the deployed verification key");
}
