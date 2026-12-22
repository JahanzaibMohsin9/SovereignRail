// Payments approved without a connection. A voucher signs the same Soroban
// authorization it would sign online, the shop checks it with nothing but
// arithmetic, and the vault checks it once more when the shop is back online.
// Nothing in this file touches the network.
import { Buffer } from "buffer";
import {
  Address,
  Networks,
  StrKey,
  buildAuthorizationEntryPreimage,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { ed25519 } from "@noble/curves/ed25519.js";
import { p256 } from "@noble/curves/nist.js";
import { fromUrl64, url64 } from "./packet.js";
import { phrase } from "./i18n.js";

const net = Networks.TESTNET;
const LEDGER_SECONDS = 5;
/** An approval lapses after a day, so unspent money is never held for long. */
export const GOOD_FOR = 17280;
/** What the ledger number should be by now, from the last one that was read. */
export const estimate = ({ ledger, time }) =>
  ledger + Math.max(0, Math.floor((Date.now() - time) / 1000 / LEDGER_SECONDS));

const scv = (value, type) => nativeToScVal(value, { type });
const address = (a) => new Address(a).toScVal();
const bytes = (b) => xdr.ScVal.scvBytes(b);

// --- The two calls a signature can cover ---

const spend = (vault, p) => ({
  contract: vault,
  method: "redeem_voucher",
  args: [
    scv(BigInt(p.program), "u64"),
    address(p.owner),
    address(p.shop),
    scv(BigInt(p.amount), "i128"),
    scv(BigInt(p.reference), "u64"),
  ],
});
/** How the household allowed a pass. Its signature is proof of the limits. */
const allow = (p, key, g) => ({
  contract: p.owner,
  method: "grant_session_key",
  args: [
    bytes(key),
    scv(BigInt(p.program), "u64"),
    address(p.shop),
    scv(BigInt(g.limit), "i128"),
    scv(g.uses, "u32"),
    scv(BigInt(g.expires), "u64"),
  ],
});

const kinds = { d: "Device", w: "WebAuthn", p: "DelegatedSession" };
export const signatureOf = (scVal) => {
  const [kind, ...parts] = scValToNative(scVal);
  return {
    kind: Object.keys(kinds).find((k) => kinds[k] === kind),
    parts: parts.map((p) => Buffer.from(p)),
  };
};
const toScVal = ({ kind, parts }) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kinds[kind]), ...parts.map(bytes)]);

/** `by` is left out while the entry is still waiting for its signature. */
function entry({ contract, method, args }, { owner, nonce, until, by }) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: new Address(owner).toScAddress(),
        nonce: BigInt(nonce),
        signatureExpirationLedger: until,
        signature: by ? toScVal(by) : xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: new Address(contract).toScAddress(),
            functionName: method,
            args,
          }),
        ),
      subInvocations: [],
    }),
  });
}
/** The household's permission for a pass, to sign or to check. */
export const grantEntry = (p, key, g) =>
  entry(allow(p, key, g), { ...g, owner: p.owner });
/** What a signed entry proves: its nonce, its last ledger and the signature. */
export function proofOf({ credentials }) {
  const { nonce, signatureExpirationLedger, signature } = credentials.addressV2;
  return {
    nonce: String(nonce),
    until: signatureExpirationLedger,
    by: signatureOf(signature),
  };
}
/** The payment as the vault takes it. */
export const paymentEntry = (vault, p) => entry(spend(vault, p), p);

const newNonce = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(8))).readBigInt64BE();

/** Approve a bill. `signer` is the voucher's own key, passkey or pass. */
export async function signPayment(vault, bill, { owner, signer, grant, now }) {
  const p = {
    program: bill.program,
    owner,
    shop: bill.shop,
    amount: String(bill.amount),
    reference: bill.reference,
    nonce: String(newNonce()),
    until: now + GOOD_FOR,
    ...(grant && { grant }),
  };
  const preimage = buildAuthorizationEntryPreimage(
    paymentEntry(vault, p),
    p.until,
    net,
  );
  const { signatureScVal } = await signer(
    preimage,
    Uint8Array.from(hash(preimage.toXdr())),
  );
  return { ...p, by: signatureOf(signatureScVal) };
}

// --- Checking a signature against what Stellar knows about the account ---

const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const p256Ok = (signature, digest, key) =>
  p256.verify(signature, digest, key, { prehash: false, lowS: true });

/** The same rules as the household's account contract, in the same order. */
function signedBy({ kind, parts }, payload, account) {
  if (kind === "d")
    return !account.origin && p256Ok(parts[0], payload, account.publicKey);
  if (kind !== "w" || !account.origin) return false;
  const [auth, client, signature] = parts;
  const start = `{"type":"webauthn.get","challenge":"${url64(payload)}","origin":"${account.origin}","crossOrigin":false`;
  const text = client.toString();
  return (
    auth.length >= 37 &&
    same(auth.subarray(0, 32), account.rpHash) &&
    (auth[32] & 5) === 5 &&
    text.startsWith(start) &&
    /[},]/.test(text[start.length]) &&
    p256Ok(
      signature,
      hash(Buffer.concat([auth, Buffer.from(hash(client))])),
      account.publicKey,
    )
  );
}
const payloadOf = (call, proof) =>
  hash(
    buildAuthorizationEntryPreimage(
      entry(call, proof),
      proof.until,
      net,
    ).toXdr(),
  );

