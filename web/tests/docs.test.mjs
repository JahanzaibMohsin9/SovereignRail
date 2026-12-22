import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) =>
  fs.readFileSync(new URL("../../" + file, import.meta.url), "utf8");

test("the threat model only names tests that exist", () => {
  const unit = fs
    .readdirSync(new URL(".", import.meta.url))
    .filter((f) => f.endsWith(".mjs"));
  const code = [
    read("contracts/sovereign-vault/src/test.rs"),
    read("contracts/passkey-account/src/lib.rs"),
    read("zk-prover/src/request.rs"),
    ...unit.map((f) => read("web/tests/" + f)),
  ].join("\n");
  const rows = read("docs/SECURITY.md")
    .split("## Threats")[1]
    .split("## What is not")[0]
    .split("\n")
    .filter((line) => line.startsWith("| **"));
  assert(rows.length > 20);
  for (const row of rows) {
    const named = [
      ...row
        .split("|")
        .at(-2)
        .matchAll(/`([^`]+)`/g),
    ];
    assert(named.length, "no test for " + row);
    for (const [, name] of named)
      assert(
        unit.includes(name) ||
          code.includes(`fn ${name}()`) ||
          code.includes(`test("${name}"`),
        name + " does not exist",
      );
  }
});

test("the README and the app name the vault that is deployed", () => {
  const { contracts } = JSON.parse(read("deployment.testnet.json"));
  const { vault } = JSON.parse(read("web/src/judge.json"));
  assert.equal(vault, contracts.sovereignVault);
  assert.deepEqual(
    [...new Set(read("README.md").match(/\bC[A-Z2-7]{55}\b/g))],
    [vault],
  );
  for (const run of ["agency", "guardian", "xlm", "usdc"])
    assert.equal(
      JSON.parse(read(`web/src/${run}-run.json`)).receipt.vault,
      vault,
      run,
    );
});
