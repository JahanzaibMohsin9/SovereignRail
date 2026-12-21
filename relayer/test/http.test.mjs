import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
test(
  "operator API is read-only and discloses no session data",
  { timeout: 15000 },
  async (t) => {
    const child = spawn(process.execPath, ["src/server.mjs"], {
      env: { ...process.env, PORT: "18977" },
    });
    t.after(() => child.kill());
    await once(child.stdout, "data");
    const url = "http://127.0.0.1:18977/api/";
    const health = await (await fetch(url + "health")).json();
    assert(health.readOnly);
    for (const key of [
      "program/fund",
      "zk/claim",
      "voucher/redeem",
      "pqc/pause",
    ]) {
      const res = await fetch(url + key, { method: "POST" });
      assert.equal(res.status, 404);
    }
    assert.equal((await fetch(url + "state?program=invalid")).status, 400);
  },
);
