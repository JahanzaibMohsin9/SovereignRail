// Production build check with no faucet requests or writes to Testnet.
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import assert from "node:assert/strict";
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
  await p.getByRole("button", { name: "5 USDC" }).click();
  await expect(p.locator(".value")).toContainText("0.5 USDC");
  await p.getByText("Program options").click();
  await p.getByRole("checkbox").check();
  await expect(p.locator(".ticket")).toContainText("Travel & software");
  await p.setViewportSize({ width: 375, height: 820 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText("Evidence", { exact: true }).click();
  await expect(p.locator(".sheet").nth(0)).toContainText("90 paid = 1,200 XLM");
  await expect(p.locator(".sheet").nth(1)).toContainText("= 500 XLM");
  await p.goto("http://127.0.0.1:4199/?agency");
  await p.getByRole("button", { name: "Add households" }).click();
  await p.getByRole("button", { name: "Use a sample list" }).click();
  await expect(p.getByRole("button", { name: "Review" })).toBeDisabled();
  await p.getByRole("button", { name: "Remove row 13" }).click();
  await p.getByRole("button", { name: "Keep both" }).click();
  await p.getByRole("button", { name: "Review" }).click();
  await expect(p.locator(".split")).toContainText("24 household names");
  await p.goto("http://127.0.0.1:4199/?claim#broken");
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
