import { test } from "node:test";
import assert from "node:assert/strict";
import {
  billLink,
  enrollCode,
  fingerprint,
  frameReader,
  packKey,
  packRequest,
  packShop,
  readBill,
  readEnrollCode,
  readKey,
  readRequest,
  readShop,
  stillDue,
  toFrames,
} from "../src/packet.js";

const vault = "C" + "A".repeat(55);
const shop = "G" + "B".repeat(55);
const key = "0c".repeat(2592);
const signature = "ab".repeat(4627);
const request = {
  vault,
  program: 281474976710655,
  nonce: 3,
  steps: [
    {
      change: {
        kind: "shop",
        address: shop,
        name: "Café Zoë",
        category: 1,
        active: true,
      },
      message: "00ff",
    },
  ],
  approvals: { 0: { key, signatures: [signature] } },
  names: ["Relief agency", "Auditor", "Donor"],
};

test("a request survives a link, a chat message and a file", () => {
  const text = packRequest(request);
  const { steps, ...rest } = request;
  const want = {
    ...rest,
    changes: steps.map((s) => s.change),
    messages: ["00ff"],
  };
  for (const wrap of [
    text,
    `https://example.org/?guardian#${text}`,
    `Please sign: ${text} thanks`,
    JSON.stringify({ request: text }, null, 2),
  ])
    assert.deepEqual(readRequest(wrap), want);
});

test("cut, altered and unknown requests are refused", () => {
  const text = packRequest(request);
  for (const bad of ["", "hello", text.slice(0, -40), text.slice(0, 60)])
    assert.throws(() => readRequest(bad), /incomplete/);
  for (const change of [
    { kind: "drain" },
    { kind: "constructor" },
    { kind: "cancel", markers: [] },
    { kind: "round", root: "00", epoch: 2 },
  ]) {
    const steps = [{ change, message: "00" }];
    assert.throws(
      () => readRequest(packRequest({ ...request, steps })),
      /incomplete/,
    );
  }
});

test("a loop of QR codes can be read from any point", () => {
  const text = packRequest(request);
  const frames = toFrames(text);
  assert(frames.length > 5);
  const read = frameReader();
  const order = [...frames.slice(4), ...frames.slice(0, 4)];
  const seen = order.map((f) => read(f).text);
  assert.equal(seen.pop(), text);
  assert(seen.every((t) => t === null));
  assert.equal(read("https://example.org"), null);
  // A different request in front of the camera starts again.
  assert.equal(read(toFrames("x".repeat(2000))[0]).got, 1);
});

test("guardian keys keep their name and have a short fingerprint", async () => {
  assert.deepEqual(readKey("  " + packKey({ name: "Auditor", key }) + "\n"), {
    name: "Auditor",
    key,
  });
  assert.throws(() => readKey(packKey({ name: "x", key: "0c" })), /complete/);
  assert.match(await fingerprint(key), /^([0-9a-f]{4} ){3}[0-9a-f]{4}$/);
});

test("enrollment codes carry a commitment the circuit accepts", () => {
  const commitment = "2a".repeat(32);
  const code = enrollCode({ commitment, label: "Família 7" });
  assert.deepEqual(readEnrollCode("row: " + code), {
    commitment,
    label: "Família 7",
  });
  assert.equal(readEnrollCode(enrollCode({ commitment })).label, "");
  for (const bad of ["00", "ff"])
    assert.throws(
      () => readEnrollCode(enrollCode({ commitment: bad.repeat(32) })),
      /damaged/,
    );
  assert.throws(() => readEnrollCode("sre1.abcd"), /incomplete/);
});

test("bills and shop details are checked", () => {
  globalThis.location = { origin: "https://example.org" };
  const bill = {
    program: 7,
    shop,
    amount: 125000000n,
    reference: 9,
    expires: 5,
  };
  assert.deepEqual(readBill(billLink(bill)), { ...bill, amount: 12.5 });
  for (const change of [{ amount: 0 }, { amount: -5 }, { reference: 0 }])
    assert.throws(() => readBill(billLink({ ...bill, ...change })), /bill/);
  const details = { name: "Corner Bakery", category: 1, address: shop };
  assert.deepEqual(readShop(packShop(details)), details);
  assert.throws(() => readShop("srs1.abc"), /incomplete/);
});

test("a bill that was lowered before it was paid is never settled", () => {
  const bill = { amount: "900000000" };
  assert.equal(stillDue(bill, 0.0001), 89.9999);
  assert.equal(stillDue(bill, 89.9999999), 0.0000001);
  assert.equal(stillDue(bill, 90), null);
  // Sums that binary fractions cannot hold exactly.
  assert.equal(stillDue({ amount: 3000000n }, 0.1 + 0.2), null);
  assert.equal(stillDue({ amount: 1n }, 1e-7), null);
});
