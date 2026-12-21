import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE,
  claimLink,
  damagedId,
  findRepeats,
  parseRoster,
  readClaim,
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
    name: "Sana",
    ref: "",
    id: "00000-1234567-1",
    phone: "0300-1234567",
  };
  assert.deepEqual(
    parseRoster(
      "Sr No,Beneficiary Name,Father Name,CNIC No,Mobile Number\n1,Sana,Omar,00000-1234567-1,0300-1234567",
    ),
    [{ ...want, ref: "1" }],
  );
  assert.deepEqual(parseRoster("Sana,0300-1234567,00000-1234567-1"), [want]);
  assert.deepEqual(parseRoster("Sana,00000-1234567-1,0300-1234567,C9"), [
    { ...want, ref: "C9" },
  ]);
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
    repeats("Name,CNIC\nMuhammad Ali,00000-1234567-1\nM. Aly,0000012345671"),
    [[0, 1, true, "Same ID number"]],
  );
  assert.deepEqual(
    repeats("Name,CNIC\nA Khan,00000-1234567-1\nB,۰۰۰۰۰۱۲۳۴۵۶۷۱"),
    [[0, 1, true, "Same ID number"]],
  );
});

test("different people with one name are left alone", () => {
  assert.deepEqual(
    repeats("Name,CNIC\nA Khan,00000-1234567-1\nA Khan,00000-7654321-1"),
    [],
  );
});

test("shared phones and similar names are only hints", () => {
  assert.deepEqual(
    repeats(
      "Name,CNIC,Phone\nSana,00000-1,0300-1234567\nOmar,00000-2,+92 300 1234567",
    ),
    [[0, 1, false, "Same phone"]],
  );
  assert.deepEqual(repeats("Name\nMuhammad Ali\nOkafor\nMohammed Aly"), [
    [0, 2, false, "Similar name"],
  ]);
  assert.deepEqual(repeats("Name\nعلی خان\nعمر خان\nعلی خان"), [
    [0, 2, false, "Similar name"],
  ]);
  const list = parseRoster("Name\nMuhammad Ali\nMohammed Aly");
  list[1].reviewed = true;
  assert.deepEqual(findRepeats(list), []);
});

test("numbers shortened by Excel are never compared", () => {
  assert.equal(damagedId("3.52021E+12"), true);
  assert.equal(damagedId("35202-1234567-1"), false);
  assert.deepEqual(
    repeats("Name,CNIC\nSana,3.52021E+12\nOmar,3.52021E+12"),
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
    index: 255,
    seed: "ab".repeat(16),
    siblings: Array.from({ length: 8 }, (_, i) => String(i).repeat(64)),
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
