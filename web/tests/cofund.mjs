// Co-funding on Testnet: several donors fund one pool from separate browsers,
// and after a two-minute claim period each gets an exact share back.
//   npm run test:cofund            both parts, or name one of: gifts, dollars
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { button, claimed, desktop, kit, notice, phone, scan } from "./kit.mjs";

const { open, sizes, copy, agency, links, run } = await kit("cofund");
const names = (n) =>
  Array.from({ length: n }, (_, i) => `Family ${i + 1}`).join("\n");
const amounts = (text) =>
  [...text.matchAll(/([\d,]+(?:\.\d+)?) XLM/g)].map((m) =>
    Number(m[1].replace(/,/g, "")),
  );
const programOf = async (p) =>
  (await p.locator(".dash .note").first().textContent()).match(/#(\d+)/)[1];

await run({
  async gifts() {
    const a = await agency("agency", { list: names(3), days: "2 min test" });
    const program = await programOf(a);
    const [card] = await links(a);
    const report = "/?report=" + program;
    const [first, second, household] = await Promise.all([
      open("donor-1", desktop, report),
      open("donor-2", phone, report),
      open("household", phone, card),
    ]);
    const fund = first.locator(".cofund");
    await expect(fund).toContainText("3 vouchers still to claim");
    // The code names the pool, and opens this page rather than a wallet.
    const link = await scan(first, ".pool .qr");
    const address = await copy(first, "Copy pool address");
    assert.match(address, /^W[A-Z2-7]{68}$/);
    assert(link.endsWith("/?fund=" + address), link);
    await Promise.all([
      sizes(first, "open"),
      (async () => {
        await button(household, "Claim privately").click();
        await claimed(household);
      })(),
      (async () => {
        await second.getByLabel("Amount to give").fill("33.3333333");
        await button(second, "Give 33.3333333 XLM").click();
        await notice(second, "Funding confirmed");
      })(),
    ]);
    await button(first, "1 voucher").click();
    await button(first, "Give 50 XLM").click();
    await notice(first, "Funding confirmed");
    await expect(first.locator(".yours")).toContainText("You gave 50 XLM");
    const table = first.getByRole("table", { name: "Who funded this pool" });
    await expect(table.locator("tbody tr")).toHaveCount(3, { timeout: 30000 });
    await sizes(first, "funded");

    await expect(fund).toContainText("Claims have closed", { timeout: 130000 });
    await first.waitForTimeout(6000);
    await button(first, "Return the unclaimed money").click();
    await notice(first, "returned confirmed");
    await expect(table).not.toContainText("Waiting", { timeout: 30000 });
    // Shares are worked out here again, from the gifts alone.
    const rows = await table
      .locator("tbody tr")
      .evaluateAll((all) =>
        all.map((r) => [...r.cells].map((c) => c.textContent).join(" | ")),
      );
    const units = (n) => BigInt(Math.round(n * 1e7));
    const gifts = rows.map((r) => amounts(r).map(units)).toReversed();
    const total = gifts.reduce((sum, [given]) => sum + given, 0n);
    const kept = total - units(50);
    let before = 0n;
    for (const [given, back] of gifts) {
      const point = (n) => (kept * n) / total;
      assert.equal(back, point(before + given) - point(before));
      before += given;
    }
    assert.equal(total, units(150 + 33.3333333 + 50));
    await expect(fund).toContainText("Every donor has their share back");
    await sizes(first, "returned");
    console.log("program", program, rows);
  },

  async dollars() {
    const donor = await open("usdc-donor", desktop, "/?agency");
    await button(donor, "Add households").click();
    await button(donor, "Paste from a spreadsheet").click();
    await donor.getByLabel("Household list", { exact: true }).fill(names(2));
    await button(donor, "Import pasted list").click();
    await button(donor, "Review").click();
    await button(donor, "Fund & create vouchers").click();
    await expect(donor.locator(".controls")).toBeVisible({ timeout: 110000 });
    const program = await programOf(donor);
    const p = await open("co-funder", desktop, "/?report=" + program);
    await button(p, "1 voucher").click();
    await button(p, "Give $25.00 USDC").click();
    await notice(p, "Funding confirmed");
    await expect(p.locator(".yours")).toContainText("You gave $25.00 USDC");
    await expect(p.locator(".cofund")).toContainText("3 vouchers still");
    await sizes(p, "dollars");
  },
});
