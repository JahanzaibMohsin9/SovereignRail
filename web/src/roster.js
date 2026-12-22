// Household lists and claim links. Everything here runs in the agency's or the
// household's browser. Nothing in this file touches the network.
import { phrase } from "./i18n.js";
import { Buffer } from "buffer";
import { readGrant } from "./offline.js";
import { fromUrl64, hasEnrollCode, readEnrollCode, url64 } from "./packet.js";

export const MAX_LEVELS = 12;
export const MAX_HOUSEHOLDS = 2 ** MAX_LEVELS;
const VERSION = 2;
// A path without a secret, for a household that made its own.
const PATH = 3;
const HEAD = 9;

function splitRows(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const separator = ["\t", ";", ","].find((s) => first.includes(s)) || ",";
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  rows.push([...row, cell]);
  return rows
    .map((r) => r.map((v) => v.trim().replace(/\s+/g, " ")))
    .filter((r) => r.some(Boolean));
}

const headers = {
  id: /\b(national|government|identity|identification|resident|citizen|refugee|asylum|passport|social security)\b|^(id|document) ?(card|number|no\.?)\b/,
  phone: /phone|mobile|cell|whatsapp|contact/,
  name: /^(household|family|full |beneficiary |applicant |recipient )?(name|household|family|recipient|beneficiary|applicant)$|^head of (household|family)$/,
  ref: /^(ref|reference|id|code|case|number|no\.?|#)$|( id| ref| reference| number| no\.?| code)$/,
};
// Used when a list has no headings. Phones are tried first, because a shared
// phone is only a hint while an equal ID counts as a repeat.
const looksLike = {
  phone: /^(\+|0)[\d\s()-]{8,18}$|^\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}$/,
  // Six digits or more, with optional letters. Dates are left out.
  id: /^(?!\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$)(?!\p{L}{5})(?=(\P{Nd}*\p{Nd}){6})[\p{L}\p{Nd}][\p{L}\p{Nd}\s./-]{5,30}$|^\d([.,]\d+)?e\+?\d+$/iu,
};

/** Read a CSV, a spreadsheet paste or one name per line. */
export function parseRoster(text) {
  const rows = splitRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return [];
  const column = {},
    taken = new Set();
  const assign = (cells, patterns) => {
    for (const [field, pattern] of Object.entries(patterns)) {
      const at = cells.findIndex((v, i) => !taken.has(i) && pattern.test(v));
      if (at < 0) continue;
      column[field] = at;
      taken.add(at);
    }
  };
  assign(
    rows[0].map((h) => h.toLowerCase()),
    headers,
  );
  const hasHeader = taken.size > 0;
  if (!hasHeader) assign(rows[0].slice(1).map(String), looksLike);
  if (!hasHeader) {
    // The name comes first, so positions found above are one to the left.
    for (const field in column) column[field]++;
    taken.clear();
    Object.values(column).forEach((i) => taken.add(i));
  }
  const free = (from) => {
    for (let i = from; i < rows[0].length; i++) if (!taken.has(i)) return i;
    return -1;
  };
  if (column.name === undefined) {
    column.name = free(0);
    taken.add(column.name);
  }
  if (!hasHeader) column.ref = free(1);
  return rows
    .slice(hasHeader ? 1 : 0)
    .map((r) => {
      const cell = (field, length) => (r[column[field]] || "").slice(0, length);
      const row = {
        name: cell("name", 80) || cell("ref", 40) || cell("id", 40),
        ref: cell("ref", 40),
        id: cell("id", 40),
        phone: cell("phone", 40),
      };
      const code = r.find(hasEnrollCode);
      if (!code) return row;
      // A code may sit in any column, so it must not pass for a name or an ID.
      const { commitment, label } = readEnrollCode(code);
      for (const key in row) if (hasEnrollCode(row[key])) row[key] = "";
      return { ...row, name: row.name || label || "Self-enrolled", commitment };
    })
    .filter((r) => r.name);
}

