import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE,
  claimLink,
  passLink,
  damagedId,
  findRepeats,
  parseRoster,
  readClaim,
  readPass,
  toCsv,
} from "../src/roster.js";
globalThis.location = { origin: "https://demo.example" };

test("reads CSV, spreadsheet pastes and plain names", () => {
  const want = [
    { name: "Okafor, Ada", ref: "7", id: "", phone: "" },
    { name: 'The "B" family', ref: "8", id: "", phone: "" },
  ];
  assert.deepEqual(
    parseRoster(
      '\uFEFFID,Household name\r\n7,"Okafor, Ada"\r\n8,"The ""B"" family"\r\n\r\n',
    ),
    want,
  );
  assert.deepEqual(
    parseRoster('Name\tCase number\nOkafor, Ada\t7\nThe "B" family\t8'),
    want,
  );
  const names = (text) => parseRoster(text).map((h) => h.name);
  assert.deepEqual(names("Ada\n  Ben   Oh \n"), ["Ada", "Ben Oh"]);
  assert.equal(parseRoster("Ada;1\nBen;2")[1].ref, "2");
  assert.deepEqual(parseRoster("  \n"), []);
});

test("finds ID and phone columns with or without headings", () => {
  const want = {
    name: "Ana",
    ref: "",
    id: "900-001-041",
    phone: "+00 555-0101",
  };
  assert.deepEqual(
    parseRoster(
      "No,Beneficiary Name,Guardian Name,National ID No,Mobile Number\n1,Ana,Omar,900-001-041,+00 555-0101",
    ),
    [{ ...want, ref: "1" }],
  );
  assert.deepEqual(parseRoster("Ana,+00 555-0101,900-001-041"), [want]);
  assert.deepEqual(parseRoster("Ana,900-001-041,+00 555-0101,C9"), [
    { ...want, ref: "C9" },
  ]);
  for (const title of [
    "National ID",
    "Identity ID",
    "ID number",
    "Passport No.",
    "Refugee ID",
    "Government ID number",
  ])
    assert.equal(parseRoster(`Name,${title}\nAna,X1`)[0].id, "X1", title);
});

test("recognizes many ID formats without headings", () => {
  const read = (value) => {
    const { id, phone, ref } = parseRoster("Ana," + value)[0];
    return id ? "id" : phone ? "phone" : ref ? "ref" : "";
  };
  for (const id of [
    "ID-0001041",
    "900-001-041",
    "AB 12 34 56 C",
    "X1234567",
    "123456789012",
    "٩٠٠٠٠١٠٤١",
    "1.04E+11",
  ])
    assert.equal(read(id), "id", id);
  for (const phone of [
    "+1 555-0101",
    "+00 555-0141",
    "0555 010 1234",
    "(555) 010-1234",
    "555-010-1234",
  ])
    assert.equal(read(phone), "phone", phone);
  for (const ref of ["HH-1041", "1990-04-12", "12/04/1990", "Riverside"])
    assert.equal(read(ref), "ref", ref);
});

const repeats = (text) =>
  findRepeats(parseRoster(text)).map((m) => [
    m.other,
    m.index,
    m.certain,
    ...m.reasons,
  ]);
test("the same ID number is a repeat, however it is written", () => {
  assert.deepEqual(
    repeats("Name,National ID\nHaddad,ID-0001041\nM. Hadad,id 000 1041"),
    [[0, 1, true, "Same ID number"]],
  );
  assert.deepEqual(
    repeats("Name,National ID\nA Silva,900-001-041\nB,٩٠٠٠٠١٠٤١\nC,۹۰۰۰۰۱۰۴۱"),
    [
      [0, 1, true, "Same ID number"],
      [0, 2, true, "Same ID number"],
    ],
  );
});

test("different people with one name are left alone", () => {
  assert.deepEqual(
    repeats("Name,National ID\nA Silva,900-001-041\nA Silva,900-001-042"),
    [],
  );
});

test("shared phones and similar names are only hints", () => {
  assert.deepEqual(
    repeats(
      "Name,National ID,Phone\nAna,ID-00001,0555 010 1234\nOmar,ID-00002,+00 555 010 1234",
    ),
    [[0, 1, false, "Same phone"]],
  );
  assert.deepEqual(repeats("Name\nLeila Haddad\nOkafor\nLaila Hadad"), [
    [0, 2, false, "Similar name"],
  ]);
  assert.deepEqual(repeats("Name\nليلى حداد\nعمر حداد\nليلى حداد"), [
    [0, 2, false, "Similar name"],
  ]);
  const list = parseRoster("Name\nLeila Haddad\nLaila Hadad");
  list[1].reviewed = true;
  assert.deepEqual(findRepeats(list), []);
});

test("numbers shortened by Excel are never compared", () => {
  assert.equal(damagedId("1.04021E+11"), true);
  assert.equal(damagedId("900-001-041"), false);
  assert.deepEqual(
    repeats("Name,National ID\nAna,1.04021E+11\nOmar,1.04021E+11"),
    [],
  );
});

test("the sample holds one repeat and one shared phone", () => {
  assert.deepEqual(repeats(SAMPLE), [
    [3, 12, true, "Same ID number"],
    [17, 18, false, "Same phone"],
  ]);
});

test("claim links round trip and keep the credential after the #", () => {
  const claim = {
    program: 2 ** 48 - 1,
    index: 4095,
    seed: "ab".repeat(16),
    siblings: Array.from({ length: 12 }, (_, i) => i.toString(16).repeat(64)),
  };
  const url = new URL(claimLink(claim));
  assert.equal(url.pathname + url.search, "/?claim");
  assert.deepEqual(readClaim(url.hash), claim);
  assert.deepEqual(
    readClaim(new URL(claimLink({ ...claim, siblings: [] })).hash).siblings,
    [],
  );
  for (const bad of [
    "",
    "#",
    "#abc",
    url.hash.slice(0, -4),
    "#%00" + url.hash.slice(3),
  ])
    assert.throws(() => readClaim(bad), /incomplete/);
});

test("exports cannot run as spreadsheet formulas", () => {
  assert.match(toCsv([["=HYPERLINK(1)", 'a"b']]), /"'=HYPERLINK\(1\)","a""b"/);
});

test("spending pass links round trip and claim cards are not passes", () => {
  const pass = {
    program: 42,
    owner: "C" + "A".repeat(55),
    seed: "ab".repeat(32),
  };
  const { hash } = new URL(passLink(pass));
  assert.deepEqual(readPass(hash), pass);
  assert.throws(() => readPass(hash.slice(0, -4)));
  assert.throws(() => readClaim(hash));
});
