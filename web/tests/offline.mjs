// Working without a connection, against Stellar Testnet: an agency prepares its
// cards offline, and a shop takes payments offline and settles them later.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readClaim } from "../src/roster.js";
import {
  button,
  claimed,
  desktop,
  heading,
  kit,
  notice,
  phone,
  scan,
} from "./kit.mjs";

const { open, shot, sizes, copy, agency, links, run } = await kit("offline");
const tablet = { width: 945, height: 818 };

/** Wait until the service worker has stored the app, then cut the connection. */
async function disconnect(...pages) {
  for (const p of pages) {
    await p.waitForFunction(() => navigator.serviceWorker.controller, null, {
      timeout: 60000,
    });
    await p.context().setOffline(true);
    const [worker] = p.context().serviceWorkers();
    const reached = await worker.evaluate(() =>
      fetch("/not-stored").then(
        () => true,
        () => false,
      ),
    );
    assert(!reached, "the service worker still has a connection");
    await expect(p.locator(".offlinebar")).toBeVisible();
  }
}
const connect = (...pages) =>
  Promise.all(pages.map((p) => p.context().setOffline(false)));

async function office() {
  const p = await open("office", desktop, "/?agency");
  await disconnect(p);
  await p.reload();
  await expect(p.locator(".offlinebar")).toHaveText(
    "Offline mode · working locally",
  );
  await button(p, "XLM").click();
  await sizes(p, "office-rules");
  await button(p, "Add households").click();
  await button(p, "Paste from a spreadsheet").click();
  await p
    .getByLabel("Household list", { exact: true })
    .fill("Name,ID\nAda Okoro,A-100\nBen Silva,B-200\nAda Okoro,A-100");
  await button(p, "Import pasted list").click();
  await sizes(p, "office-list");
  await button(p, "Remove row 3").click();
  await button(p, "Review").click();
  await sizes(p, "office-review");
  await button(p, "Prepare cards offline").click();
  await expect(p.locator("h1")).toContainText("ready to print.", {
    timeout: 60000,
  });
  const saving = p.waitForEvent("download");
  await button(p, "Save backup").click();
  await p.getByLabel("Backup password").fill("correct horse battery");
  await button(p, "Download backup").click();
  const backup = fs.readFileSync(await (await saving).path(), "utf8");
  // Whole values: three letters alone turn up in random base64 by chance.
  const sealed = Buffer.from(JSON.parse(backup).data, "base64");
  console.log("backup size", backup.length);
  for (const value of ["Ada Okoro", "Ben Silva", "A-100", "B-200"])
    assert(
      !backup.includes(value) && !sealed.includes(value),
      "the backup is encrypted",
    );
  await p.getByLabel("Card language").selectOption("ar");
  await sizes(p, "office-prepared");

  // Keep the printed sheet on screen, the way the print dialog would see it.
  await p.evaluate(() => (window.print = () => {}));
  await button(p, "Print cards").click();
  const sheet = p.locator(".printout");
  await expect(sheet).toHaveAttribute("dir", "rtl");
  await p.emulateMedia({ media: "print" });
  await expect(sheet.locator("article").first()).toBeVisible();
  await expect(p.locator("nav")).toBeHidden();
  await shot(p, "office-print-ar");
  const card = await scan(p, ".printout .qr >> nth=0");
  await p.emulateMedia({ media: null });
  assert(card.includes("/?claim&lang=ar#"));
  await p.reload();
  await expect(p.locator("h1")).toContainText("ready to print.");
  await expect(button(p, "Connect to publish")).toBeDisabled();
  console.log("a list was checked, sealed, backed up and printed offline");

  // The printed card says plainly that it is too early.
  const early = await open("early", phone, card);
  await expect(early.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(early.locator('[role="alert"]')).toBeVisible({ timeout: 60000 });
  await shot(early, "early-ar");

  await connect(p);
  await button(p, "Fund & create vouchers").click();
  await expect(p.locator(".controls")).toBeVisible({ timeout: 110000 });
  await early.reload();
  await early.locator(".primary.wide").click({ timeout: 60000 });
  await expect(early.locator(".notice")).toContainText("تم التأكيد", {
    timeout: 90000,
  });
  await sizes(early, "claimed-ar");
  console.log("the card printed offline worked once the program was funded");
}

async function counter(cancelled) {
  const p = await agency("agency", { list: "Name\nAda\nBen\nCleo" });
  const cards = await links(p);
  const { program } = readClaim(new URL(cards[0]).hash);
  const [ada, till] = await Promise.all([
    open("ada", phone, cards[0], { passkey: true }),
    open("till", tablet, "/?merchant=" + program),
  ]);
  await till.locator(".picks button").first().click({ timeout: 60000 });
  await heading(till, "Enter the bill.");
  await button(ada, "Passkey").click({ timeout: 60000 });
  await button(ada, "Claim privately").click();
  await claimed(ada);

  // Ada shares a pass, and Ben's printed card makes its first payment online.
  await button(ada, "Share a spending pass").click();
  await ada.getByLabel(/^Up to, in total/).fill("10");
  await button(ada, "Create pass").click();
  await expect(ada.locator(".passes > .notice")).toContainText(
    "Pass shared confirmed",
    { timeout: 90000 },
  );
  const pass = await copy(ada, "Copy pass link");
  const helper = await open("helper", phone, pass);
  await heading(helper, "Shop for someone.");
  await charge("2");
  await button(till, "Scan printed card").click();
  await till.getByLabel("Or paste the card’s link").fill(cards[1]);
  await button(till.locator(".readcode"), "Open").click();
  await till.getByRole("checkbox").check({ timeout: 60000 });
  await till.locator(".primary.wide").click();
  await expect(till.locator(".settled")).toBeVisible({ timeout: 90000 });
  await button(till, "Next customer").click();
  await expect(till.locator(".ready")).toContainText("can check: 2", {
    timeout: 90000,
  });

  async function charge(amount) {
    await till.getByLabel("Amount", { exact: true }).fill(amount);
    await button(till, "Charge voucher").click();
    await expect(till.locator(".asking .qr")).toBeVisible();
    return scan(till, ".asking .qr");
  }
  async function present(text) {
    await till.getByLabel("Or paste the approval").fill(text);
    await button(till.locator(".readcode"), "Open").click();
  }
  /** A customer scans the bill, approves it, and shows the code. */
  async function approve(who, bill, amount, name) {
    await who.getByLabel("Six-digit till code").fill(bill);
    await button(who.locator(".readcode"), "Open").click();
    await heading(who, "Pay this bill?").catch(() => {});
    if (name) await sizes(who, name + "-bill");
    await button(who, `Approve ${amount} XLM`).click();
    // Chrome's virtual authenticator leaves this phone believing it is online,
    // like Wi-Fi without internet. It has to say so and still offer a way.
    const unaware = button(who, "The shop has no connection");
    await expect(
      who.locator(".approval .qr").or(who.locator(".notice.error")),
    ).toBeVisible({ timeout: 60000 });
    if (await who.locator(".notice.error").count()) {
      await notice(who, "There is no connection");
      await unaware.click();
    }
    await expect(who.locator(".approval .qr")).toBeVisible();
    if (name) await sizes(who, name + "-approval");
    const text = await scan(who, ".approval .qr");
    assert.equal(text, await copy(who, "Copy approval"));
    await button(who, "Done").click();
    return text;
  }
  const refused = (reason) =>
    expect(till.locator('.panel [role="alert"]').first()).toContainText(reason);
  const accepted = async (amount) => {
    await expect(till.locator(".settled")).toContainText(
      "Verified offline · Queued for settlement",
    );
    await expect(till.locator(".settled h1")).toHaveText(amount + " XLM");
  };
  const next = () => button(till, "Next customer").click();
  const collect = () => button(till, "Scan the customer’s approval").click();

  if (cancelled) return refusedLater();

  await disconnect(ada, helper, till);
  await Promise.all([ada.reload(), helper.reload(), till.reload()]);
  await heading(till, "Enter the bill.");
  const bill = await charge("12");
  await sizes(till, "till-bill");
  const first = await approve(ada, bill, "12", "ada");
  await sizes(ada, "ada-reserved");
  await collect();
  await sizes(till, "till-collect");
  // One changed character breaks the signature.
  const at = first.length - 40;
  await present(
    first.slice(0, at) + (first[at] === "A" ? "B" : "A") + first.slice(at + 1),
  );
  await expect(till.locator('.panel [role="alert"]').first()).toBeVisible();
  console.log(
    "altered approval:",
    await till.locator('.panel [role="alert"]').first().textContent(),
  );
  await present(first);
  await accepted("12");
  await sizes(till, "till-verified");
  await next();

  const second = await charge("5");
  await collect();
  await present(first);
  await refused("different bill");
  await present(await approve(helper, second, "5", "helper"));
  await accepted("5");
  await next();

  // The pass allows 10 in total and 5 is already promised.
  const large = await charge("6");
  await helper.getByLabel("Six-digit till code").fill(large);
  await button(helper.locator(".readcode"), "Open").click();
  await expect(button(helper, "Approve 6 XLM")).toBeDisabled();
  await button(helper, "Not now").click();
  await collect();
  await till.getByLabel("Or paste the approval").fill(cards[1]);
  await button(till.locator(".readcode"), "Open").click();
  await till.getByRole("checkbox").check();
  await button(till, "Approve 6 XLM").click();
  await accepted("6");
  await next();
  await expect(till.locator(".queue strong")).toHaveText("23 XLM");
  await sizes(till, "till-queue");
  console.log("three customers paid with no connection at all");

  await connect(till);
  await button(till, "Settle all now").click();
  await expect(till.locator(".queue .is-settled")).toHaveCount(3, {
    timeout: 120000,
  });
  await expect(till.locator(".takings strong")).toHaveText("25 XLM", {
    timeout: 60000,
  });
  await sizes(till, "till-settled");
  await connect(ada, helper);
  await expect(ada.locator(".outstanding")).toHaveCount(0, { timeout: 60000 });
  await expect(ada.locator(".ticket")).toContainText("33", { timeout: 60000 });
  await expect(helper.locator(".outstanding")).toHaveCount(0, {
    timeout: 60000,
  });
  console.log("one press settled all three, and the balances agree");

  // A pass cancelled in the meantime is the risk that the till explains.
  async function refusedLater() {
    await disconnect(helper, till);
    const last = await charge("2");
    const promise = await approve(helper, last, "2");
    await collect();
    await present(promise);
    await accepted("2");
    await next();
    await button(ada, "Cancel pass").click();
    await expect(ada.locator(".passes > .notice")).toContainText(
      "Pass cancelled confirmed",
      { timeout: 90000 },
    );
    await connect(till);
    await button(till, "Settle all now").click();
    await expect(till.locator(".queue .is-refused")).toContainText(
      "The household cancelled this pass",
      { timeout: 60000 },
    );
    await sizes(till, "till-refused");
    console.log("a cancelled pass was refused at settlement, program", program);
  }
}
const shop = () => counter(false);
const cancelled = () => counter(true);

await run({ office, shop, cancelled });
