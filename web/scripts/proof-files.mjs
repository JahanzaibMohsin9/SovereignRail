// The files that make proofs in the browser, and how to recognize them.
import { createHash } from "node:crypto";
import fs from "node:fs";

const root = new URL("../../", import.meta.url);
export const at = (path) => new URL(path, root);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const json = (path) => JSON.parse(fs.readFileSync(at(path), "utf8"));

export const PROVER = "web/public/prover.wasm";
export const PARAMETERS = "web/public/parameters.bin";
/** Hashes of the committed prover and of the Rust source it was built from. */
export const RECORD = "web/scripts/prover.json";

export const digest = (path) =>
  fs.existsSync(at(path)) ? sha256(fs.readFileSync(at(path))) : null;

/** One hash for the prover's source. Line endings differ between systems. */
export function sourceDigest() {
  const files = fs
    .readdirSync(at("zk-prover/src"))
    .filter((name) => name.endsWith(".rs"))
    .sort()
    .map((name) => "zk-prover/src/" + name);
  return sha256(
    ["Cargo.lock", "Cargo.toml", "zk-prover/Cargo.toml", ...files]
      .map((path) => {
        const text = fs.readFileSync(at(path), "utf8");
        return path + "\n" + text.replace(/\r\n/g, "\n");
      })
      .join("\n"),
  );
}

/** Why the proof files cannot be used, or nothing when they can. */
export function problem() {
  if (digest(PARAMETERS) !== json("web/src/judge.json").parameters)
    return `${PARAMETERS} is missing or does not match web/src/judge.json. Restore it with: git checkout ${PARAMETERS}`;
  const { wasm, source } = json(RECORD);
  if (digest(PROVER) !== wasm)
    return `${PROVER} is missing or changed. Restore it with: git checkout ${PROVER} ${RECORD}`;
  if (sourceDigest() !== source)
    return "The prover's Rust source changed. Build it with: npm run proof --prefix web";
}