/**
 * Was this payment approved by the account's owner, or by a pass the owner
 * limited? `account` holds the public key that Stellar has for the owner.
 */
export function isApproved(vault, p, account) {
  try {
    const payload = payloadOf(spend(vault, p), p);
    if (p.by.kind !== "p") return signedBy(p.by, payload, account);
    const [key, signature] = p.by.parts,
      { grant } = p;
    return (
      ed25519.verify(signature, payload, key) &&
      signedBy(
        grant.by,
        payloadOf(allow(p, key, grant), { ...grant, owner: p.owner }),
        account,
      )
    );
  } catch {
    return false;
  }
}

// --- As text, for a QR code ---

const TAG = "sro1";
const sizes = [6, 8, 6, 8, 4, 32, 32];
const pack = (list) => Buffer.concat(list.map((v) => Buffer.from(v)));
function big(n, size) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt.asUintN(64, BigInt(n)));
  return b.subarray(8 - size);
}
const read = (b) => BigInt("0x" + (Buffer.from(b).toString("hex") || "0"));
const signed64 = (b) => String(BigInt.asIntN(64, read(b)));
const signText = ({ kind, parts }) => [kind, ...parts.map(url64)].join("~");
const contractOrAccount = (text) =>
  StrKey.isValidContract(text)
    ? [1, StrKey.decodeContract(text)]
    : [0, StrKey.decodeEd25519PublicKey(text)];

export function packPayment(p) {
  // A shop is an ordinary account today, but may be a contract.
  const [type, shop] = contractOrAccount(p.shop);
  const head = pack([
    big(p.program, 6),
    big(p.amount, 8),
    big(p.reference, 6),
    big(p.nonce, 8),
    big(p.until, 4),
    StrKey.decodeContract(p.owner),
    shop,
    [type],
  ]);
  const { grant: g } = p;
  return [TAG, url64(head), signText(p.by), ...(g ? [packGrant(g)] : [])].join(
    ".",
  );
}
export const packGrant = (g) =>
  [
    url64(
      pack([
        big(g.limit, 8),
        big(g.uses, 4),
        big(g.expires, 6),
        big(g.nonce, 8),
        big(g.until, 4),
      ]),
    ),
    signText(g.by),
  ].join("!");

function cut(data, lengths) {
  let at = 0;
  return lengths.map((n) => data.subarray(at, (at += n)));
}
const partSizes = { d: [64], w: [0, 0, 64], p: [32, 64] };
function readSignature(text = "") {
  const [kind, ...rest] = text.split("~");
  const parts = rest.map(fromUrl64),
    expected = Object.hasOwn(partSizes, kind) && partSizes[kind];
  const whole =
    expected &&
    parts.length === expected.length &&
    parts.every((p, i) =>
      expected[i] ? p.length === expected[i] : p.length <= 2048,
    );
  if (!whole) throw Error();
  return { kind, parts };
}
export function readGrant(text) {
  const [head, by] = text.split("!");
  const data = fromUrl64(head);
  if (data.length !== 30) throw Error();
  const [limit, uses, expires, nonce, until] = cut(data, [8, 4, 6, 8, 4]);
  return {
    limit: String(read(limit)),
    uses: Number(read(uses)),
    expires: Number(read(expires)),
    nonce: signed64(nonce),
    until: Number(read(until)),
    by: readSignature(by),
  };
}
export const isPayment = (text) => String(text).includes(TAG + ".");
export function readPayment(text) {
  try {
    const [, head, by, grant] = String(text)
      .match(/sro1\.[\w.~!-]+/)[0]
      .split(".");
    const data = fromUrl64(head);
    if (data.length !== 97) throw Error();
    const [program, amount, reference, nonce, until, owner, shop] = cut(
      data,
      sizes,
    );
    const p = {
      program: Number(read(program)),
      amount: String(read(amount)),
      reference: Number(read(reference)),
      nonce: signed64(nonce),
      until: Number(read(until)),
      owner: StrKey.encodeContract(owner),
      shop: data[96]
        ? StrKey.encodeContract(shop)
        : StrKey.encodeEd25519PublicKey(shop),
      by: readSignature(by),
      ...(grant && { grant: readGrant(grant) }),
    };
    if ((p.by.kind === "p") !== !!p.grant || p.grant?.by.kind === "p")
      throw Error();
    return p;
  } catch {
    throw Error(
      phrase(
        "That is not a complete approval. Ask the customer to show it again.",
      ),
    );
  }
}
