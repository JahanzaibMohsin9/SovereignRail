// Agency backups. The file holds names and every private voucher code, so it is
// encrypted with a password before it leaves the browser.
import { Buffer } from "buffer";
import { MAX_HOUSEHOLDS, MAX_LEVELS } from "./roster.js";

const FORMAT = "sovereignrail-agency-backup";
const GUARDIAN = "sovereignrail-guardian-key";
const ROUNDS = 600000;
export const MIN_PASSWORD = 8;

async function passwordKey(password, salt, rounds) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
const text64 = (b) => Buffer.from(b).toString("base64");
const from64 = (t) => new Uint8Array(Buffer.from(String(t), "base64"));

/** Encrypt some data into a small text file. */
async function sealFile(format, vault, data, password) {
  if (password.length < MIN_PASSWORD)
    throw Error(`Use a password with at least ${MIN_PASSWORD} characters.`);
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await passwordKey(password, salt, ROUNDS),
    new TextEncoder().encode(JSON.stringify(data)),
  );
  return JSON.stringify(
    {
      format,
      version: 2,
      vault,
      created: new Date().toISOString(),
      encryption: "AES-256-GCM, PBKDF2-SHA-256",
      rounds: ROUNDS,
      salt: text64(salt),
      iv: text64(iv),
      data: text64(encrypted),
    },
    null,
    2,
  );
}

export function sealBackup(session, vault, password) {
  const { store, ...data } = session;
  return sealFile(FORMAT, vault, data, password);
}
export const sealGuardian = ({ name, seed, key }, vault, password) =>
  sealFile(GUARDIAN, vault, { name, seed, key }, password);

const isHex = (v, length) =>
  typeof v === "string" && v.length === length && /^[0-9a-f]+$/.test(v);
const isCard = (h) =>
  Number.isInteger(h?.index) &&
  h.index >= 0 &&
  h.index < MAX_HOUSEHOLDS &&
  (h.seed === undefined || isHex(h.seed, 32)) &&
  (h.commitment === undefined || isHex(h.commitment, 64)) &&
  (h.siblings === undefined ||
    (Array.isArray(h.siblings) &&
      h.siblings.length <= MAX_LEVELS &&
      h.siblings.every((s) => isHex(s, 64))));
const isSession = (s) =>
  Number.isSafeInteger(s?.program) &&
  typeof s.name === "string" &&
  ["XLM", "USDC"].includes(s.asset) &&
  Number.isSafeInteger(s.denomination) &&
  s.denomination > 0 &&
  Number.isInteger(s.allowed) &&
  Number.isInteger(s.days) &&
  typeof s.sponsor === "string" &&
  typeof s.source === "string" &&
  Array.isArray(s.log) &&
  Array.isArray(s.households) &&
  s.households.length > 0 &&
  s.households.length <= MAX_HOUSEHOLDS &&
  s.households.every(
    (h) => isCard(h) && typeof h.name === "string" && typeof h.ref === "string",
  ) &&
  Array.isArray(s.spares) &&
  s.spares.every(isCard) &&
  Array.isArray(s.cancelled) &&
  s.cancelled.every((c) => isHex(c?.seed, 32)) &&
  Number.isInteger(s.cancelCount) &&
  Number.isInteger(s.epoch) &&
  (s.guardians === undefined ||
    (Array.isArray(s.guardians) &&
      s.guardians.length === 3 &&
      s.guardians.every(
        (g) =>
          typeof g?.role === "string" &&
          // Another organization's guardian keeps its own seed.
          (g.seed === undefined || isHex(g.seed, 64)) &&
          isHex(g.key, 5184),
      )));

async function openFile(format, vault, text, password) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    /* Reported below with every other unknown file. */
  }
  if (file?.format !== format || file.version !== 2)
    throw Error(
      format === FORMAT
        ? "That is not an agency backup file."
        : "That is not a guardian key file.",
    );
  if (file.vault !== vault)
    throw Error("This file belongs to a different vault.");
  try {
    if (!(file.rounds >= 100000 && file.rounds <= 5000000)) throw Error();
    const key = await passwordKey(password, from64(file.salt), file.rounds);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: from64(file.iv) },
      key,
      from64(file.data),
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw Error("Wrong password, or the file is damaged.");
  }
}

export async function openGuardian(text, vault, password) {
  const g = await openFile(GUARDIAN, vault, text, password);
  if (typeof g?.name !== "string" || !isHex(g.seed, 64) || !isHex(g.key, 5184))
    throw Error("This key file is incomplete.");
  return g;
}
export async function openBackup(text, vault, password) {
  const session = await openFile(FORMAT, vault, text, password);
  if (!isSession(session)) throw Error("This backup is incomplete.");
  delete session.store;
  return session;
}
