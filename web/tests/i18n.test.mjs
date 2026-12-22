// Every phrase on the translated pages has to exist in every language, with the
// same blanks to fill in.
import test from "node:test";
import assert from "node:assert/strict";
import ar from "../src/lang/ar.js";
import es from "../src/lang/es.js";
import fr from "../src/lang/fr.js";
import { direction, isolate, say } from "../src/i18n.js";
import { usedPhrases } from "./phrases.mjs";

const used = usedPhrases();
const blanks = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
for (const [lang, dictionary] of Object.entries({ ar, es, fr })) {
  test(lang + " has every phrase and nothing left over", () => {
    const missing = [...used.keys()].filter((k) => !dictionary[k]);
    const unused = Object.keys(dictionary).filter((k) => !used.has(k));
    assert.deepEqual({ missing, unused }, { missing: [], unused: [] });
  });
  test(lang + " keeps every amount and name", () => {
    for (const [text, translated] of Object.entries(dictionary))
      assert.equal(blanks(translated), blanks(text), text);
  });
}
test("amounts keep their order inside Arabic text", () => {
  assert.equal(direction("ar"), "rtl");
  assert.equal(isolate("$5.00 USDC", "ar"), "\u2066$5.00 USDC\u2069");
  assert.equal(isolate("$5.00 USDC", "fr"), "$5.00 USDC");
});
test("a phrase without a translation stays readable", () => {
  assert.equal(say("No such {thing}", { thing: "text" }, "es"), "No such text");
});
