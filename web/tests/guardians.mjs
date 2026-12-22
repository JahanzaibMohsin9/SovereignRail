// Guardians, lost cards, a second round, spending passes and returned money, all
// against Stellar Testnet. Parts share nothing, so they run side by side.
import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { readClaim } from "../src/roster.js";

const base = process.env.BASE_URL || "http://localhost:5173";
const out = "../target/guardians";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME || "chrome",
});
const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };
const errors = [];
const pages = [];
const button = (p, name) => p.getByRole("button", { name, exact: true });
const notice = (p, text) =>
  expect(p.locator(".notice")).toContainText(text, { timeout: 90000 });

async function open(who, viewport, url) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push(who + ": " + e.message));
  p.on("crash", () => errors.push(who + " crashed"));
  p.on("request", (r) => {
    // Guardian seeds, card codes and pass keys never leave the page.
    if (/"(seed|secret|salt|entropy)"\s*:/.test(r.postData() || ""))
      errors.push(who + " sent a private field");
  });
  pages.push([who, p]);
  await p.goto(url);
  return p;
}
/** Check and capture a screen at the sizes the design is made for. */
async function sizes(p, name) {
  for (const viewport of [{ width: 945, height: 818 }, phone, desktop]) {
    await p.setViewportSize(viewport);
    await p.waitForTimeout(250);
    await shot(p, `${name}-${viewport.width}`);
  }
}
const shot = async (p, name) => {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + " overflows",
  );
  await p.screenshot({ path: `${out}/${name}.png` });
};
async function agency(who, list, { days } = {}) {
  const p = await open(who, desktop, base + "/?agency");
  await button(p, "XLM").click();
  if (days) await button(p, days).click();
  await button(p, "Add households").click();
  await button(p, "Paste from a spreadsheet").click();
  await p.getByLabel("Household list", { exact: true }).fill(list);
  await button(p, "Import pasted list").click();
  await button(p, "Review").click();
  await button(p, "Fund & create vouchers").click();
  await expect(p.locator(".controls")).toBeVisible({ timeout: 110000 });
  return p;
}
async function links(p) {
  const saving = p.waitForEvent("download");
  await button(p, "Links as CSV").click();
  const csv = fs.readFileSync(await (await saving).path(), "utf8");
  return [...csv.matchAll(/"(http[^"]+)"/g)].map((m) => m[1]);
}
async function approve(p, name) {
  const box = p.locator("dialog");
  await expect(box.locator(".wide")).toHaveText("2 more signatures needed", {
    timeout: 40000,
  });
  await button(box, "Sign as Independent auditor").click();
  await expect(box.locator(".wide")).toHaveText("1 more signature needed", {
    timeout: 20000,
  });
  await expect(box.locator(".wide")).toBeDisabled();
  await button(box, "Sign as Donor representative").click();
  await expect(box.locator(".signed")).toHaveCount(2, { timeout: 20000 });
  await button(box, name).click();
  await expect(box.locator(".donemark")).toBeVisible({ timeout: 100000 });
  await expect(box.locator(".notice")).toContainText("checked 2 ML-DSA-87");
}
const done = (p) => button(p.locator("dialog"), "Done").click();
const claimed = (p) => notice(p, "laim confirmed");
const heading = (p, text) =>
  expect(p.locator("h1")).toHaveText(text, { timeout: 45000 });

