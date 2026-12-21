import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { cardKeys } from "../src/card.js";

test("a card always leads to the same account and a working key", async () => {
  const [a, b, other] = await Promise.all(
    ["ab", "ab", "cd"].map((s) => cardKeys(s.repeat(16))),
  );
  assert.equal(a.owner, b.owner);
  assert.equal(a.source, b.source);
  assert.notEqual(a.owner, other.owner);
  assert.match(a.owner, /^C[A-Z2-7]{55}$/);
  const data = Buffer.from("purchase");
  const algorithm = { name: "ECDSA", hash: "SHA-256", namedCurve: "P-256" };
  const signature = await crypto.subtle.sign(algorithm, a.identity.key, data);
  const publicKey = await crypto.subtle.importKey(
    "raw",
    b.identity.publicKey,
    algorithm,
    true,
    ["verify"],
  );
  assert(await crypto.subtle.verify(algorithm, publicKey, signature, data));
  assert.equal(a.identity.key.extractable, false);
});
