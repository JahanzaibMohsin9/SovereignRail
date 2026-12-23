// npm run judge: checks SovereignRail's recorded Testnet evidence from scratch.
// It uses only Stellar's public servers and independent cryptography libraries.
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => JSON.parse(fs.readFileSync(new URL(path, root), "utf8"));
if (!fs.existsSync(new URL("web/node_modules/@noble/post-quantum", root))) {
  console.error("First install the web packages: npm ci --prefix web");
  process.exit(1);
}
const { audit, checks } = await import("../web/src/audit.js");

const config = read("web/src/judge.json");
const run = (name) => read(`web/src/${name}-run.json`);
const evidence = Object.fromEntries(
  ["xlm", "usdc", "agency", "guardian", "cofund"].map((n) => [n, run(n)]),
);
// Compared only when you have built the contract yourself.
const build = new URL(
  "target/wasm32v1-none/release/sovereign_vault.wasm",
  root,
);
const wasm = fs.existsSync(build) ? fs.readFileSync(build) : null;

const color = (code, text) =>
  process.stdout.isTTY && !process.env.NO_COLOR
    ? `\x1b[${code}m${text}\x1b[0m`
    : text;
const badge = {
  pass: color("1;32", "PASS"),
  fail: color("1;31", "FAIL"),
  skip: color("1;33", "SKIP"),
};
/** Break text into lines that fit a terminal next to the badge. */
const wrap = (text) => text.replace(/(.{1,72})(\s|$)/g, "      $1\n").trimEnd();

console.log(`\nSovereignRail on Stellar Testnet\nVault ${config.vault}\n`);
const started = Date.now();
const results = await audit({ config, evidence, wasm });
for (const { state, name, detail, links } of results) {
  console.log(`${badge[state]}  ${name}`);
  console.log(wrap(detail));
  for (const { label, url } of links)
    console.log(
      "      " +
        color(
          2,
          `${label}: ${url.startsWith("/") ? "https://sovereignrail.vercel.app" + url : url}`,
        ),
    );
  console.log();
}
const count = (state) => results.filter((r) => r.state === state).length;
console.log(
  `${count("pass")} of ${checks.length} passed, ${count("fail")} failed, ${count("skip")} skipped in ${((Date.now() - started) / 1000).toFixed(1)} s\n`,
);
// Only a full answer counts as success.
process.exitCode = count("fail") || results.some((r) => r.offline) ? 1 : 0;
