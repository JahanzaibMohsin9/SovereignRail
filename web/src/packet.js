// Text that people pass between devices: guardian keys, signing requests,
// enrollment codes, shop details and bills. There is no server in between, so
// each reader checks the shape of what it is given.
import { phrase } from "./i18n.js";
import { Buffer } from "buffer";

// The order of the BN254 scalar field. A commitment is always below it.
const FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

export const url64 = (data) =>
  Buffer.from(data)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const fromUrl64 = (text) =>
  /^[\w-]+$/.test(text)
    ? Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64")
    : Buffer.alloc(0);
const seal = (value) => url64(JSON.stringify(value));
function unseal(text) {
  try {
    return JSON.parse(fromUrl64(text).toString());
  } catch {
    return null;
  }
}
const isHex = (v, bytes) =>
  typeof v === "string" && v.length === bytes * 2 && /^[0-9a-f]+$/.test(v);
const isText = (v, length) =>
  typeof v === "string" && v.length > 0 && v.length <= length;
const isAddress = (v) => /^[GC][A-Z2-7]{55}$/.test(v);

/** Codes arrive inside links, files and chat messages, so look for them. */
const find = (text, tag) =>
  String(text)
    .match(new RegExp(tag + "\\.[\\w.~-]+"))?.[0]
    .split(".") || [];

// --- Guardians ---

const KEY_BYTES = 2592,
  SIGNATURE_BYTES = 4627;

export const packKey = ({ name, key }) =>
  ["srk1", seal([name]), url64(Buffer.from(key, "hex"))].join(".");
export function readKey(text) {
  const [, head, body] = find(text, "srk1");
  const [name] = (head && unseal(head)) || [];
  const key = body && fromUrl64(body).toString("hex");
  if (!isText(name, 60) || !isHex(key, KEY_BYTES))
    throw Error("That is not a complete guardian key. Copy it again.");
  return { name, key };
}
/** What the vault stores in place of a guardian's 2,592-byte key. */
export const keyHash = async (key) =>
  Buffer.from(
    await crypto.subtle.digest("SHA-256", Buffer.from(key, "hex")),
  ).toString("hex");
/** Its start, which two people can compare by reading it aloud. */
export const fingerprint = async (key) =>
  (await keyHash(key)).slice(0, 16).match(/.{4}/g).join(" ");

const changes = {
  pause: (c) => typeof c.paused === "boolean",
  cancel: (c) =>
    Array.isArray(c.markers) &&
    c.markers.length > 0 &&
    c.markers.length <= 20 &&
    c.markers.every((m) => isHex(m, 32)),
  round: (c) => isHex(c.root, 32) && Number.isSafeInteger(c.epoch),
  close: () => true,
  shop: (c) =>
    isAddress(c.address) &&
    isText(c.name, 64) &&
    Number.isInteger(c.category) &&
    typeof c.active === "boolean",
};
/**
 * One request for guardians to sign: which program, what should change, the
 * bytes each signature covers, and the keys and signatures collected so far.
 */
export function packRequest({
  vault,
  program,
  nonce,
  steps,
  approvals,
  names,
}) {
  const head = [
    vault,
    program,
    nonce,
    steps.map((s) => s.change),
    steps.map((s) => s.message),
    names,
  ];
  const signed = Object.entries(approvals).map(([index, { key, signatures }]) =>
    [
      index,
      ...[key, ...signatures].map((s) => url64(Buffer.from(s, "hex"))),
    ].join("~"),
  );
  return ["srp1", seal(head), ...signed].join(".");
}
export function readRequest(text) {
  const [, head, ...signed] = find(text, "srp1");
  const [vault, program, nonce, list, messages, names] =
    (head && unseal(head)) || [];
  const approvals = {};
  for (const part of signed) {
    const [index, ...packed] = part.split("~");
    const [key, ...signatures] = packed.map((s) =>
      fromUrl64(s).toString("hex"),
    );
    approvals[Number(index)] = { key, signatures };
  }
  const whole =
    isAddress(vault) &&
    Number.isSafeInteger(program) &&
    Number.isSafeInteger(nonce) &&
    Array.isArray(list) &&
    list.length > 0 &&
    list.length <= 250 &&
    list.every((c) => Object.hasOwn(changes, c?.kind) && changes[c.kind](c)) &&
    Array.isArray(messages) &&
    messages.length === list.length &&
    Array.isArray(names) &&
    names.length <= 16 &&
    names.every((n) => isText(n, 60)) &&
    Object.entries(approvals).every(
      ([index, { key, signatures }]) =>
        /^\d{1,2}$/.test(index) &&
        isHex(key, KEY_BYTES) &&
        signatures.length === list.length &&
        signatures.every((s) => isHex(s, SIGNATURE_BYTES)),
    );
  if (!whole) throw Error("This request is incomplete. Ask for it again.");
  return { vault, program, nonce, changes: list, messages, names, approvals };
}