/** Pause, resume, replace, add, remove and a second round. */
async function guardians() {
  const p = await agency("agency", "Name\nAda\nBen\nCleo\nDrew");
  const cards = await links(p);
  assert.equal(cards.length, 4);
  const [ada, thief] = await Promise.all([
    open("ada", phone, cards[0]),
    open("thief", phone, cards[1]),
  ]);
  await Promise.all(
    [ada, thief].map((h) => heading(h, "Your voucher is ready.")),
  );

  await button(p, "Pause program").click();
  await approve(p, "Pause program");
  await shot(p, "paused");
  await done(p);
  await expect(p.locator(".controls .alert")).toBeVisible({ timeout: 30000 });
  await p.locator(".controls").scrollIntoViewIfNeeded();
  await sizes(p, "controls");
  await button(ada, "Claim privately").click();
  await notice(ada, "Program paused");
  await button(p, "Resume program").click({ timeout: 30000 });
  await approve(p, "Resume program");
  await done(p);
  await button(ada, "Continue claiming").click();
  await claimed(ada);
  console.log("claims fail while paused and work once resumed");

  const manage = async (name, action) => {
    await button(p, "Show card for " + name).click();
    await button(p.locator("dialog"), action).click();
  };
  await manage("Ben", "Cancel and replace");
  await approve(p, "Cancel and replace");
  await button(p.locator("dialog"), "Show the new card").click();
  await shot(p, "replaced");
  const fresh = await p
    .getByRole("link", { name: "Open as household" })
    .getAttribute("href");
  assert.notEqual(fresh, cards[1]);
  await p.keyboard.press("Escape");
  // This page was opened before the card was cancelled, so the vault refuses it.
  await button(thief, "Claim privately").click();
  await notice(thief, "This card was cancelled");
  const [ben, late] = await Promise.all([
    open("ben", phone, fresh),
    open("late thief", phone, cards[1]),
  ]);
  await heading(late, "This card was cancelled.");
  await button(ben, "Claim privately").click({ timeout: 45000 });
  await claimed(ben);
  await Promise.all([thief, ben, late].map((page) => page.context().close()));
  console.log("a lost card is refused and its replacement works");

  await manage("Ada", "Cancel and replace");
  await expect(p.locator("dialog .notice")).toContainText("already claimed", {
    timeout: 40000,
  });
  await p.keyboard.press("Escape");
  await manage("Drew", "Remove household");
  await approve(p, "Remove household");
  await done(p);
  await button(p, "Add household").click();
  await p.locator("dialog input").first().fill("Eve");
  await button(p.locator("dialog"), "Add household").click();
  await expect(p.locator(".cards > div")).toHaveCount(4, { timeout: 60000 });
  await expect(p.locator(".cards")).toContainText("Eve");
  await expect(p.locator(".stats")).toContainText("2 of 5", { timeout: 30000 });

  await button(p, "Start round 2").click();
  await expect(p.locator("dialog")).toContainText("50 XLM", { timeout: 40000 });
  await sizes(p, "round");
  await approve(p, "Start round 2");
  await done(p);
  await p.reload();
  const eve = (await links(p))[3];
  const [spare, removed, again, newcomer] = await Promise.all([
    open("old card", phone, cards[1]),
    open("removed", phone, cards[3]),
    ada.goto(cards[0]).then(() => ada),
    open("eve", phone, eve),
  ]);
  await Promise.all([
    heading(spare, "This card was cancelled."),
    heading(removed, "This card was cancelled."),
    heading(again, "Round 2 is open."),
    heading(newcomer, "Your voucher is ready."),
  ]);
  await shot(again, "round-two");
  await Promise.all([
    button(again, "Claim round 2").click(),
    button(newcomer, "Claim privately").click(),
  ]);
  await Promise.all([claimed(again), claimed(newcomer)]);
  await expect(again.locator(".value")).toContainText("100 XLM");
  await Promise.all(
    [spare, removed, again, newcomer].map((page) => page.context().close()),
  );
  console.log("the same card claimed again in round 2, cancelled ones did not");
  const { program } = readClaim(new URL(cards[0]).hash);
  console.log("guardian program", program);

  const donor = await open("donor", phone, base + "/?report=" + program);
  await expect(donor.locator(".guarded tbody tr")).toHaveCount(6, {
    timeout: 45000,
  });
  await expect(donor.locator(".checks")).toContainText("per round");
  await expect(donor.locator(".checks")).toContainText("matches the totals");
  await donor.screenshot({ path: out + "/report.png", fullPage: true });
}

