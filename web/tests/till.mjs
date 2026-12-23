// A shop charges vouchers from its own till, against Stellar Testnet: by till code,
// by QR code, from a printed card, and as a shop that guardians have just approved.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readClaim } from "../src/roster.js";
import { nothingCovered } from "./health.mjs";
import { button, claimed, heading, kit, notice, phone, scan } from "./kit.mjs";

const { open, shot, sizes, copy, agency, links, run } = await kit("till");
const tablet = { width: 945, height: 818 };
const settled = (till) =>
  expect(till.locator(".settled")).toContainText("settled on Stellar", {
    timeout: 60000,
  });
async function charge(till, amount) {
  await till.getByLabel("Amount").fill(amount);
  await button(till, "Charge voucher").click();
  await expect(till.locator(".asking .qr")).toBeVisible();
}
const code = async (till) => {
  await expect(till.getByLabel("Till code")).toHaveText(/^\d{3} \d{3}$/, {
    timeout: 60000,
  });
  return till.getByLabel("Till code").textContent();
};
/** The QR code on the till holds this link. */
const billOf = (till) => scan(till, ".asking .qr");

async function shop() {
  const p = await agency("agency", { list: "Name\nAda\nBen\nCleo" });
  const cards = await links(p);
  const { program } = readClaim(new URL(cards[0]).hash);
  const [ada, till] = await Promise.all([
    open("ada", phone, cards[0], { passkey: true }),
    open("till", tablet, "/?merchant=" + program),
  ]);
  await heading(till, "Which shop is this?");
  await sizes(till, "which-shop");
  await till.locator(".picks button").first().click();
  await heading(till, "Enter the bill.");
  await sizes(till, "enter-bill");
  await button(ada, "Passkey").click({ timeout: 60000 });
  await button(ada, "Claim privately").click();
  await claimed(ada);
  await expect(
    ada.locator(
      ".primary .lucide-fingerprint-pattern, .primary .lucide-fingerprint",
    ),
  ).toBeVisible();

  // The customer types the six digits.
  await charge(till, "12.5");
  const digits = await code(till);
  await sizes(till, "bill");
  await ada.getByLabel("Six-digit till code").fill(digits);
  await button(ada.locator(".readcode"), "Open").click();
  await heading(ada, "Pay this bill?");
  await expect(ada.locator(".bill")).toContainText("12.5 XLM");
  await sizes(ada, "approve-bill");
  await button(ada, "Approve 12.5 XLM").click();
  await settled(till);
  await expect(till.locator(".settled a")).toBeVisible({ timeout: 40000 });
  await sizes(till, "settled");
  await expect(till.locator(".takings strong")).toHaveText("12.5 XLM");
  console.log("a till code was paid and the till turned green");

  // A code that is not open is refused, and so is a bill that was changed.
  await button(ada, "Open").waitFor({ timeout: 40000 });
  await ada.getByLabel("Six-digit till code").fill("000001");
  await button(ada.locator(".readcode"), "Open").click();
  await expect(ada.locator('.context [role="alert"]').first()).toContainText(
    "No bill has that code",
    { timeout: 30000 },
  );

  // The camera opens the bill's link in the browser that holds the voucher.
  await button(till, "Next customer").click();
  await charge(till, "7");
  const link = await billOf(till);
  assert(link.includes("/?pay#"));
  await ada.goto(link);
  await heading(ada, "Pay this bill?");
  await button(ada, "Approve 7 XLM").click();
  await settled(till);
  await ada.goto("about:blank");
  await ada.goto(link);
  await notice(ada, "already paid");
  console.log("a scanned bill was paid once and refused the second time");

  // Ben has only a printed card, so the till scans it.
  await button(till, "Next customer").click();
  await charge(till, "20");
  await button(till, "Scan printed card").click();
  await expect(till.locator(".bill")).toContainText("20 XLM");
  await sizes(till, "scan-card");
  await till.getByLabel("Or paste the card’s link").fill(cards[1]);
  await button(till.locator(".readcode"), "Open").click();
  const agreed = till.getByRole("checkbox");
  await agreed.waitFor({ timeout: 60000 });
  await agreed.check();
  await shot(till, "card-consent");
  await till.locator(".primary.wide").click();
  await settled(till);
  await expect(till.locator(".settled")).toContainText("Left on the card");
  await expect(till.locator(".takings strong")).toHaveText("39.5 XLM", {
    timeout: 40000,
  });
  console.log("a printed card paid a bill and the day's total adds up");

  // Guardians approve a new shop, and it is paid straight away.
  await button(p, "Register a local shop").click();
  await p.getByLabel("Shop name").fill("Corner Bakery");
  await sizes(p, "register");
  await button(p, "Continue to signatures").click();
  const box = p.locator("dialog");
  await button(box, "Sign as Relief agency").click({ timeout: 60000 });
  await button(box, "Sign as Independent auditor").click({ timeout: 40000 });
  await button(box, "Approve shop").click({ timeout: 40000 });
  await expect(box.locator(".donemark")).toBeVisible({ timeout: 100000 });
  await button(box, "Done").click();
  const row = p.locator(".shoplist > div", { hasText: "Corner Bakery" });
  await expect(row).toContainText("Added by guardians", { timeout: 40000 });
  await p.locator(".shopsbox").scrollIntoViewIfNeeded();
  await sizes(p, "shops");
  await button(p, "Open till for Corner Bakery").click();
  const pane = p.frameLocator('iframe[title="Shop till"]');
  await pane.getByLabel("Amount").fill("9", { timeout: 60000 });
  await shot(p, "beside-till");
  await button(pane, "Charge voucher").click();
  await expect(pane.getByLabel("Till code")).toHaveText(/^\d{3} \d{3}$/, {
    timeout: 60000,
  });
  const local = await pane.getByLabel("Till code").textContent();
  await ada.goto(cards[0]);
  await ada.getByLabel("Six-digit till code").fill(local, { timeout: 60000 });
  await button(ada.locator(".readcode"), "Open").click();
  await expect(ada.locator(".bill")).toContainText("Corner Bakery", {
    timeout: 30000,
  });
  await button(ada, "Approve 9 XLM").click();
  await expect(pane.locator(".settled")).toBeVisible({ timeout: 60000 });
  await shot(p, "beside-settled");
  const report = await open("report", tablet, "/?report=" + program);
  await expect(report.getByLabel("Paid to each shop")).toContainText(
    "Corner Bakery",
    { timeout: 60000 },
  );
  console.log("a shop approved by two guardians was paid, program", program);
}

