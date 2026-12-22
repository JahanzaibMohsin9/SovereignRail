// What the Testnet browser tests share: separate browser profiles, screenshots at
// the three sizes the design is made for, and running parts side by side.
import { chromium, expect } from "@playwright/test";
import fs from "node:fs";
import assert from "node:assert/strict";
import jsqr from "jsqr";

export const base = process.env.BASE_URL || "http://localhost:5173";
export const phone = { width: 390, height: 844 };
export const desktop = { width: 1280, height: 800 };
export const button = (p, name) => p.getByRole("button", { name, exact: true });
export const notice = (p, text) =>
  expect(p.locator(".notice")).toContainText(text, { timeout: 90000 });
export const claimed = (p) => notice(p, "laim confirmed");
export const heading = (p, text) =>
  expect(p.locator("h1")).toHaveText(text, { timeout: 60000 });

/** Read a QR code from the page, as a camera would see it. */
export async function scan(p, selector) {
  const rows = await p.locator(selector).evaluate(async (svg) => {
    const size = svg.viewBox.baseVal.width * 4;
    const copy = svg.cloneNode(true);
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", size);
    copy.setAttribute("height", size);
    const image = new Image();
    image.src =
      "data:image/svg+xml," +
      encodeURIComponent(new XMLSerializer().serializeToString(copy));
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), {
      width: size,
      height: size,
    });
    const brush = canvas.getContext("2d");
    brush.drawImage(image, 0, 0, size, size);
    const { data } = brush.getImageData(0, 0, size, size);
    let dots = "";
    for (let i = 0; i < data.length; i += 4) dots += data[i] > 128 ? 1 : 0;
    return dots;
  });
  const size = Math.sqrt(rows.length);
  const pixels = new Uint8ClampedArray(rows.length * 4);
  for (let i = 0; i < rows.length; i++)
    pixels.fill(rows[i] === "1" ? 255 : 0, i * 4, i * 4 + 3);
  return jsqr(pixels, size, size)?.data;
}

export async function kit(folder) {
  const out = "../target/" + folder;
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.CHROME || "chrome",
  });
  const errors = [],
    pages = [];

  async function open(who, viewport, url, { context, passkey } = {}) {
    context ||= await browser.newContext({
      viewport,
      acceptDownloads: true,
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const p = await context.newPage();
    p.on("pageerror", (e) => errors.push(who + ": " + e.message));
    p.on("crash", () => errors.push(who + " crashed"));
    p.on("request", (r) => {
      // Guardian seeds, card codes and pass keys never leave the page.
      if (/"(seed|secret|salt|entropy)"\s*:/.test(r.postData() || ""))
        errors.push(who + " sent a private field");
    });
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
    await p.goto(url.startsWith("http") ? url : base + url);
    return p;
  }
  const shot = async (p, name) => {
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name + " overflows",
    );
    await p.screenshot({ path: `${out}/${name}.png` });
  };
  /** Check and capture a screen at the sizes the design is made for. */
  async function sizes(p, name) {
    const before = p.viewportSize();
    for (const viewport of [{ width: 945, height: 818 }, phone, desktop]) {
      await p.setViewportSize(viewport);
      await p.waitForTimeout(250);
      await shot(p, `${name}-${viewport.width}`);
    }
    await p.setViewportSize(before);
  }
  /** Copy with a page's own button, as a person would. */
  async function copy(p, name) {
    await button(p, name).click();
    return p.evaluate(() => navigator.clipboard.readText());
  }
  /** Go through the agency's form. `list` is pasted, `codes` are enrolled. */
  async function agency(who, { list, codes, keys, days } = {}) {
    const p = await open(who, desktop, "/?agency");
    await button(p, "XLM").click();
    if (days) await button(p, days).click();
    await button(p, "Add households").click();
    if (list) {
      await button(p, "Paste from a spreadsheet").click();
      await p.getByLabel("Household list", { exact: true }).fill(list);
      await button(p, "Import pasted list").click();
    }
    if (codes) await codes(p);
    await button(p, "Review").click();
    if (keys) {
      await button(p, "Separate devices").click();
      for (const [i, key] of keys.entries())
        await p.getByLabel(`Guardian ${i + 2}’s public key`).fill(key);
      await expect(p.locator(".guardiankey code")).toHaveCount(2);
      await sizes(p, "keys");
    }
    await button(p, "Fund & create vouchers").click();
    await expect(p.locator(".controls")).toBeVisible({ timeout: 110000 });
    return p;
  }
  async function links(p) {
    const saving = p.waitForEvent("download");
    await button(p, "Links as CSV").click();
    const csv = fs.readFileSync(await (await saving).path(), "utf8");
    return [...csv.matchAll(/"(http[^"]+)"/g)].map((m) => m[1]);
  }
  /** Run the named parts at once, and save every screen if one fails. */
  async function run(parts) {
    try {
      const chosen = process.argv[2] ? [process.argv[2]] : Object.keys(parts);
      const started = Date.now();
      const timed = async (name) => {
        await parts[name]();
        console.log(
          name,
          "took",
          Math.round((Date.now() - started) / 1000),
          "s",
        );
      };
      const results = await Promise.allSettled(chosen.map(timed));
      const failed = results.filter((r) => r.status === "rejected");
      for (const { reason } of failed)
        console.log((reason.stack || reason.message).slice(0, 1500));
      if (failed.length || errors.length) {
        console.log(errors);
        for (const [who, p] of pages)
          if (!p.isClosed())
            await p
              .screenshot({ path: `${out}/failed-${who}.png`, fullPage: true })
              .catch(() => {});
        process.exitCode = 1;
      } else console.log("passed:", chosen.join(", "));
    } finally {
      await browser.close();
    }
  }
  return { open, shot, sizes, copy, agency, links, run, out };
}
