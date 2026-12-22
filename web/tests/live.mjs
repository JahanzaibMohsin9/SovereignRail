import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { watch } from "./health.mjs";
const base = process.env.BASE_URL || "http://localhost:5173";
const capture = process.env.RECORD === "1";
const out = "../target/record";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME || "chrome",
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run(asset) {
  const passkey = asset === "USDC";
  const recording = capture && !passkey;
  const size = { width: 1440, height: 1000 };
  const context = await browser.newContext({
    viewport: size,
    recordVideo: recording ? { dir: out, size } : undefined,
  });
  const p = await context.newPage();
  const errors = [];
  p.on("requestfailed", (r) =>
    console.log(asset, new URL(r.url()).host, r.failure().errorText),
  );
  watch(p, "judge", errors);
  p.on("request", (r) => {
    if (/"(secret|salt|entropy|privateKey)"\s*:/.test(r.postData() || ""))
      errors.push("Unexpected private field");
  });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const pause = async (ms = 2500) => {
    if (recording) await sleep(ms);
  };
  const status = async (text) => {
    await expect(p.locator(".notice")).toContainText(text, { timeout: 115000 });
    console.log(asset, text);
  };
  try {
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
    await p.goto(base, { waitUntil: "networkidle" });
    if (passkey) await button("Passkey").click();
    else await button("500 XLM").click();
    await pause(3500);
    await button("Start live demo").click();
    await status("Funding confirmed");
    await pause();
    // A step may only change once its transaction is confirmed.
    await p.evaluate(() => {
      window.early = [];
      const check = () => {
        const text = document.body.innerText;
        if (/— (XLM|USDC)/.test(text)) window.early.push("empty amount");
        const busy = document.querySelector(".notice .spin");
        if (busy && /Payment settled\.|Check live totals/.test(text))
          window.early.push("settled while " + busy.parentElement.innerText);
      };
      new MutationObserver(check).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
    const steady = async () =>
      assert.deepEqual(await p.evaluate(() => window.early), []);
    await button(passkey ? "Claim $0.50 USDC" : "Claim 50 XLM").click();
    await status("Claim confirmed");
    await steady();
    await pause();
    if (!recording) {
      await p.reload();
      await expect(button("Try duplicate claim")).toBeVisible({
        timeout: 30000,
      });
    }
    await button("Try duplicate claim").click();
    await status("Already claimed");
    await pause(3000);
    await button("Airline").click();
    const approve = button(passkey ? "Approve $0.20 USDC" : "Approve 20 XLM");
    await pause(1100);
    await approve.click();
    await status("outside this program");
    await pause(3500);
    if (!recording) {
      await button("Grocer").click();
      await p.getByLabel("Payment amount").fill("99");
      await button(passkey ? "Approve $99.00 USDC" : "Approve 99 XLM").click();
      await status("Insufficient voucher balance");
      await p.getByLabel("Payment amount").fill(passkey ? "0.20" : "20");
    }
    await button("Grocer").click();
    await pause(1400);
    await approve.click();
    await expect(p.locator("h1")).toHaveText("Settling payment…");
    await status("Payment confirmed");
    await expect(p.locator("h1")).toHaveText("Payment settled.");
    await expect(p.locator(".value")).toContainText(passkey ? "0.3" : "30");
    await pause(3500);
    await button("Check live totals").click();
    await expect(p.locator(".sheet .success")).toContainText(
      passkey
        ? "$4.50 + $0.30 + $0.20 + $0.00 = $5.00 USDC"
        : "450 + 30 + 20 + 0 = 500",
      { timeout: 30000 },
    );
    await pause(5200);
    const id = (await p.locator(".sheet h2").innerText()).split("#")[1];
    const log = await p.locator(".sheet .history a").evaluateAll((links) =>
      links.map((a) => ({
        hash: a.href.split("/").pop(),
        ledger: Number(a.textContent.match(/\d+/)[0]),
        label: a.previousElementSibling.textContent,
      })),
    );
    const link = base + "/?receipt=" + id;
    console.log(asset, link);
    const publicPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await publicPage.goto(link);
    await expect(publicPage.locator(".success")).toBeVisible({
      timeout: 30000,
    });
    assert(
      await publicPage.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const exported = await publicPage
      .locator("[download]")
      .getAttribute("href");
    const data = JSON.parse(decodeURIComponent(exported.split(",")[1]));
    assert(
      !/secret|owner|recipient|wallet|leaf|salt/i.test(JSON.stringify(data)),
    );
    assert.equal(data.asset, asset);
    assert.equal(data.claims, "1");
    assert.equal(data.payments, "1");
    await publicPage.screenshot({
      path: out + "/" + asset + "-mobile.png",
      fullPage: true,
    });
    await publicPage.close();
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      out + "/" + asset + ".json",
      JSON.stringify({ receipt: data, log }, null, 2),
    );
    return id;
  } catch (e) {
    console.log(
      asset,
      (await p.locator("body").innerText()).slice(0, 1250),
      errors,
    );
    await p.screenshot({
      path: out + "/" + asset + "-error.png",
      fullPage: true,
    });
    throw e;
  } finally {
    await context.close();
    if (recording) await p.video().saveAs(out + "/walkthrough.webm");
  }
}
try {
  const results = await Promise.allSettled(
    (process.argv[2] ? [process.argv[2]] : ["XLM", "USDC"]).map(run),
  );
  for (const r of results) if (r.status === "rejected") throw r.reason;
  if (results.length === 2) assert.notEqual(results[0].value, results[1].value);
} finally {
  await browser.close();
}