const digits = (v) =>
  v.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
/** Excel turns long numbers into 1.04E+11, which loses the last digits. */
export const damagedId = (id) => /^\d([.,]\d+)?e\+?\d+$/i.test(id);
function idKey(id) {
  if (damagedId(id)) return "";
  const key = digits(id)
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toUpperCase();
  return key.length < 5 ? "" : key;
}
// 0555 010 1234 and +00 555 010 1234 are the same phone, so country and trunk
// prefixes are ignored.
function phoneKey(phone) {
  const key = digits(phone).replace(/\D/g, "");
  return key.length < 7 ? "" : key.slice(-8);
}
// Spellings such as Haddad, Hadad and Hadded share the consonants h d d.
function nameKey(name) {
  const words = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter((w) => w && !/^(family|household|the|mr|mrs|ms|dr)$/.test(w));
  const short = words.map(
    (w) =>
      w[0] +
      w
        .slice(1)
        .replace(/(.)\1+/g, "$1")
        .replace(/[aeiouy]/g, ""),
  );
  const key = (short.join("").length < 3 ? words : short).sort().join(" ");
  return key || name.toLowerCase();
}

/**
 * Rows that may repeat an earlier household. An equal ID number is a repeat.
 * Shared phones and similar names are only hints, so a person decides.
 */
export function findRepeats(households) {
  const seen = {
    code: new Map(),
    id: new Map(),
    ref: new Map(),
    phone: new Map(),
  };
  const names = new Map(),
    namesWithoutId = new Map();
  const found = [];
  const first = (map, key, i) => {
    if (!key) return undefined;
    const earlier = map.get(key);
    if (earlier === undefined) map.set(key, i);
    return earlier;
  };
  households.forEach((h, i) => {
    const id = idKey(h.id || ""),
      name = nameKey(h.name);
    const byCode = first(seen.code, h.commitment, i),
      byId = first(seen.id, id, i),
      byRef = first(seen.ref, (h.ref || "").toLowerCase(), i),
      byPhone = first(seen.phone, phoneKey(h.phone || ""), i);
    // Two different ID numbers already prove that a shared name is a chance.
    const anyName = first(names, name, i);
    const nameNoId = id ? namesWithoutId.get(name) : anyName;
    if (!id) first(namesWithoutId, name, i);
    if (h.reviewed && byCode === undefined) return;
    const matches = [
      [byCode, "Same enrollment code"],
      [byId, "Same ID number"],
      [byRef, "Same reference"],
      [byPhone, "Same phone"],
      [nameNoId, "Similar name"],
    ].filter(([other]) => other !== undefined);
    if (!matches.length) return;
    const other = matches[0][0];
    found.push({
      index: i,
      other,
      certain: byCode !== undefined || byId !== undefined,
      // One code can only ever hold one voucher.
      same: byCode !== undefined,
      reasons: matches.filter(([o]) => o === other).map(([, reason]) => reason),
    });
  });
  return found;
}

export const newSeed = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex");

/** The prover hashes both strings into field elements. */
export const credential = (seed) => ({
  secret: "sovereignrail:v1:secret:" + seed,
  salt: "sovereignrail:v1:salt:" + seed,
});

