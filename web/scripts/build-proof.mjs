// npm run proof: builds the browser's prover from its Rust source, checks it
// against the deployed vault's key and records its hash. Needs Rust.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  at,
  digest,
  PARAMETERS,
  problem,
  PROVER,
  RECORD,
  sourceDigest,
} from "./proof-files.mjs";

const root = fileURLToPath(at(""));
const target = path.resolve(root, process.env.CARGO_TARGET_DIR || "target");
const run = (command, args, env) =>
  execFileSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
const cargo = (args, env) =>
  run(
    "cargo",
    ["build", "--locked", "--profile", "prover", "-p", "zk-prover", ...args],
    env,
  );

// Error messages name source files. Leave out where they are on this computer.
const home = process.env.CARGO_HOME || path.join(os.homedir(), ".cargo");
const hidden = [`${home}=cargo`, `${path.resolve(root)}=sovereignrail`].map(
  (pair) => "--remap-path-prefix=" + pair,
);
try {
  cargo(["--lib", "--target", "wasm32-unknown-unknown"], {
    CARGO_ENCODED_RUSTFLAGS: hidden.join("\x1f"),
  });
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  console.error("\nBuilding the prover needs Rust: https://rustup.rs\n");
  process.exit(1);
}
fs.copyFileSync(
  path.join(target, "wasm32-unknown-unknown/prover/zk_prover.wasm"),
  at(PROVER),
);
fs.writeFileSync(
  at(RECORD),
  JSON.stringify({ wasm: digest(PROVER), source: sourceDigest() }, null, 2) +
    "\n",
);
const found = problem();
if (found) throw Error(found);
// Fails if the circuit changed after the vault was deployed.
cargo(["--bin", "zk-prover"]);
run(
  path.join(
    target,
    "prover",
    "zk-prover" + (process.platform === "win32" ? ".exe" : ""),
  ),
  ["check", PARAMETERS, "relayer/data/vk.json"],
);