/** A shop makes its own account and the agency gets only its public details. */
async function join() {
  const p = await agency("agency two", { list: "Name\nFay\nGus" });
  const { program } = readClaim(new URL((await links(p))[0]).hash);
  const till = await open("new shop", phone, "/?merchant=" + program);
  await button(till, "My shop is not listed").click({ timeout: 60000 });
  await till.getByLabel("Shop name").fill("Hill Pharmacy");
  await button(till, "Pharmacy").click();
  await button(till, "Create shop account").click();
  await heading(till, "Ask the agency.");
  await shot(till, "ask-agency");
  const details = await copy(till, "Copy shop details");
  await button(p, "Register a local shop").click();
  await button(p, "It sent its details").click();
  await p.getByLabel("Shop details").fill(details);
  await button(p, "Continue to signatures").click();
  const box = p.locator("dialog");
  await button(box, "Sign as Relief agency").click({ timeout: 60000 });
  await button(box, "Sign as Donor representative").click({ timeout: 40000 });
  await button(box, "Approve shop").click({ timeout: 40000 });
  await expect(box.locator(".donemark")).toBeVisible({ timeout: 100000 });
  await till.getByRole("link", { name: "Open my till once approved" }).click();
  await heading(till, "Enter the bill.");
  await button(box, "Done").click();
  await button(p, "Stop Hill Pharmacy").click({ timeout: 40000 });
  await button(box, "Sign as Relief agency").click({ timeout: 40000 });
  await button(box, "Sign as Donor representative").click({ timeout: 40000 });
  await button(box, "Stop shop").click({ timeout: 40000 });
  await expect(box.locator(".donemark")).toBeVisible({ timeout: 100000 });
  await till.reload();
  await expect(till.locator('[role="alert"]')).toContainText("stopped", {
    timeout: 60000,
  });
  console.log("a shop joined with its own account, then guardians stopped it");
}

