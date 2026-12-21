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
  await expect(p.locator(".sheet").first()).toContainText("500 XLM");
  assert.deepEqual(errors, []);
  console.log("Production UI and offline evidence passed");
} finally {
  await b?.close();
  await server.close();
}
