// What a printed sheet of claim cards has to get right, on A4 and on Letter.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { scan } from "./kit.mjs";

const codes = ["en", "es", "fr", "ar"];
/** One language alone, and every pair in both orders. */
export const everyPair = codes.flatMap((first) => [
  [first, ""],
  ...codes.filter((c) => c !== first).map((second) => [first, second]),
]);

/**
 * Print the cards in each language choice. Every card must sit on the shared cut
 * lines, keep its text inside them and hold a code that a phone can read.
 */
export async function cardsPrint(p, pairs, { shot, dated } = {}) {
  await p.evaluate(() => {
    window.print = () => {};
    // Making a PDF also says that printing is over, which removes the cards.
    addEventListener(
      "afterprint",
      (e) => window.keepCards && e.stopImmediatePropagation(),
      true,
    );
  });
  const before = p.viewportSize();
  const problems = [];
  for (const [first, second] of pairs) {
    const what = first + (second && " with " + second);
    await p.getByLabel("Card language").selectOption(first);
    await p.getByLabel("Second language").selectOption(second);
    await p.getByRole("button", { name: "Print cards", exact: true }).click();
    const sheet = p.locator(".printout");
    await expect(sheet).toHaveAttribute("lang", first, { timeout: 40000 });
    await expect(
      sheet.locator("article").first().locator("[lang]"),
    ).toHaveCount(second ? 2 : 1);
    if (dated)
      await expect(sheet.locator(".until").first()).toContainText("20");
    await p.emulateMedia({ media: "print" });
    // The width between the margins of an A4 page.
    await p.setViewportSize({ width: 703, height: 1032 });
    const wrong = await sheet.evaluate((sheet) => {
      const found = [];
      const near = (a, b) => Math.abs(a - b) < 1;
      for (const page of sheet.children) {
        const boxes = [...page.children].map((e) => e.getBoundingClientRect());
        for (const [i, b] of boxes.entries()) {
          if (
            !near(b.width, boxes[0].width) ||
            !near(b.height, boxes[0].height)
          )
            found.push(`card ${i} has another size`);
          if (i % 2 && !near(b.top, boxes[i - 1].top))
            found.push(`card ${i} is out of line`);
          if (i > 1 && !near(b.left, boxes[i - 2].left))
            found.push(`card ${i} is out of line`);
        }
      }
      for (const card of sheet.querySelectorAll("article")) {
        const box = card.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(card).paddingTop) / 2;
        for (const e of card.querySelectorAll("h2, p, b, strong, bdi, svg")) {
          const r = e.getBoundingClientRect();
          if (
            r.bottom > box.bottom - pad ||
            r.left < box.left + pad ||
            r.right > box.right - pad ||
            e.scrollWidth > e.clientWidth + 1
          )
            found.push("cut off: " + e.textContent.slice(0, 40));
        }
        const parts = [...card.children].map((e) => e.getBoundingClientRect());
        for (let i = 1; i < parts.length; i++)
          if (parts[i].top < parts[i - 1].bottom - 1)
            found.push("overlaps: " + card.children[i].className);
      }
      return [...new Set(found)];
    });
    problems.push(...wrong.map((text) => what + ": " + text));
    if (shot?.[what]) await p.screenshot({ path: shot[what] });
    const link = await scan(p, ".printout .qr >> nth=0");
    assert(link.includes("/?claim") && link.includes("#"), what);
    if (!second) {
      const pages = await sheet.locator("section").count();
      await p.evaluate(() => (window.keepCards = true));
      for (const format of ["A4", "Letter"]) {
        const pdf = await p.pdf({ format, preferCSSPageSize: false });
        const printed = pdf.toString("latin1").match(/\/Type \/Page\b/g).length;
        assert.equal(printed, pages, `${format} pages in ${what}`);
      }
    }
    await p.emulateMedia({ media: null });
    await p.setViewportSize(before);
    await p.evaluate(() => {
      window.keepCards = false;
      dispatchEvent(new Event("afterprint"));
    });
    await expect(sheet).toHaveCount(0);
  }
  assert.deepEqual(problems, []);
}
