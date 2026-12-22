import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { Keypair, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { p256 } from "@noble/curves/nist.js";
import {
  GOOD_FOR,
  estimate,
  isApproved,
  packPayment,
  readPayment,
  signPayment,
  signatureOf,
} from "../src/offline.js";
import { url64 } from "../src/packet.js";

const vault = StrKey.encodeContract(Buffer.alloc(32, 7));
const owner = StrKey.encodeContract(Buffer.alloc(32, 9));
const shop = Keypair.random().publicKey();
const bill = {
  program: 123456789012,
  shop,
  amount: 95000000n,
  reference: 987654321,
};
const b = xdr.ScVal.scvBytes;
const answer = (kind, ...parts) => ({
  signatureScVal: xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol(kind),
    ...parts.map((p) => b(p)),
  ]),
});

/** A household whose phone holds the key. */
function device() {
  const secret = p256.utils.randomSecretKey();
  return {
    account: { publicKey: p256.getPublicKey(secret, false), origin: "" },
    signer: async (_, payload) =>
      answer("Device", p256.sign(payload, secret, { prehash: false })),
  };
}
/** A household that approves with a passkey, as an authenticator answers. */
function passkey({ flags = 5, at = "https://aid.example" } = {}) {
  const secret = p256.utils.randomSecretKey();
  const origin = "https://aid.example",
    rpHash = hash(Buffer.from("aid.example"));
  return {
    account: { publicKey: p256.getPublicKey(secret, false), origin, rpHash },
    signer: async (_, payload) => {
      const auth = Buffer.concat([rpHash, Buffer.from([flags, 0, 0, 0, 1])]);
      const client = Buffer.from(
        `{"type":"webauthn.get","challenge":"${url64(payload)}","origin":"${at}","crossOrigin":false}`,
      );
      const digest = hash(Buffer.concat([auth, hash(client)]));
      return answer(
        "WebAuthn",
        auth,
        client,
        p256.sign(digest, secret, { prehash: false }),
      );
    },
  };
}
const travel = (p) => readPayment("Text around it " + packPayment(p) + " end");

for (const [name, make] of [
  ["a phone's own key", device],
  ["a passkey", passkey],
])
  test(`${name} can approve a bill that a shop checks offline`, async () => {
    const { account, signer } = make();
    const signed = await signPayment(vault, bill, { owner, signer, now: 1000 });
    const p = travel(signed);
    assert.deepEqual(p, signed);
    assert.equal(p.until, 1000 + GOOD_FOR);
    assert(packPayment(p).length < 900);
    assert(isApproved(vault, p, account));

    const other = StrKey.encodeContract(Buffer.alloc(32, 1));
    for (const change of [
      { amount: "95000001" },
      { reference: 1 },
      { program: 5 },
      { shop: Keypair.random().publicKey() },
      { owner: other },
      { until: p.until + 1 },
      { nonce: "1" },
    ])
      assert(!isApproved(vault, { ...p, ...change }, account), change);
    assert(!isApproved(other, p, account), "another vault");
    assert(!isApproved(vault, p, make().account), "another key");
  });

test("a passkey answer from elsewhere or without its owner is refused", async () => {
  for (const wrong of [{ at: "https://aid.example.evil" }, { flags: 1 }]) {
    const { account, signer } = passkey(wrong);
    const p = await signPayment(vault, bill, { owner, signer, now: 1 });
    assert(!isApproved(vault, p, account));
  }
  // A key account must not accept a passkey answer, nor the reverse.
  const key = device(),
    biometric = passkey();
  const p = await signPayment(vault, bill, {
    owner,
    signer: key.signer,
    now: 1,
  });
  assert(!isApproved(vault, p, { ...key.account, origin: "https://x" }));
  assert(!isApproved(vault, p, biometric.account));
});

test("a pass proves its limits with the household's own signature", async () => {
  const { account, signer } = device();
  const pair = Keypair.random();
  const { grantEntry } = await import("../src/offline.js");
  const grant = {
    limit: "150000000",
    uses: 2,
    expires: 1900000000,
    nonce: "-77",
    until: 5000,
  };
  const unsigned = { ...bill, owner };
  const { buildAuthorizationEntryPreimage, Networks } =
    await import("@stellar/stellar-sdk");
  const preimage = buildAuthorizationEntryPreimage(
    grantEntry(unsigned, pair.rawPublicKey(), grant),
    grant.until,
    Networks.TESTNET,
  );
  grant.by = signatureOf(
    (await signer(preimage, hash(preimage.toXdr()))).signatureScVal,
  );
  const signed = await signPayment(vault, bill, {
    owner,
    grant,
    now: 1000,
    signer: async (_, payload) =>
      answer("DelegatedSession", pair.rawPublicKey(), pair.sign(payload)),
  });
  const p = travel(signed);
  assert.deepEqual(p, signed);
  assert(isApproved(vault, p, account));
  for (const change of [
    { limit: "150000001" },
    { uses: 3 },
    { expires: grant.expires + 1 },
  ])
    assert(
      !isApproved(vault, { ...p, grant: { ...grant, ...change } }, account),
    );
  assert(!isApproved(vault, p, device().account));
  // A pass without the household's signature is not a complete approval.
  assert.throws(() => travel({ ...signed, grant: undefined }), /complete/);
});

test("damaged text is refused, and the ledger is estimated from the clock", () => {
  for (const text of ["", "sro1.", "sro1.AAAA.d~AA", "hello sro1.x.y.z"])
    assert.throws(() => readPayment(text), /not a complete approval/);
  const now = estimate({ ledger: 100, time: Date.now() - 50000 });
  assert(now === 110 || now === 111);
  assert.equal(estimate({ ledger: 100, time: Date.now() + 9e6 }), 100);
});