// A signature is far too long for one readable QR code, so a request is shown
// as a short loop of them.
const FRAME = 640;
function checksum(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
export function toFrames(text) {
  const parts = text.match(new RegExp(`[^]{1,${FRAME}}`, "g"));
  const id = checksum(text);
  return parts.map((p, i) => ["srf1", id, i, parts.length, p].join(":"));
}
/** Collects frames in any order. Returns the text once every one is in. */
export function frameReader() {
  let id,
    parts = [];
  return (code) => {
    const [, from, at, of, part] =
      code.match(/^srf1:(\w+):(\d+):(\d+):([^]+)$/) || [];
    if (!part || Number(of) > 400) return null;
    if (from !== id) {
      id = from;
      parts = Array(Number(of)).fill(null);
    }
    if (Number(at) < parts.length) parts[Number(at)] = part;
    const got = parts.filter(Boolean).length;
    const text = got === parts.length ? parts.join("") : null;
    return {
      got,
      of: parts.length,
      text: text && checksum(text) === id ? text : null,
    };
  };
}

// --- Households that keep their own secret ---

const CODE = "sre1";
export const enrollCode = ({ commitment, label }) =>
  [CODE, url64(Buffer.from(commitment, "hex")), label && url64(label)]
    .filter(Boolean)
    .join(".");
/** Every code in some text, so a whole list can be pasted at once. */
export const enrollCodes = (text) => text.match(/sre1\.[\w.-]+/g) || [];
export const hasEnrollCode = (text) => find(text, CODE).length > 0;
export function readEnrollCode(text) {
  const [, body, label] = find(text, CODE);
  const commitment = body && fromUrl64(body).toString("hex");
  if (!isHex(commitment, 32))
    throw Error("That enrollment code is incomplete.");
  const value = BigInt("0x" + commitment);
  if (!value || value >= FIELD) throw Error("That enrollment code is damaged.");
  return {
    commitment,
    label: label ? fromUrl64(label).toString().slice(0, 60) : "",
  };
}

// --- Shops ---

export const packShop = ({ name, category, address }) =>
  ["srs1", seal([name, category, address])].join(".");
export function readShop(text) {
  const [, body] = find(text, "srs1");
  const [name, category, address] = (body && unseal(body)) || [];
  if (!isText(name, 64) || !Number.isInteger(category) || !isAddress(address))
    throw Error("Those shop details are incomplete. Copy them again.");
  return { name, category, address };
}

/** What a shop asks a customer to pay. `amount` is in stroops. */
export const billLink = ({ program, shop, amount, reference, expires }) =>
  location.origin +
  "/?pay#" +
  seal([program, shop, String(amount), reference, expires]);
/**
 * What is still missing from a bill after `paid`, or null once it is covered. A
 * link can be edited before it is paid, so the shop has to compare the two.
 */
export function stillDue(bill, paid) {
  const rest = BigInt(bill.amount) - BigInt(Math.round(paid * 1e7));
  return rest > 0n ? Number(rest) / 1e7 : null;
}
export function readBill(fragment) {
  const [program, shop, amount, reference, expires] =
    unseal(fragment.slice(fragment.lastIndexOf("#") + 1)) || [];
  if (
    !Number.isSafeInteger(program) ||
    !isAddress(shop) ||
    !/^[1-9]\d{0,13}$/.test(amount) ||
    !Number.isSafeInteger(reference) ||
    reference <= 0 ||
    !Number.isSafeInteger(expires)
  )
    throw Error(
      phrase("That is not a shop’s bill. Scan the code on the till again."),
    );
  return { program, shop, amount: Number(amount) / 1e7, reference, expires };
}
