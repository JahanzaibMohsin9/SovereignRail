// Household lists and claim links. Everything here runs in the agency's or the
// household's browser. Nothing in this file touches the network.
import { Buffer } from "buffer";

export const MAX_HOUSEHOLDS = 256;
const MAX_LEVELS = 8;
const VERSION = 1;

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
  id: /cnic|nicop|^nic\b|national id|identity|^id card/,
  phone: /phone|mobile|cell|whatsapp|contact/,
  name: /^(household|family|full |beneficiary |applicant |recipient )?(name|household|family|recipient|beneficiary|applicant)$|^head of (household|family)$/,
  ref: /^(ref|reference|id|code|case|number|no\.?|#)$|( id| ref| reference| number| no\.?| code)$/,
};
const looksLike = {
  id: /^\d{5}-?\d{7}-?\d$/,
  phone: /^(\+|0)[\d\s-]{8,16}$/,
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
      return {
        name: cell("name", 80) || cell("ref", 40) || cell("id", 40),
        ref: cell("ref", 40),
        id: cell("id", 40),
        phone: cell("phone", 40),
      };
    })
    .filter((r) => r.name);
}

const digits = (v) =>
  v.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
/** Excel turns long numbers into 3.52E+12, which loses the last digits. */
export const damagedId = (id) => /^\d([.,]\d+)?e\+?\d+$/i.test(id);
function idKey(id) {
  if (damagedId(id)) return "";
  const key = digits(id)
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toUpperCase();
  return key.length < 5 ? "" : key;
}
// 0300-1234567 and +92 300 1234567 are the same phone.
function phoneKey(phone) {
  const key = digits(phone).replace(/\D/g, "");
  return key.length < 7 ? "" : key.slice(-10);
}
// Muhammad, Mohammed and Mohamad share the consonants m h m d.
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
  const seen = { id: new Map(), ref: new Map(), phone: new Map() };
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
    const byId = first(seen.id, id, i),
      byRef = first(seen.ref, (h.ref || "").toLowerCase(), i),
      byPhone = first(seen.phone, phoneKey(h.phone || ""), i);
    // Two different ID numbers already prove that a shared name is a chance.
    const anyName = first(names, name, i);
    const nameNoId = id ? namesWithoutId.get(name) : anyName;
    if (!id) first(namesWithoutId, name, i);
    if (h.reviewed) return;
    const matches = [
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
      certain: byId !== undefined,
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

// The part after # is never sent to a server.
export function claimLink({ program, index, seed, siblings }) {
  const head = Buffer.alloc(8);
  head[0] = VERSION;
  head.writeUIntBE(program, 1, 6);
  head[7] = index;
  const data = Buffer.concat([
    head,
    Buffer.from(seed, "hex"),
    ...siblings.map((s) => Buffer.from(s, "hex")),
  ]);
  const text = data
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return location.origin + "/?claim#" + text;
}

export function readClaim(fragment) {
  const text = fragment.replace(/^#/, "");
  const data = /^[\w-]+$/.test(text)
    ? Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64")
    : Buffer.alloc(0);
  const levels = (data.length - 24) / 32;
  if (
    data[0] !== VERSION ||
    !Number.isInteger(levels) ||
    levels < 0 ||
    levels > MAX_LEVELS
  )
    throw Error("This claim link is incomplete. Scan the card again.");
  return {
    program: data.readUIntBE(1, 6),
    index: data[7],
    seed: data.subarray(8, 24).toString("hex"),
    siblings: Array.from({ length: levels }, (_, i) =>
      data.subarray(24 + i * 32, 56 + i * 32).toString("hex"),
    ),
  };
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

// Made-up people. No real CNIC or phone number starts with these zeros.
export const SAMPLE = `Household,CNIC,Phone,Reference
Okafor family,00000-0001041-1,0300-0001041,HH-1041
Rahman family,00000-0001042-1,0300-0001042,HH-1042
Castillo family,00000-0001043-1,0300-0001043,HH-1043
Haddad family,00000-0001044-1,0300-0001044,HH-1044
Nguyen family,00000-0001045-1,0300-0001045,HH-1045
Mensah family,00000-0001046-1,0300-0001046,HH-1046
Petrov family,00000-0001047-1,0300-0001047,HH-1047
Silva family,00000-0001048-1,0300-0001048,HH-1048
Yilmaz family,00000-0001049-1,0300-0001049,HH-1049
Banerjee family,00000-0001050-1,0300-0001050,HH-1050
Kamau family,00000-0001051-1,0300-0001051,HH-1051
Moreau family,00000-0001052-1,0300-0001052,HH-1052
Hadad family,00000-0001044-1,0300 0002044,V2-007
Diallo family,00000-0001053-1,0300-0001053,HH-1053
Santos family,00000-0001054-1,0300-0001054,HH-1054
Kowalski family,00000-0001055-1,0300-0001055,HH-1055
Tesfaye family,00000-0001056-1,0300-0001056,HH-1056
Alvarez family,00000-0001057-1,0300-0001057,HH-1057
Ibrahim family,00000-0001058-1,0300-0001057,HH-1058
Larsen family,00000-0001059-1,0300-0001059,HH-1059
Popescu family,00000-0001060-1,0300-0001060,HH-1060
Dlamini family,00000-0001061-1,0300-0001061,HH-1061
Sharma family,00000-0001062-1,0300-0001062,HH-1062
Costa family,00000-0001063-1,0300-0001063,HH-1063
Novak family,00000-0001064-1,0300-0001064,HH-1064`;