/** Return what nobody claimed. The vault only pays donors, so nobody signs. */
async function giveBack(p, total) {
  await button(p, "Return to donors").click({ timeout: 40000 });
  const box = p.locator("dialog");
  await expect(box.locator(".signers")).toHaveCount(0);
  await button(box, "Return 50 XLM").click({ timeout: 40000 });
  await expect(box.locator(".donemark")).toBeVisible({ timeout: 100000 });
  await done(p);
  await expect(p.locator(".dash .success")).toContainText(total, {
    timeout: 30000,
  });
}
/** Two minutes to claim, then the rest goes back. */
async function expiry() {
  const p = await agency("quick agency", "Name\nFay\nGus", {
    days: "2 min test",
  });
  const cards = await links(p);
  const fay = await open("fay", phone, cards[0]);
  await button(fay, "Claim privately").click({ timeout: 45000 });
  await claimed(fay);
  await expect(button(p, "Return to donors")).toBeEnabled({ timeout: 140000 });
  // The ledger clock may trail this computer's by a few seconds.
  await p.waitForTimeout(8000);
  const gus = await open("gus", phone, cards[1]);
  await heading(gus, "Claims have closed.");
  await giveBack(p, "0 + 50 + 0 + 50 = 100 XLM");
  await shot(p, "returned");
  await button(fay, "Pay 20 XLM").click();
  await notice(fay, "Payment confirmed");
  console.log("unclaimed money returned, the claimed voucher still pays");
}

/** Guardians close a 30-day program early. */
async function early() {
  const p = await agency("early agency", "Name\nKim\nLou");
  const cards = await links(p);
  const kim = await open("kim", phone, cards[0]);
  await button(kim, "Claim privately").click({ timeout: 45000 });
  await claimed(kim);
  const lou = await open("lou", phone, cards[1]);
  await heading(lou, "Your voucher is ready.");
  await button(p, "Close claims early").click({ timeout: 30000 });
  await approve(p, "Close claims");
  await done(p);
  await button(lou, "Claim privately").click();
  await notice(lou, "Claims have closed");
  await giveBack(p, "0 + 50 + 0 + 50 = 100 XLM");
  const { program } = readClaim(new URL(cards[0]).hash);
  const donor = await open("early donor", phone, base + "/?report=" + program);
  await expect(
    donor.locator('[aria-label="Returned to donors"]'),
  ).toContainText("50 XLM", { timeout: 45000 });
  await expect(donor.locator(".guarded").first()).toContainText(
    "Claims closed early",
  );
  await donor.screenshot({ path: out + "/early.png", fullPage: true });
  console.log("guardians closed a program early and its donor was repaid");
}

