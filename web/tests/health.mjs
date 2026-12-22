// What every browser test watches for, whatever it is testing.
import assert from "node:assert/strict";

/** Collect script errors, console errors and calls the test faucet refused. */
export function watch(p, who, errors) {
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  p.on("console", (m) => {
    // Tests that drop the connection cause these on purpose.
    if (m.type() === "error" && !/net::ERR_|WebSocket/.test(m.text()))
      errors.push(`${who} logged: ${m.text()} ${m.location().url}`);
  });
  p.on("response", (r) => {
    if (r.url().includes("friendbot") && r.status() >= 400)
      errors.push(`${who}: the faucet answered ${r.status()}`);
  });
}

/**
 * Scroll through the page and compare boxes. The bar with Back and Next must
 * never cross a button, a field or a card, and nothing may lie on a button.
 */
export async function nothingCovered(p, what) {
  const covered = await p.evaluate(async () => {
    const found = new Set();
    const bar = document.querySelector(".task > .pager");
    const name = (e) =>
      (e.getAttribute("aria-label") || e.innerText || e.tagName)
        .replace(/\s+/g, " ")
        .slice(0, 40);
    const things =
      "main :is(button, a, input, select, textarea, .repeats article)";
    const end = document.documentElement.scrollHeight;
    for (let y = 0; y < end; y += 90) {
      scrollTo({ top: y, behavior: "instant" });
      await new Promise(requestAnimationFrame);
      const b = bar?.getBoundingClientRect();
      for (const e of document.querySelectorAll(things)) {
        const r = e.getBoundingClientRect();
        const list = e.closest(".roster, .cards");
        // Rows of a list that scrolls by itself are clipped by that list.
        if (!e.checkVisibility() || !r.width || !r.height || list) continue;
        if (
          b &&
          !bar.contains(e) &&
          r.bottom > b.top + 1 &&
          r.top < b.bottom - 1 &&
          r.right > b.left + 1 &&
          r.left < b.right - 1
        )
          found.add("the bar crosses " + name(e));
        const x = (r.left + r.right) / 2,
          middle = (r.top + r.bottom) / 2;
        if (middle < 0 || middle >= innerHeight || x < 0 || x >= innerWidth)
          continue;
        const top = document.elementFromPoint(x, middle);
        if (top && !e.contains(top) && !top.contains(e))
          found.add(name(e) + " lies under " + name(top));
      }
    }
    scrollTo({ top: 0, behavior: "instant" });
    return [...found];
  });
  assert.deepEqual(covered, [], what);
}

/** Every amount to type reads left to right, $ 12.50 USDC, in any language. */
export async function amountsReadLeftToRight(p, what) {
  const fields = await p.locator(".amount:visible").evaluateAll((all) =>
    all.map((e) => ({
      dir: e.getAttribute("dir"),
      parts: [...e.childNodes].map((node) => {
        const range = document.createRange();
        range.selectNode(node);
        return range.getBoundingClientRect().left;
      }),
    })),
  );
  for (const { dir, parts } of fields) {
    assert.equal(dir, "ltr", what);
    assert.deepEqual(
      parts,
      parts.toSorted((a, b) => a - b),
      `${what}: the amount is reversed`,
    );
  }
  return fields.length;
}