// The part after # is never sent to a server. A household that made its own
// secret gets a link without one, which is useless to anybody else.
export function claimLink({ program, index, seed, siblings, lang }) {
  const head = Buffer.alloc(HEAD);
  head[0] = seed ? VERSION : PATH;
  head.writeUIntBE(program, 1, 6);
  head.writeUInt16BE(index, 7);
  const data = Buffer.concat([
    head,
    Buffer.from(seed || "", "hex"),
    ...siblings.map((s) => Buffer.from(s, "hex")),
  ]);
  const page = lang && lang !== "en" ? "/?claim&lang=" + lang : "/?claim";
  return location.origin + page + "#" + url64(data);
}
export function readClaim(fragment) {
  const data = fromUrl64(fragment.replace(/^#/, ""));
  const own = data[0] === PATH;
  const start = own ? HEAD : HEAD + 16;
  const levels = (data.length - start) / 32;
  if (data[0] === 1 && data.length >= 24)
    throw Error(phrase("This card belongs to an earlier version of the demo."));
  if (
    (data[0] !== VERSION && !own) ||
    !Number.isInteger(levels) ||
    levels < 0 ||
    levels > MAX_LEVELS
  )
    throw Error(phrase("This claim link is incomplete. Scan the card again."));
  return {
    program: data.readUIntBE(1, 6),
    index: data.readUInt16BE(7),
    seed: own ? null : data.subarray(HEAD, start).toString("hex"),
    siblings: Array.from({ length: levels }, (_, i) =>
      data.subarray(start + i * 32, start + 32 + i * 32).toString("hex"),
    ),
  };
}

/** A spending pass: which voucher, and the seed of its own limited key. */
export const passLink = ({ program, owner, seed, grant }) =>
  location.origin +
  "/?pass#" +
  url64(JSON.stringify([program, owner, seed, ...(grant ? [grant] : [])]));
export function readPass(fragment) {
  try {
    const [program, owner, seed, grant] = JSON.parse(
      fromUrl64(fragment.replace(/^#/, "")).toString(),
    );
    if (
      Number.isSafeInteger(program) &&
      /^C[A-Z2-7]{55}$/.test(owner) &&
      /^[0-9a-f]{64}$/.test(seed) &&
      // Passes made before offline payments carry no proof of their limits.
      (grant === undefined || readGrant(grant))
    )
      return { program, owner, seed, ...(grant && { grant }) };
  } catch {
    /* Reported below. */
  }
  throw Error(phrase("This pass link is incomplete. Ask for it again."));
}

/** Spreadsheet-safe CSV. A leading = + - @ would run as a formula. */
export function toCsv(rows) {
  const cell = (v) =>
    '"' +
    String(v)
      .replace(/^[=+\-@\t]/, "'$&")
      .replace(/"/g, '""') +
    '"';
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export const COLUMNS = ["Household", "National ID", "Phone", "Reference"];

// Made-up people. +00 is not a country code.
export const SAMPLE = `Household,National ID,Phone,Reference
Okafor family,ID-0001041,+00 555-0141,HH-1041
Rahman family,ID-0001042,+00 555-0142,HH-1042
Castillo family,ID-0001043,+00 555-0143,HH-1043
Haddad family,ID-0001044,+00 555-0144,HH-1044
Nguyen family,ID-0001045,+00 555-0145,HH-1045
Mensah family,ID-0001046,+00 555-0146,HH-1046
Petrov family,ID-0001047,+00 555-0147,HH-1047
Silva family,ID-0001048,+00 555-0148,HH-1048
Yilmaz family,ID-0001049,+00 555-0149,HH-1049
Banerjee family,ID-0001050,+00 555-0150,HH-1050
Kamau family,ID-0001051,+00 555-0151,HH-1051
Moreau family,ID-0001052,+00 555-0152,HH-1052
Hadad family,id 000 1044,+00 555-0244,V2-007
Diallo family,ID-0001053,+00 555-0153,HH-1053
Santos family,ID-0001054,+00 555-0154,HH-1054
Kowalski family,ID-0001055,+00 555-0155,HH-1055
Tesfaye family,ID-0001056,+00 555-0156,HH-1056
Alvarez family,ID-0001057,+00 555-0157,HH-1057
Ibrahim family,ID-0001058,+00 555-0157,HH-1058
Larsen family,ID-0001059,+00 555-0159,HH-1059
Popescu family,ID-0001060,+00 555-0160,HH-1060
Dlamini family,ID-0001061,+00 555-0161,HH-1061
Sharma family,ID-0001062,+00 555-0162,HH-1062
Costa family,ID-0001063,+00 555-0163,HH-1063
Novak family,ID-0001064,+00 555-0164,HH-1064`;
