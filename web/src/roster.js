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

/** Read a CSV, a spreadsheet paste or one name per line. */
export function parseRoster(text) {
  const rows = splitRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.toLowerCase());
  const isName = (h) =>
    /^(household|family|full |head of |recipient )?(name|household|family|recipient|beneficiary)$/.test(
      h,
    );
  const isRef = (h) =>
    /^(ref|reference|id|code|case|number|no\.?|#)$|( id| ref| reference| number| code)$/.test(
      h,
    );
  let name = head.findIndex(isName),
    ref = head.findIndex(isRef);
  const hasHeader = name >= 0 || ref >= 0;
  if (name < 0) name = ref === 0 ? 1 : 0;
  if (!hasHeader) ref = 1;
  return rows
    .slice(hasHeader ? 1 : 0)
    .map((r) => ({
      name: (r[name] || r[ref] || "").slice(0, 80),
      ref: (r[ref] || "").slice(0, 40),
    }))
    .filter((r) => r.name);
}

/** Positions of rows that repeat an earlier household. */
export function duplicates(households) {
  const seen = new Set(),
    found = new Set();
  households.forEach(({ name, ref }, i) => {
    const key = (ref ? "ref:" + ref : "name:" + name).toLowerCase();
    seen.has(key) ? found.add(i) : seen.add(key);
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

export const SAMPLE = `Household,Reference
Okafor family,HH-1041
Rahman family,HH-1042
Castillo family,HH-1043
Haddad family,HH-1044
Nguyen family,HH-1045
Mensah family,HH-1046
Petrov family,HH-1047
Silva family,HH-1048
Yilmaz family,HH-1049
Banerjee family,HH-1050
Kamau family,HH-1051
Moreau family,HH-1052
Haddad family,HH-1044
Diallo family,HH-1053
Santos family,HH-1054
Kowalski family,HH-1055
Tesfaye family,HH-1056
Alvarez family,HH-1057
Ibrahim family,HH-1058
Larsen family,HH-1059
Popescu family,HH-1060
Dlamini family,HH-1061
Sharma family,HH-1062
Costa family,HH-1063
Novak family,HH-1064`;
