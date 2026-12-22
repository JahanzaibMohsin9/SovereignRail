// Every translated page in every language at the three sizes: nothing overflows
// and no English is left over. `voucher` follows a household and a shop live.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readClaim } from "../src/roster.js";
import es from "../src/lang/es.js";
import { button, kit, phone } from "./kit.mjs";
import { usedPhrases } from "./phrases.mjs";

const { open, sizes, agency, links, run } = await kit("languages");
const translated = ["es", "fr", "ar"];
// Some words are the same in two languages, such as "Total" or "Software".
const english = [...usedPhrases().keys()].filter(
  (text) => text.length > 8 && !text.includes("{") && es[text] !== text,
);

async function check(p, lang, name) {
  await expect(p.locator("html")).toHaveAttribute("lang", lang);
  await expect(p.locator("html")).toHaveAttribute(
    "dir",
    lang === "ar" ? "rtl" : "ltr",
  );
  const text = await p.locator("body").innerText();
  const left = english.filter((phrase) =>
    text.split("\n").some((line) => line.trim() === phrase),
  );
  assert.deepEqual(left, [], `${name} still has English`);
  await sizes(p, `${lang}-${name}`);
  // Translations run longer than English, so no word may be cut off by its box.
  const before = p.viewportSize();
  for (const width of [320, 390, 945, 1280]) {
    await p.setViewportSize({ width, height: 844 });
    const cut = await p.evaluate(() => {
      if (document.documentElement.scrollWidth > innerWidth)
        return ["the page is too wide"];
      return [...document.querySelectorAll("body *")]
        .filter(
          (e) =>
            e.checkVisibility() &&
            [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) &&
            !e.closest("select, svg, .sr-only"),
        )
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const style = getComputedStyle(e);
          return (
            r.width > 1 &&
            (r.left < -1 ||
              r.right > innerWidth + 1 ||
              (style.display !== "inline" &&
                (e.scrollWidth > e.clientWidth + 1 ||
                  (style.overflowY !== "visible" &&
                    e.scrollHeight > e.clientHeight + 1))))
          );
        })
        .map((e) => e.className + ": " + e.textContent.trim().slice(0, 40));
    });
    assert.deepEqual(cut, [], `${name} in ${lang} at ${width}px`);
  }
  await p.setViewportSize(before);
}

async function pages() {
  await Promise.all(
    translated.map(async (lang) => {
      for (const page of ["assist", "merchant", "enroll", "claim"]) {
        const p = await open(lang, phone, `/?${page}&lang=${lang}`);
        await p.locator(".panel").first().waitFor();
        await p.waitForTimeout(400);
        await check(p, lang, page);
        await p.context().close();
      }
    }),
  );
  // The choice is kept, and the switcher changes the page in place.
  const p = await open("switcher", phone, "/?assist&lang=fr");
  await expect(p.locator("h1")).toHaveText("Scannez une carte.");
  await p.goto(new URL("/?merchant", p.url()).href);
  await expect(p.locator("h1")).toHaveText("Ouvrez une caisse.");
  await p.locator(".language select").selectOption("ar");
  await expect(p.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(p.locator("h1")).toHaveText("افتح صندوق دفع.");
  await p.goto(new URL("/?report", p.url()).href);
  await expect(p.locator("html")).toHaveAttribute("lang", "en");
  await p.context().close();
}

async function voucher() {
  const office = await agency("agency", { list: "Name\nAda\nBen\nCleo" });
  const cards = await links(office);
  const { program } = readClaim(new URL(cards[0]).hash);
  await Promise.all(
    translated.map(async (lang, i) => {
      const at = cards[i].replace("/?claim", "/?claim&lang=" + lang);
      const p = await open(lang + "-household", phone, at);
      const main = p.locator(".primary.wide").first();
      await main.waitFor({ timeout: 60000 });
      await check(p, lang, "ready");
      await main.click();
      await expect(p.locator(".notice.success")).toBeVisible({
        timeout: 90000,
      });
      await check(p, lang, "voucher");
      await p.locator(".passes > .outline").click();
      await check(p, lang, "pass-form");
      await p.locator(".passes .primary.wide").click();
      await expect(p.locator(".passes > .notice.success")).toBeVisible({
        timeout: 60000,
      });
      await p.locator(".passes").scrollIntoViewIfNeeded();
      await check(p, lang, "pass-shared");

      const till = await open(
        lang + "-till",
        phone,
        `/?merchant=${program}&lang=${lang}`,
      );
      await till.locator(".picks button").first().click({ timeout: 60000 });
      // The amount reads 3 XLM in this order, also in a right-to-left page.
      const field = till.locator(".amount");
      assert.equal(await field.getAttribute("dir"), "ltr");
      const [number, whole] = await Promise.all([
        till.locator("#charge").boundingBox(),
        field.boundingBox(),
      ]);
      assert(number.x - whole.x < 40, lang + " amount is reversed");
      await till.locator("#charge").fill("3");
      await till.locator("form .primary").click();
      await expect(till.locator(".asking .qr")).toBeVisible();
      await expect(till.locator(".tillcode strong")).toHaveText(
        /^\d{3} \d{3}$/,
        { timeout: 60000 },
      );
      await check(till, lang, "till-bill");
    }),
  );
  await button(office, "Print cards").waitFor();
}

await run({ pages, voucher });