/** A visitor with nothing at all can try both sides. */
async function demo() {
  const till = await open("demo", phone, "/?merchant");
  await sizes(till, "open-till");
  await button(till, "Use a demo program").click();
  await till.locator(".picks button").first().click({ timeout: 110000 });
  await charge(till, "5");
  // The digits have a quiet placeholder, and every button is as wide as the card.
  await expect(till.locator(".shimmer")).toBeVisible();
  await sizes(till, "bill-waiting");
  await code(till);
  for (const viewport of [{ width: 1280, height: 800 }, tablet, phone]) {
    await till.setViewportSize(viewport);
    const widths = await till.locator(".asking > .wide").evaluateAll((all) =>
      all.map((e) => {
        const { left, right } = e.getBoundingClientRect();
        return Math.round(left) + "-" + Math.round(right);
      }),
    );
    assert(widths.length >= 4 && new Set(widths).size === 1, widths.join());
  }
  await nothingCovered(till, "a bill on the till");
  await sizes(till, "bill");
  const [customer] = await Promise.all([
    till.context().waitForEvent("page"),
    till
      .getByRole("link", { name: "Open the demo customer’s voucher" })
      .click(),
  ]);
  await button(customer, "Claim privately").click({ timeout: 60000 });
  await claimed(customer);
  await customer.getByLabel("Six-digit till code").fill(await code(till));
  await button(customer.locator(".readcode"), "Open").click();
  await button(customer, "Approve 5 XLM").click({ timeout: 40000 });
  await settled(till);
  console.log("the demo program works from an empty browser");
}
/** A page that closes right after paying must not mistake the next bill for it. */
async function unfinished() {
  const p = await agency("agency", { list: "Name\nAda\nBen" });
  const cards = await links(p);
  const { program } = readClaim(new URL(cards[0]).hash);
  const [ada, till] = await Promise.all([
    open("ada", phone, cards[0]),
    open("till", tablet, "/?merchant=" + program),
  ]);
  await till.locator(".picks button").first().click({ timeout: 60000 });
  await button(ada, "Claim privately").click({ timeout: 60000 });
  await claimed(ada);
  // The payment is sent, but this page never hears that it was confirmed.
  const rpc = /soroban-testnet/;
  const hold = (page) =>
    page.route(rpc, (route) =>
      route.request().postDataJSON()?.method === "getTransaction"
        ? undefined
        : route.fallback(),
    );
  const paid = async (amount) => {
    await settled(till);
    await expect(till.locator(".settled h1")).toHaveText(amount + " XLM");
  };
  async function approve(amount) {
    await charge(till, amount);
    await ada.getByLabel("Six-digit till code").fill(await code(till));
    await button(ada.locator(".readcode"), "Open").click();
    await button(ada, `Approve ${amount} XLM`).click();
    await paid(amount);
  }
  async function card(amount, closing) {
    await charge(till, amount);
    await button(till, "Scan printed card").click();
    await till.getByLabel("Or paste the card’s link").fill(cards[1]);
    await button(till.locator(".readcode"), "Open").click();
    await till.getByRole("checkbox").check({ timeout: 60000 });
    if (closing) await hold(till);
    await till.locator(".primary.wide").click();
    await paid(amount);
  }
  await hold(ada);
  await approve("7");
  await ada.goto("about:blank");
  await ada.unroute(rpc);
  await ada.goto(cards[0]);
  await button(till, "Next customer").click();
  await approve("9");
  await notice(ada, "Payment confirmed");
  await expect(ada.locator(".ticket")).toContainText("34");
  console.log("a voucher paid the next bill after an unfinished payment");

  await button(till, "Next customer").click();
  await card("4");
  await button(till, "Next customer").click();
  await card("5", true);
  await till.unroute(rpc);
  await till.reload();
  await card("6");
  await expect(till.locator(".takings strong")).toHaveText("31 XLM", {
    timeout: 40000,
  });
  console.log("a printed card did the same, and the day's total adds up");
}

/** A customer lowers the amount in the bill's link before paying it. */
async function short() {
  const p = await agency("short-agency", { list: "Name\nAda\nBen" });
  const cards = await links(p);
  const { program } = readClaim(new URL(cards[0]).hash);
  const [ada, till] = await Promise.all([
    open("short-ada", phone, cards[0]),
    open("short-till", tablet, "/?merchant=" + program),
  ]);
  await heading(till, "Which shop is this?");
  await till.locator(".picks button").first().click();
  await heading(till, "Enter the bill.");
  await button(ada, "Claim privately").click();
  await claimed(ada);
  await charge(till, "12.5");
  const [page, data] = (await billOf(till)).split("#");
  const bill = JSON.parse(Buffer.from(data, "base64url"));
  bill[2] = "1000";
  await ada.goto(
    page + "#" + Buffer.from(JSON.stringify(bill)).toString("base64url"),
  );
  await heading(ada, "Pay this bill?");
  await button(ada, "Approve 0.0001 XLM").click();
  await heading(till, "This bill is not fully paid.");
  await expect(till.locator(".short")).toContainText(
    "0.0001 XLM of 12.5 XLM arrived. 12.4999 XLM is missing.",
  );
  await expect(till.locator(".settled")).toHaveCount(0);
  await sizes(till, "short");
  await button(till, "Charge 12.4999 XLM").click();
  await expect(till.locator(".asking .qr")).toBeVisible();
  await ada.goto(await billOf(till));
  await button(ada, "Approve 12.4999 XLM").click();
  await settled(till);
  await expect(till.locator(".takings strong")).toHaveText("12.5 XLM", {
    timeout: 40000,
  });
  console.log("a lowered bill warned the shop, and the rest was charged");
}

await run({ shop, join, demo, unfinished, short });
