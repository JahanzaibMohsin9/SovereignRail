import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE,
  claimLink,
  duplicates,
  parseRoster,
  readClaim,
  toCsv,
} from "../src/roster.js";
globalThis.location = { origin: "https://demo.example" };

test("reads CSV, spreadsheet pastes and plain names", () => {
  const want = [
    { name: "Okafor, Ada", ref: "7" },
    { name: 'The "B" family', ref: "8" },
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
  assert.deepEqual(parseRoster("Ada\n  Ben   Oh \n"), [
    { name: "Ada", ref: "" },
    { name: "Ben Oh", ref: "" },
  ]);
  assert.deepEqual(parseRoster("Ada;1\nBen;2")[1], { name: "Ben", ref: "2" });
  assert.deepEqual(parseRoster("  \n"), []);
});

test("flags repeated households without merging shared names", () => {
  assert.deepEqual([...duplicates(parseRoster(SAMPLE))], [12]);
  assert.equal(
    duplicates([
      { name: "A", ref: "1" },
      { name: "A", ref: "2" },
    ]).size,
    0,
  );
  assert.equal(
    duplicates([
      { name: "A", ref: "" },
      { name: "a", ref: "" },
    ]).size,
    1,
  );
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
