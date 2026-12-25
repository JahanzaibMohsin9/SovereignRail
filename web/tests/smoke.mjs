// Production build check with no faucet requests or writes to Testnet.
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import { cardsPrint, everyPair } from "./print.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { enrollCode } from "../src/packet.js";
import agencyRun from "../src/agency-run.json" with { type: "json" };
import { amountsReadLeftToRight, nothingCovered, watch } from "./health.mjs";
import { updates } from "./update.mjs";
const recorded = ["agency", "guardian", "cofund", "video"].map(
  (run) =>
    JSON.parse(
      fs.readFileSync(new URL(`../src/${run}-run.json`, import.meta.url)),
    ).receipt.program,
);
const base = "http://127.0.0.1:4199";
const sizes = [
  [1280, 800],
  [945, 818],
  [390, 844],
];
const errors = [];
let browser;
/** A page of its own, with the checks that every part uses. */
async function open(path) {
  const p = await (await browser.newContext()).newPage();
  watch(p, path, errors);
  const button = (name) => p.getByRole("button", { name, exact: true });
  async function uncovered(what) {
    for (const [width, height] of sizes) {
      await p.setViewportSize({ width, height });
      await nothingCovered(p, `${what} at ${width}px`);
    }
  }
  // Every link stays visible and clickable, no page scrolls sideways, and no
  // button or household row is cut off or breaks in the middle of a word.
  async function fits(what) {
    for (const width of [320, 390, 560, 821, 867, 945, 1280]) {
      await p.setViewportSize({ width, height: 800 });
      const problem = await p.evaluate(() => {
        if (document.documentElement.scrollWidth > innerWidth)
          return "too wide";
        scrollTo(0, 0);
        for (const a of document.querySelectorAll(".tabs a")) {
          const r = a.getBoundingClientRect();
          const at = document.elementFromPoint(
            (r.left + r.right) / 2,
            (r.top + r.bottom) / 2,
          );
          if (at !== a || r.left < 0 || r.right > innerWidth)
            return a.textContent + " is hidden";
        }
        const range = document.createRange();
        for (const box of document.querySelectorAll(
          ".choice button, .roster b, .roster span",
        )) {
          if (box.scrollWidth > box.clientWidth + 1 && box.clientWidth)
            return box.textContent + " is cut off";
          const text = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
          while (text.nextNode())
            for (const word of text.currentNode.data.matchAll(/[^\s-]+/g)) {
              range.setStart(text.currentNode, word.index);
              range.setEnd(text.currentNode, word.index + word[0].length);
              const lines = [...range.getClientRects()].map((r) => r.top);
              if (new Set(lines.map(Math.round)).size > 1)
                return word[0] + " is broken over two lines";
            }
        }
      });
      assert.equal(problem, undefined, `${what} at ${width}px`);
    }
  }
  await p.goto(path === "about:blank" ? path : base + path);
  return { p, button, fits, uncovered };
}

