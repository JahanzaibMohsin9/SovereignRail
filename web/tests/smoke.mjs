// Production build check with no faucet requests or writes to Testnet.
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import assert from "node:assert/strict";
import fs from "node:fs";
const server = await preview({
  preview: { port: 4199, host: "127.0.0.1", strictPort: true },
});
let b;
try {
  b = await chromium.launch({ channel: process.env.CHROME || "chrome" });
  const p = await b.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:4199");
  await expect(
    p.getByRole("button", { name: "Start live demo" }),
  ).toBeEnabled();
  await expect(p.locator(".value")).toContainText("$0.50 USDC");
  await expect(p.locator(".choice button").first()).toHaveText("$5.00 USDC");
  await p.getByRole("button", { name: "500 XLM" }).click();
  await expect(p.locator(".value")).toContainText("50 XLM");
  await p.getByText("Program options").click();
  await p.getByRole("checkbox").check();
  await expect(p.locator(".ticket")).toContainText("Travel & software");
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
  await p.goto("http://127.0.0.1:4199/?agency");
  const button = (name) => p.getByRole("button", { name, exact: true });
  // Every link stays visible and clickable, and no page scrolls sideways.
  async function fits(what) {
    for (const width of [320, 390, 560, 821, 945, 1280]) {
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
        const next = document.querySelector(".task > .pager .primary");
        if (next && next.getBoundingClientRect().bottom > innerHeight)
          return "the next button is below the screen";
      });
      assert.equal(problem, undefined, `${what} at ${width}px`);
    }
  }
  await expect(button("Software")).toHaveCount(0);
  await expect(p.locator(".value")).toContainText("$25.00 USDC");
  await fits("rules");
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
  await fits("empty list");
  await button("Use a sample list").click();
  await expect(button("Review")).toBeDisabled();
  await expect(p.locator(".why")).toHaveText(
    "Resolve 2 possible repeats above to continue.",
  );
  for (const [width, height] of [
    [1280, 800],
    [945, 818],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height });
    await button("Replace list").click();
    await button("Use a sample list").click();
    const clear = await p.evaluate(() => {
      const box = document
        .querySelector(".repeats article .decide")
        .getBoundingClientRect();
      const bar = document.querySelector(".task > .pager");
      return box.top > 0 && box.bottom <= bar.getBoundingClientRect().top;
    });
    assert(clear, `repeat buttons are covered at ${width}px`);
  }
  await fits("repeats");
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
  await p.goto("http://127.0.0.1:4199/?claim#broken");
  await expect(p.getByRole("alert")).toContainText("incomplete");
  await p.goto("http://127.0.0.1:4199/?pass#broken");
  await expect(p.getByRole("alert")).toContainText("incomplete");
  await p.goto("http://127.0.0.1:4199/?assist#broken");
  await p.getByLabel("Or paste the card’s link").fill("https://example.com");
  await p.getByRole("button", { name: "Open", exact: true }).click();
  await expect(p.getByRole("alert")).toContainText("not a claim card");
  assert.deepEqual(errors, []);
  console.log("Production UI and offline evidence passed");
} finally {
  await b?.close();
  await server.close();
}
