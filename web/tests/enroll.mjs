// Households make their own secrets. The agency builds the tree from commitments
// and never holds anything that could claim, follow or cancel those vouchers.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readClaim } from "../src/roster.js";
import { button, claimed, heading, kit, notice, phone } from "./kit.mjs";

const { open, shot, sizes, copy, agency, links, run } = await kit("enroll");

async function enroll(who, label) {
  const p = await open(who, phone, "/?enroll");
  if (who === "ada") await sizes(p, "start");
  await p.getByLabel("Your name or reference").fill(label);
  await button(p, "Create my enrollment code").click();
  await heading(p, "Show this to the agency.");
  return [p, await copy(p, "Copy enrollment code")];
}
/** Everything a browser profile has saved, as text. */
const stored = (p) =>
  p.evaluate(async () => {
    const db = await new Promise((done) => {
      const ask = indexedDB.open("keyval-store");
      ask.onsuccess = () => done(ask.result);
    });
    const all = await new Promise((done) => {
      const ask = db.transaction("keyval").objectStore("keyval").getAll();
      ask.onsuccess = () => done(ask.result);
    });
    return JSON.stringify(all, (_, v) => (typeof v === "bigint" ? "" + v : v));
  });

async function household() {
  const [[ada, first], [ben, second]] = await Promise.all([
    enroll("ada", "R-101"),
    enroll("ben", ""),
  ]);
  await sizes(ada, "code");
  await button(ada, "Show recovery code").click();
  const recovery = await ada.locator(".recovery").textContent();
  const secret = recovery.replaceAll(" ", "");
  assert.match(secret, /^[0-9a-f]{32}$/);
  await shot(ada, "recovery");

  const p = await agency("agency", {
    list: "Name,Reference\nAda Family,R-101\nCleo,R-103",
    codes: async (p) => {
      await button(p, /^Self-enrollment/).click();
      const box = p.getByLabel("Or paste enrollment codes");
      await box.fill(first);
      await button(p.locator(".readcode"), "Open").click();
      await expect(p.locator(".roster > div").first()).toContainText(
        "Own secret",
      );
      await box.fill(second + " " + first);
      await button(p.locator(".readcode"), "Open").click();
      await expect(p.locator(".roster > div")).toHaveCount(3);
      await box.fill("sre1.nonsense");
      await button(p.locator(".readcode"), "Open").click();
      await expect(p.locator(".codes")).toContainText("incomplete");
      await sizes(p, "step-two");
    },
  });
  const cards = await links(p);
  const own = readClaim(new URL(cards[0]).hash);
  assert.equal(own.seed, null);
  assert.equal(readClaim(new URL(cards[2]).hash).seed, null);
  assert(readClaim(new URL(cards[1]).hash).seed);
  assert(!(await stored(p)).includes(secret));
  assert((await stored(ada)).includes(secret));
  await expect(p.locator(".matrix")).toContainText(
    "Impossible (household-owned secret)",
  );
  await p.locator(".visibility").scrollIntoViewIfNeeded();
  await sizes(p, "matrix");
  await button(p, "Show card for Ada Family").click();
  await expect(p.locator("dialog")).toContainText("VOUCHER LINK");
  await expect(p.locator("dialog")).not.toContainText("Lost or stolen");
  await sizes(p, "voucher-link");
  await p.keyboard.press("Escape");
  console.log("the agency holds commitments and public paths, no secret");

  // The link is worthless to anyone else, even before anything is claimed.
  const thief = await open("thief", phone, cards[0]);
  await expect(thief.locator("body")).toContainText(
    "belongs to the phone that enrolled",
    { timeout: 60000 },
  );
  await shot(thief, "thief");
  const assisted = await open("assisted", phone, "/?assist");
  await assisted.getByLabel("Or paste the card’s link").fill(cards[0]);
  await button(assisted.locator(".readcode"), "Open").click();
  await expect(assisted.locator('[role="alert"]')).toContainText(
    "pays from its own phone",
  );

  await Promise.all(
    [
      [ada, cards[0]],
      [ben, cards[2]],
    ].map(async ([h, link]) => {
      await h.getByLabel("Or paste the link").fill(link);
      await button(h.locator(".readcode"), "Open").click();
      await button(h, "Claim privately").click({ timeout: 60000 });
      await claimed(h);
    }),
  );
  await shot(ada, "claimed");
  await button(ada, "Pay 20 XLM").click();
  await notice(ada, "confirmed");
  console.log(
    "two households claimed with secrets only they hold",
    own.program,
  );

  // A new phone works with the recovery code, and the vault sees the same voucher.
  const [fresh] = [await open("new phone", phone, "/?enroll")];
  await button(fresh, "I have a recovery code").click();
  await fresh.getByLabel("Recovery code").fill(recovery);
  await button(fresh, "Restore my secret").click();
  await heading(fresh, "Show this to the agency.");
  await fresh.getByLabel("Or paste the link").fill(cards[0]);
  await button(fresh.locator(".readcode"), "Open").click();
  await expect(fresh.locator("body")).toContainText(/already|claimed/i, {
    timeout: 60000,
  });
  await expect(fresh.locator("body")).not.toContainText("belongs to the phone");
  await shot(fresh, "recovered");
  console.log("a recovery code restores the secret, not a second voucher");
}
await run({ household });