async function home() {
  const { p, fits, uncovered } = await open("/");
  await expect(
    p.getByRole("button", { name: "Start live demo" }),
  ).toBeEnabled();
  await expect(p.locator(".value")).toContainText("$0.50 USDC");
  await expect(p.locator(".choice button").first()).toHaveText("$5.00 USDC");
  await p.getByRole("button", { name: "500 XLM" }).click();
  await expect(p.locator(".value")).toContainText("50 XLM");
  // Each attempt is put to the live vault, which has to refuse it.
  for (const [cheat, reason] of [
    ["Claim the same voucher twice", "Already claimed this round"],
    ["Claim without being on the list", "Eligibility proof rejected"],
    ["Buy a flight with grocery money", "outside this program"],
    ["Spend more than the voucher holds", "Insufficient voucher balance"],
  ]) {
    const row = p.locator(".cheats li", { hasText: cheat });
    await expect(async () => {
      await row.getByRole("button").click();
      await expect(row.locator(".refused")).toContainText(reason, {
        timeout: 15000,
      });
    }).toPass({ timeout: 60000 });
  }
  await fits("home");
  await uncovered("home");
  await p.setViewportSize({ width: 375, height: 820 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText("Evidence", { exact: true }).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(p.locator(".sheet:not(.verify)").nth(0)).toContainText(
    "$45.00 paid = $600.00 USDC",
  );
  await expect(p.locator(".sheet:not(.verify)").nth(1)).toContainText(
    "= 500 XLM",
  );
  const guarded = p.locator(".sheet:not(.verify)").nth(2);
  await expect(guarded).toContainText("Program paused");
  await expect(guarded).toContainText("New round opened");
  await expect(p.locator(".sheet:not(.verify)").nth(3)).toContainText(
    "Pass cancelled",
  );
  // The checks run against Testnet with other libraries, and only read.
  await p.getByRole("button", { name: "Verify now" }).click();
  await expect(p.locator(".score")).toHaveText("7 of 7 passed", {
    timeout: 60000,
  });
}

async function agency() {
  const { p, button, fits, uncovered } = await open("/?agency");
  await expect(button("Software")).toHaveCount(0);
  await expect(p.locator(".value")).toContainText("$25.00 USDC");
  await fits("rules");
  await uncovered("rules");
  await button("2 min test").click();
  await expect(button("2 min test")).toHaveAttribute("aria-pressed", "true");
  await button("30 days").click();
  await button("Organization stipend").click();
  await expect(button("Groceries")).toHaveCount(0);
  await expect(p.locator(".ticket")).toContainText("Software & travel");
  await button("Humanitarian relief").click();
  await button("Groceries").click();
  await button("Pharmacy").click();
  await expect(p.locator(".why")).toContainText("Choose at least one");
  await button("Shelter").click();
  await expect(p.locator(".why")).toHaveCount(0);
  await button("Groceries").click();
  await button("Pharmacy").click();
  await button("Shelter").click();
  await button("Add households").click();
  const template = p.waitForEvent("download");
  await button("Download CSV template").click();
  assert.match(
    fs.readFileSync(await (await template).path(), "utf8"),
    /"Household","National ID","Phone","Reference"/,
  );
  await expect(p.locator(".why")).toHaveText(
    "Add households or scan an enrollment code to continue.",
  );
  await fits("empty list");
  await uncovered("empty list");
  await button("Use a sample list").click();
  await expect(button("Review")).toBeDisabled();
  await expect(p.locator(".why")).toHaveText(
    "Resolve 2 possible repeats above to continue.",
  );
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height });
    await button("Clear list").click();
    await button("Use a sample list").click();
    // Loading a list brings the first question to the screen.
    await expect(p.locator(".decide").first()).toBeInViewport({ ratio: 1 });
  }
  await fits("repeats");
  await uncovered("repeats");
  // Printed cards and phones with their own secret share one list.
  await p.getByRole("button", { name: /^Self-enrollment/ }).click();
  await uncovered("enrollment codes");
  const codes = [7, 8].map((n) =>
    enrollCode({
      commitment: n.toString(16).padStart(64, "0"),
      label: "Phone " + n,
    }),
  );
  await p.getByLabel("Or paste enrollment codes").fill(codes.join(" "));
  await button("Open").click();
  await expect(p.locator(".rosterhead")).toContainText(
    "27 households · 25 printed cards, 2 with their own secret",
  );
  await expect(p.locator(".roster .secretbadge.own")).toHaveText([
    "Own secret",
    "Own secret",
  ]);
  await fits("a mixed list");
  for (const name of ["Remove Phone 7", "Remove Phone 8"])
    await button(name).click();
  await p.getByRole("button", { name: /^Printed cards/ }).click();
  await button("Paste from a spreadsheet").click();
  await p.getByLabel("Household list", { exact: true }).fill("One more family");
  await button("Import pasted list").click();
  await expect(p.locator(".rosterhead")).toContainText("26 households");
  await button("Remove One more family").click();
  await button("Remove row 13").click();
  await expect(p.locator(".crowd")).toContainText("1 of 24 households");
  await button("Undo").click();
  await expect(p.locator(".reason")).toHaveCount(2);
  await expect(p.locator(".roster > div").nth(12)).toContainText("Hadad");
  await button("Remove row 13").click();
  await button("Keep both").click();
  await button("Review").click();
  await expect(p.locator(".split")).toContainText("24 household names");
  await fits("issue cards");
  await uncovered("issue cards");
}

async function cards() {
  // Cards made before anything is published, in every pair of languages.
  const { p, button } = await open("/?agency");
  await button("Add households").click();
  await button("Paste from a spreadsheet").click();
  await p
    .getByLabel("Household list", { exact: true })
    .fill(
      "Name,Reference\nMontgomery-Featherstonehaugh extended household with grandparents and two cousins,HH-1\n" +
        "Ada,HH-2\nBen,HH-3\nCleo,HH-4\nDina,HH-5\nEli,HH-6\nFay,HH-7\nGus,HH-8\nHana,HH-9",
    );
  await button("Import pasted list").click();
  await button("Review").click();
  await p.getByText("Prepare the cards now and fund later").click();
  await expect(p.locator("h1")).toContainText("ready to print.");
  fs.mkdirSync("../target/smoke", { recursive: true });
  await cardsPrint(p, everyPair, {
    shot: {
      en: "../target/smoke/cards-en.png",
      "en with ar": "../target/smoke/cards-en-ar.png",
      "fr with es": "../target/smoke/cards-fr-es.png",
    },
  });
}

async function tools() {
  const { p, fits, uncovered } = await open("/");
  // The home page leads to every tool, and each page opens cleanly.
  await uncovered("home");
  const links = await p
    .locator(".tools-grid a")
    .evaluateAll((all) => all.map((a) => a.getAttribute("href")));
  assert.deepEqual(
    links,
    ["agency", "merchant", "guardian", "enroll", "assist", "replay"].map(
      (page) => "/?" + page,
    ),
  );
  for (const link of links) {
    await p.goto(base);
    await p.locator(`.tools-grid a[href="${link}"]`).click();
    await expect(p.locator("h1")).toBeVisible();
    await fits(link);
    await uncovered(link);
  }
}