/** One screen for a judge, then a spending pass. */
async function beside() {
  const p = await agency("console", "Name\nHana\nIvo\nJun");
  const cards = await links(p);
  const started = Date.now();
  await button(p, "Show card for Hana").click();
  await button(p.locator("dialog"), "Try it beside this console").click();
  const home = p.frameLocator('iframe[title="Household phone"]');
  await button(home, "Claim privately").click({ timeout: 45000 });
  await claimed(home);
  await expect(p.locator(".stats")).toContainText("1 of 3", { timeout: 15000 });
  await home.getByRole("button", { name: /Airline/ }).click();
  await button(home, "Pay 20 XLM").click();
  await notice(home, "outside this program");
  await button(home, "Grocer").click();
  await button(home, "Pay 20 XLM").click();
  await notice(home, "Payment confirmed");
  await expect(p.locator(".dash .success")).toContainText("100 + 30 + 20 + 0", {
    timeout: 15000,
  });
  await sizes(p, "beside");
  await button(p, "Donor report").click();
  const report = p.frameLocator('iframe[title="Donor report"]');
  await expect(report.locator(".entries tbody tr")).toHaveCount(2, {
    timeout: 40000,
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    "claim, refusal, payment and report in one screen:",
    seconds,
    "s",
  );
  assert(seconds < 90, "the split view tour takes too long");
  await shot(p, "beside-report");
  await button(p, "Close live view").click();

  const ivo = await open("ivo", phone, cards[1]);
  await button(ivo, "Claim privately").click({ timeout: 45000 });
  await claimed(ivo);
  await button(ivo, "Share a spending pass").click();
  await ivo.getByLabel("Up to, in total (XLM)").fill("15");
  await shot(ivo, "pass-form");
  await button(ivo, "Create pass").click();
  await expect(ivo.locator(".shared .badge")).toHaveText("Active", {
    timeout: 60000,
  });
  await button(ivo, "Show code").click();
  await ivo.locator(".passes").screenshot({ path: out + "/pass.png" });
  await ivo.evaluate(
    () => (navigator.clipboard.writeText = async (t) => (window.copied = t)),
  );
  await button(ivo, "Copy pass link").click();
  const link = await ivo.evaluate(() => window.copied);
  const helper = await open("helper", phone, link);
  await heading(helper, "Shop for someone.");
  assert(!helper.url().includes("#"), "the pass key stays in the address");
  const pay = async (amount) => {
    await helper.getByLabel("Payment amount").fill(String(amount));
    await button(helper, `Pay ${amount} XLM`).click();
  };
  await pay(10);
  await notice(helper, "Payment confirmed");
  await shot(helper, "helper");
  await pay(6);
  await notice(helper, "more than this pass allows");
  await button(ivo, "Cancel pass").click();
  await expect(ivo.locator(".passes > .notice")).toContainText(
    "Pass cancelled confirmed",
    { timeout: 90000 },
  );
  await pay(1);
  await notice(helper, "The household cancelled this pass");
  await heading(helper, "This pass has ended.");
  await expect(ivo.locator(".value")).toContainText("40 XLM");
  const history = (page) =>
    page.locator(".history a").evaluateAll((all) =>
      all.map((a) => ({
        label: a.previousElementSibling.textContent,
        hash: a.href.split("/").pop(),
        ledger: Number(a.textContent.match(/\d+/)[0]),
      })),
    );
  const pass = [...(await history(ivo)), ...(await history(helper))]
    .filter((t) => /pass|payment/i.test(t.label))
    .sort((a, b) => a.ledger - b.ledger);
  assert.equal(pass.length, 3);
  fs.writeFileSync(out + "/pass-run.json", JSON.stringify(pass));
  console.log("a spending pass paid, hit its limit and was cancelled");
}

/** The largest list a tree holds, claimed by its last card. */
async function scale() {
  const names = new Set();
  // Fixed pseudo-random names, so the list is the same on every run.
  for (let x = 7; names.size < 4096;) {
    let name = "";
    for (let i = 0; i < 14; i++) {
      x = (x * 48271) % 2147483647;
      name += String.fromCharCode(97 + (x % 26));
    }
    names.add(name[0].toUpperCase() + name.slice(1, 7) + " " + name.slice(7));
  }
  const p = await open("large agency", desktop, base + "/?agency");
  await p.getByLabel("Amount per voucher").fill("0.5");
  await button(p, "Add households").click();
  const list = [...names].map((n, i) => `${n},ID-${100000 + i}`);
  await p.getByLabel("Household list file").setInputFiles({
    name: "list.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name,National ID\n" + list.join("\n")),
  });
  await button(p, "Review").click({ timeout: 30000 });
  await expect(p.locator(".split")).toContainText("4,096 household names");
  const started = Date.now();
  await button(p, "Fund & create vouchers").click();
  await expect(p.locator(".controls")).toBeVisible({ timeout: 110000 });
  const seconds = Math.round((Date.now() - started) / 1000);
  const cards = await links(p);
  assert.equal(cards.length, 4096);
  await shot(p, "large");
  const last = await open("last card", phone, cards[4095]);
  await button(last, "Claim privately").click({ timeout: 45000 });
  await claimed(last);
  await expect(p.locator(".stats")).toContainText("1 of 4", { timeout: 45000 });
  console.log(`4,096 cards issued in ${seconds} s, and the last one claimed`);
}

const parts = { guardians, expiry, early, beside, scale };
try {
  const chosen = process.argv[2] ? [process.argv[2]] : Object.keys(parts);
  const results = await Promise.allSettled(chosen.map((name) => parts[name]()));
  const failed = results.filter((r) => r.status === "rejected");
  for (const { reason } of failed) console.log(reason.message.slice(0, 700));
  if (failed.length || errors.length) {
    console.log(errors);
    for (const [who, p] of pages) {
      if (p.isClosed()) continue;
      const text = await p
        .evaluate(() => document.body.innerText)
        .catch((e) => e.message);
      console.log(`--- ${who}:`, text.slice(0, 260).replace(/\n+/g, " | "));
      await p.screenshot({ path: `${out}/error-${who}.png` }).catch(() => {});
    }
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
