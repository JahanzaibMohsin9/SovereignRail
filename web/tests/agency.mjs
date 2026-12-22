// One agency, three households with phones, one with only a printed card, two
// shops and a donor on Stellar Testnet.
import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { cardsPrint } from "./print.mjs";
import assert from "node:assert/strict";
import { nothingCovered, watch } from "./health.mjs";
import { SAMPLE, parseRoster, readClaim } from "../src/roster.js";

const base = process.env.BASE_URL || "http://localhost:5173";
const out = "../target/agency";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME || "chrome",
});
const names = parseRoster(SAMPLE).flatMap((h) => [
  h.name.split(" ")[0],
  h.ref,
  h.id,
  h.phone,
]);
const cameras = [];
const phone = { width: 390, height: 844 };
const desktop = { width: 1440, height: 1000 };

async function run(asset) {
  const each = asset === "XLM" ? 50 : 25;
  const figure = (n) =>
    asset === "XLM"
      ? n.toLocaleString("en-US")
      : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2 });
  const cash = (n) => figure(n) + " " + asset;
  const private_ = [...names],
    errors = [],
    pages = [];
  // Look inside base64 transactions too, not only at the request text.
  function guard(p, who) {
    watch(p, who, errors);
    p.on("request", (r) => {
      const body = r.postData() || "";
      const decoded = (body.match(/[A-Za-z0-9+/=]{40,}/g) || []).map((b) =>
        Buffer.from(b, "base64").toString("latin1"),
      );
      const sent = [r.url().replace(/#.*/, ""), body, ...decoded].join("\n");
      for (const word of private_)
        if (sent.includes(word)) errors.push(who + " sent " + word);
    });
  }
  async function open(who, viewport, passkey, from = browser) {
    const context = await from.newContext({
      viewport,
      acceptDownloads: true,
    });
    const p = await context.newPage();
    guard(p, who);
    if (passkey) {
      const cd = await context.newCDPSession(p);
      await cd.send("WebAuthn.enable");
      await cd.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
    }
    pages.push([who, p]);
    return p;
  }
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const shot = async (p, name) => {
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name + " overflows",
    );
    await p.screenshot({ path: `${out}/${asset}-${name}.png`, fullPage: true });
  };
  const log = (...text) => console.log(asset, ...text);

  try {
    const agency = await open("agency", desktop);
    await agency.goto(base + "/?agency");
    if (asset === "XLM") await button(agency, "XLM").click();
    await shot(agency, "1-rules");
    await button(agency, "Add households").click();
    await button(agency, "Use a sample list").click();
    await expect(agency.locator(".reason")).toHaveText([
      "Same ID number",
      "Same phone",
    ]);
    await expect(button(agency, "Review")).toBeDisabled();
    await nothingCovered(agency, "repeats to review");
    await shot(agency, "2-repeats");
    await button(agency, "Remove row 13").click();
    await button(agency, "Keep both").click();
    await expect(agency.locator(".rosterhead")).toContainText("24 households");
    await button(agency, "Review").click();
    await shot(agency, "3-review");
    await expect(agency.locator(".split")).toContainText(cash(each * 24));
    await button(agency, "Fund & create vouchers").click();
    // Close the tab halfway through and carry on.
    await expect(agency.locator(".stages .active")).toHaveText(
      "Register the spending rules",
      { timeout: 60000 },
    );
    await shot(agency, "3-publishing");
    await agency.reload();
    await button(agency, "Continue creating vouchers").click();
    await expect(agency.locator(".stats")).toContainText("0 of 24", {
      timeout: 100000,
    });
    log("program published");
    await cardsPrint(
      agency,
      [
        ["en", "ar"],
        ["ar", "fr"],
        ["fr", "es"],
        ["en", ""],
      ],
      {
        dated: true,
        shot: { "en with ar": path.resolve(out, asset + "-cards-en-ar.png") },
      },
    );
    log("cards print in two languages with their last day");

    const saving = agency.waitForEvent("download");
    await button(agency, "Links as CSV").click();
    const csv = fs.readFileSync(await (await saving).path(), "utf8");
    const links = [...csv.matchAll(/"(http[^"]+)"/g)].map((m) => m[1]);
    assert.equal(links.length, 24);
    const parsed = links.map((l) => readClaim(new URL(l).hash));
    for (const { seed } of parsed)
      private_.push(seed, Buffer.from(seed, "hex").toString("latin1"));
    const program = parsed[0].program;
    const early = await open("early donor", phone);
    await early.goto(base + "/?report=" + program);
    await expect(early.locator(".next")).toContainText("No claims yet", {
      timeout: 45000,
    });
    const title = await early.locator(".report h1").boundingBox();
    assert(title.y < 844 / 2, "the report title starts too low on a phone");
    await shot(early, "3-report-empty");

    async function household(i, { passkey, spend }) {
      const p = await open("household " + i, phone, passkey);
      await p.goto(links[i]);
      await expect(p.locator("h1")).toHaveText("Your voucher is ready.", {
        timeout: 40000,
      });
      if (i === 3) await shot(p, "4-offer");
      if (passkey) await button(p, "Passkey").click();
      await button(p, "Claim privately").click();
      await expect(p.locator(".notice")).toContainText("Claim confirmed", {
        timeout: 110000,
      });
      assert(!p.url().includes("#"), "the credential stays in the address");
      if (i === 3) await shot(p, "5-claimed");
      log("household", i, "claimed");
      if (!spend) return;
      await expect(p.getByLabel("Payment amount")).toHaveValue(
        String(each * 0.4),
      );
      await p.getByRole("button", { name: /Airline/ }).click();
      await button(p, "Pay " + cash(each * 0.4)).click();
      await expect(p.locator(".notice")).toContainText("outside this program", {
        timeout: 40000,
      });
      await button(p, "Grocer").click();
      await button(p, "Pay " + cash(each * 0.4)).click();
      await expect(p.locator(".notice")).toContainText("Payment confirmed", {
        timeout: 60000,
      });
      await p.reload();
      await expect(p.locator(".value")).toContainText(String(each * 0.6), {
        timeout: 40000,
      });
      log("household", i, "paid and reopened");
    }
    // No phone: a shop scans the printed card with its camera.
    async function assisted(i) {
      await button(agency, "Show card for " + parseRoster(csv)[i].name).click();
      const qr = await agency.locator("dialog .qr").screenshot();
      await agency.keyboard.press("Escape");
      const desk = await open("card on a desk", { width: 1280, height: 960 });
      await desk.setContent(
        `<body style="margin:0;background:#b9a88f;display:grid;place-items:center;height:100vh"><img style="width:600px;rotate:4deg" src="data:image/png;base64,${qr.toString("base64")}">`,
      );
      const film = path.resolve(out, asset + "-card.mjpeg");
      fs.writeFileSync(film, await desk.screenshot({ type: "jpeg" }));
      const camera = await chromium.launch({
        channel: process.env.CHROME || "chrome",
        args: [
          "--use-fake-ui-for-media-stream",
          "--use-fake-device-for-media-stream",
          "--use-file-for-fake-video-capture=" + film,
        ],
      });
      cameras.push(camera);
      const shop = await open("shop", phone, false, camera);
      await shop.goto(base + "/?assist");
      await button(shop, "Scan QR code with camera").click();
      await expect(shop.locator("h1")).toHaveText("Take payment.", {
        timeout: 45000,
      });
      await expect(shop.locator(".value")).toContainText(String(each));
      assert.equal(shop.url(), base + "/?assist");
      const checkout = async (p, amount) => {
        await p.getByLabel("Payment amount").fill(amount);
        const pay = button(p, "Pay " + cash(Number(amount)));
        await expect(pay).toBeDisabled();
        await p.getByRole("checkbox").check();
        await pay.click();
      };
      await checkout(shop, String(each * 2));
      await expect(shop.locator(".notice")).toContainText("is left");
      await checkout(shop, String(each * 0.4));
      await expect(shop.locator(".paid")).toContainText(cash(each * 0.6), {
        timeout: 110000,
      });
      await shot(shop, "5-assisted");
      const kept = await shop.evaluate(async () => {
        const { keys } = await new Promise((ok) => {
          const r = indexedDB.open("keyval-store");
          r.onsuccess = () => {
            const q = r.result
              .transaction("keyval")
              .objectStore("keyval")
              .getAllKeys();
            q.onsuccess = () => ok({ keys: q.result });
          };
        });
        return keys.filter((k) => k.startsWith("voucher"));
      });
      assert.deepEqual(kept, [], "the shop's phone kept the card");
      log("printed card", i, "claimed and paid by a shop");
      // The same card works on a different phone, with the money left on it.
      const second = await open("second shop", phone);
      await second.goto(base + "/?assist");
      await second.getByLabel("Or paste the card’s link").fill(links[i]);
      await button(second, "Open").click();
      await expect(second.locator(".value")).toContainText(String(each * 0.6), {
        timeout: 45000,
      });
      await second.getByRole("button", { name: "Pharmacy" }).click();
      await checkout(second, String(each * 0.6));
      await expect(second.locator(".paid")).toContainText("now empty", {
        timeout: 60000,
      });
      log("printed card", i, "emptied at a second shop");
    }
    // A visitor without a card makes one and pays with it.
    async function visitor() {
      const p = await open("visitor", phone);
      await p.goto(base + "/?assist");
      await button(p, "Make a demo card").click();
      await button(p, "Use this card here").click({ timeout: 110000 });
      await expect(p.locator("h1")).toHaveText("Take payment.", {
        timeout: 45000,
      });
      await expect(p.locator(".shops button")).toHaveCount(2);
      await p.getByLabel("Payment amount").fill("5");
      await p.getByRole("checkbox").check();
      await shot(p, "5-demo-card");
      await button(p, "Pay 5 XLM").click();
      await expect(p.locator(".paid")).toContainText("45 XLM", {
        timeout: 110000,
      });
      log("visitor paid with a demo card");
    }
    await Promise.all([
      visitor(),
      household(3, { spend: true }),
      household(11, { passkey: true, spend: true }),
      household(23, {}),
      assisted(7),
    ]);

    // A backup opens the same program on another computer.
    const file = agency.waitForEvent("download");
    await button(agency, "Save backup").click();
    await agency.getByLabel("Backup password").fill("test password");
    await button(agency, "Download backup").click();
    const backup = path.resolve(out, asset + "-backup.json");
    await (await file).saveAs(backup);
    const packed = fs.readFileSync(backup, "utf8");
    for (const word of private_) assert(!packed.includes(word));
    const other = await open("second computer", desktop);
    await other.goto(base + "/?agency");
    await button(other, "Restore a program from a backup").click();
    await other.getByLabel("Backup file").setInputFiles(backup);
    await other.getByLabel("Backup password").fill("wrong password");
    await button(other, "Restore program").click();
    await expect(other.getByRole("alert")).toContainText("Wrong password");
    await shot(other, "7-restore");
    await other.getByLabel("Backup password").fill("test password");
    await button(other, "Restore program").click();
    await expect(other.locator(".cards > div")).toHaveCount(24);
    await button(other, "Show card for Okafor family").click();
    await expect(
      other.getByRole("link", { name: "Open as household" }),
    ).toHaveAttribute("href", links[0]);
    log("backup restored on another computer");

    const copied = await open("copied card", phone);
    await copied.goto(links[3]);
    await expect(copied.locator("h1")).toHaveText(
      "This card was already used.",
      { timeout: 40000 },
    );
    const forged = await open("forged card", phone);
    const last = links[5].at(-3) === "A" ? "B" : "A";
    await forged.goto(links[5].slice(0, -3) + last + links[5].slice(-2));
    await expect(forged.getByRole("alert")).toContainText("does not belong", {
      timeout: 40000,
    });
    await shot(forged, "6-forged");
    log("copied and forged cards refused");

    await expect(agency.locator(".stats")).toContainText("4 of 24", {
      timeout: 45000,
    });
    await button(agency, "Show all 8").click({ timeout: 45000 });
    await expect(agency.locator(".event .claim")).toHaveCount(4, {
      timeout: 45000,
    });
    await shot(agency, "7-console");
    await button(agency, "Show card for Okafor family").click();
    await agency
      .locator("dialog")
      .screenshot({ path: `${out}/${asset}-8-card.png` });
    await agency.keyboard.press("Escape");
    await agency.setViewportSize(phone);
    await shot(agency, "9-console-mobile");
    agency.on("dialog", (d) => d.accept());
    await button(agency, "Clear private codes from this browser").click();
    await expect(agency.locator(".handout")).toContainText("codes are cleared");
    await agency.reload();
    await expect(agency.locator(".handout")).toContainText(
      "codes are cleared",
      {
        timeout: 20000,
      },
    );
    await expect(button(agency, "Print cards")).toHaveCount(0);

    const donor = await open("donor", phone);
    await donor.goto(base + "/?receipt=" + program);
    await button(donor, "Show all 8").click({ timeout: 45000 });
    await expect(donor.locator(".event .claim")).toHaveCount(4, {
      timeout: 45000,
    });
    await expect(donor.locator(".event .payment")).toHaveCount(4);
    const totals = [each * 20, each * 2.2, each * 1.8, 0].map((n) =>
      figure(Math.round(n * 1e7) / 1e7),
    );
    await expect(donor.locator(".sheet .success")).toContainText(
      totals.join(" + ") + " = " + cash(each * 24),
    );
    const seen = await donor.locator("body").innerText();
    for (const word of private_) assert(!seen.includes(word));
    await shot(donor, "10-donor");
    await donor.goto(base + "/?report=" + program);
    await expect(donor.locator(".checks")).toContainText(
      "Every claim and payment is listed",
      { timeout: 45000 },
    );
    await expect(donor.locator(".entries tbody tr")).toHaveCount(8);
    await expect(donor.locator(".report .stats")).toContainText("of 24");
    assert.equal(await donor.locator(".details, .stated").count(), 0);
    const report = await donor.locator("body").innerText();
    for (const word of private_) assert(!report.includes(word));
    await shot(donor, "11-report-mobile");
    await agency.setViewportSize(desktop);
    await agency.goto(base + "/?report=" + program);
    await agency.getByText("Add your organization, area and costs").click();
    await agency.getByLabel("Organization").fill("Example Relief");
    await agency.getByLabel("Distribution area").fill("Riverside");
    await expect(agency.locator(".stated")).toContainText(
      "25 rows checked before the vouchers were created, 1 removed, 1 possible match",
    );
    await agency.reload();
    await expect(agency.locator(".report header")).toContainText(
      "Example Relief · Riverside",
      { timeout: 45000 },
    );
    await shot(agency, "12-report");
    await agency.pdf({ path: `${out}/${asset}-report.pdf`, format: "A4" });
    assert.deepEqual(errors, []);
    log("donor totals match", base + "/?receipt=" + program);
  } catch (e) {
    console.log(asset, e.message, errors);
    for (const [who, p] of pages) {
      if (p.isClosed()) continue;
      const text = await p.evaluate(() => document.body.innerText);
      console.log(who, p.url().split("#")[0], text.slice(0, 500));
      await p.screenshot({ path: `${out}/error-${asset}-${who}.png` });
    }
    throw e;
  }
}
try {
  const results = await Promise.allSettled(
    (process.argv[2] ? [process.argv[2]] : ["XLM"]).map(run),
  );
  for (const r of results) if (r.status === "rejected") throw r.reason;
} finally {
  await Promise.all([browser, ...cameras].map((b) => b.close()));
}