async function language() {
  const { p } = await open("/?merchant");
  // The language menu is one line high, with its globe, at every size.
  for (const width of [320, 390, 945, 1280]) {
    await p.setViewportSize({ width, height: 844 });
    for (const lang of ["en", "ar"]) {
      await p.goto(base + "/?merchant&lang=" + lang);
      const menu = await p.locator(".language select").boundingBox();
      const globe = await p.locator(".language svg").first().boundingBox();
      assert(menu.height <= 38, `menu is ${menu.height}px at ${width}px`);
      assert(globe.width >= 14 && globe.x > menu.x, `no globe at ${width}px`);
      assert(globe.x + globe.width < menu.x + menu.width);
      const middle = (box) => box.y + box.height / 2;
      assert(
        Math.abs(middle(globe) - middle(menu)) <= 1,
        "globe is off centre",
      );
      // The page draws the arrow, so the browser must not add a second one.
      const look = await p.locator(".language select").evaluate((e) => {
        const style = getComputedStyle(e);
        return [
          style.appearance,
          style.webkitAppearance,
          style.backgroundImage,
          e.parentElement.querySelectorAll("svg").length,
        ];
      });
      assert.deepEqual(look, ["none", "none", "none", 2]);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${lang} till is too wide at ${width}px`,
      );
    }
  }
  // With the page's own arrow hidden, nothing may be left where it was.
  for (const page of ["merchant", "enroll"]) {
    await p.goto(base + `/?${page}&lang=en`);
    const arrow = p.locator(".language svg").last();
    const clip = await arrow.boundingBox();
    const colors = async () => {
      const shot = await p.screenshot({ clip });
      return p.evaluate(async (png) => {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const paint = canvas.getContext("2d");
        paint.drawImage(image, 0, 0);
        const { data } = paint.getImageData(0, 0, image.width, image.height);
        return new Set(new Uint32Array(data.buffer)).size;
      }, shot.toString("base64"));
    };
    assert((await colors()) > 1, `${page} has no arrow`);
    await arrow.evaluate((e) => (e.style.visibility = "hidden"));
    assert.equal(await colors(), 1, `${page} has a second arrow`);
  }
}

async function amounts() {
  // A dollar till in Arabic, opened for the recorded program. It only reads.
  const program = agencyRun.receipt.program;
  const { p } = await open(`/?merchant=${program}&lang=ar`);
  await p.locator(".picks button").first().click({ timeout: 60000 });
  await expect(p.locator(".amount b")).toHaveText("$");
  await p.locator("#charge").fill("12.50");
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height });
    assert.equal(await amountsReadLeftToRight(p, `till at ${width}px`), 1);
  }
  fs.mkdirSync("../target/smoke", { recursive: true });
  await p.screenshot({ path: "../target/smoke/till-ar.png" });
}

async function report() {
  // Without a number, the page opens the same report as the menu.
  const { p, fits, uncovered } = await open("/?report");
  await expect(p.locator("h1")).toHaveText("Riverside flood relief", {
    timeout: 60000,
  });
  await expect(p.locator(".report")).toContainText(
    "Program #" + agencyRun.receipt.program,
  );
  await fits("report");
  await uncovered("report");
  await p.goto(base + "/?report=abc");
  await expect(p.locator("main")).toHaveText("Invalid program number.");
}

/** Stellar's free service keeps events for a week. The reports must outlive it. */
async function expired() {
  for (const program of recorded) {
    const { p } = await open("about:blank");
    await p.route("https://soroban-testnet.stellar.org/**", async (route) => {
      const answer = await route.fetch().catch(() => null);
      // The app tries again after a dropped connection, so let it.
      if (!answer) return route.abort().catch(() => {});
      const body = await answer.json();
      if (body.result?.events) body.result.events = [];
      await route.fulfill({ response: answer, json: body });
    });
    await p.goto(base + "/?report=" + program);
    await expect(p.locator(".report"), program).toContainText(
      "Every claim and payment is listed below",
      { timeout: 60000 },
    );
    await p.context().close();
  }
}

async function broken() {
  const { p } = await open("/?claim&lang=en#broken");
  await expect(p.getByRole("alert")).toContainText("incomplete");
  await p.goto(base + "/?pass#broken");
  await expect(p.getByRole("alert")).toContainText("incomplete");
  await p.goto(base + "/?assist#broken");
  await p.getByLabel("Or paste the card’s link").fill("https://example.com");
  await p.getByRole("button", { name: "Open", exact: true }).click();
  await expect(p.getByRole("alert")).toContainText("not a claim card");
}

const server = await preview({
  preview: { port: 4199, host: "127.0.0.1", strictPort: true },
});
try {
  browser = await chromium.launch({ channel: process.env.CHROME || "chrome" });
  // All of it, or name one part, such as: node tests/smoke.mjs update
  const parts = {
    home,
    agency,
    cards,
    tools,
    language,
    amounts,
    report,
    expired,
    broken,
    update: () => updates(browser),
  };
  const chosen = process.argv[2] ? [process.argv[2]] : Object.keys(parts);
  await Promise.all(chosen.map((name) => parts[name]()));
  assert.deepEqual(errors, []);
  console.log("Production UI and offline evidence passed");
} finally {
  await browser?.close();
  await server.close();
}
