// Three guardians in three browser profiles. No profile ever holds another's key,
// and nothing passes between them except the text a person would send.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readClaim } from "../src/roster.js";
import { frameReader, packRequest, readRequest } from "../src/packet.js";
import { button, desktop, heading, kit, notice, phone, scan } from "./kit.mjs";

const { open, shot, sizes, copy, agency, links, run, out } =
  await kit("multi-guardian");

async function guardian(name) {
  const p = await open(name, phone, "/?guardian");
  await sizes(p, "guardian-start");
  await p.getByLabel("Your organization").fill(name);
  await button(p, "Create my key").click();
  await heading(p, "What do you need to do?");
  return p;
}
async function paste(p, text) {
  await p.getByLabel("Or paste a request").fill(text);
  await button(p.locator(".readcode"), "Open").click();
}
const repack = (request, change) => {
  const { changes, messages, ...rest } = { ...request, ...change };
  return packRequest({
    ...rest,
    steps: changes.map((c, i) => ({ change: c, message: messages[i] })),
  });
};

async function cosign() {
  const [auditor, donor, stranger] = await Promise.all([
    guardian("Open Audit"),
    guardian("Donor council"),
    guardian("Somebody else"),
  ]);
  await sizes(auditor, "guardian-home");
  const keys = await Promise.all(
    [auditor, donor].map((g) => copy(g, "Copy public key")),
  );
  const p = await agency("agency", { list: "Name\nAda\nBen\nCleo", keys });
  const { program } = readClaim(new URL((await links(p))[0]).hash);
  // The agency's browser holds one private key, and only the others' public ones.
  const held = await p.evaluate(async () => {
    const db = await new Promise((done) => {
      const ask = indexedDB.open("keyval-store");
      ask.onsuccess = () => done(ask.result);
    });
    const all = await new Promise((done) => {
      const ask = db.transaction("keyval").objectStore("keyval").getAll();
      ask.onsuccess = () => done(ask.result);
    });
    return all.find((s) => s?.guardians).guardians.map((g) => !!g.seed);
  });
  assert.deepEqual(held, [true, false, false]);

  const ask = async (name) => {
    await button(p, name).click({ timeout: 60000 });
    const box = p.locator("dialog");
    await expect(box.getByText("Signs on its own device")).toHaveCount(2);
    await button(box, "Sign as Relief agency").click({ timeout: 40000 });
    await button(box, "Ask another guardian to sign").click({ timeout: 40000 });
    await button(box, "Copy request link").waitFor({ timeout: 60000 });
    return copy(box.page(), "Copy request link");
  };
  const link = await ask("Pause program");
  await sizes(p, "request");
  await button(p, "Show QR code").click();
  await shot(p, "moving-qr");
  // Every part comes round in turn, and a camera can join them again.
  const read = frameReader();
  let whole;
  for (let i = 0; i < 80 && !whole; i++) {
    const part = await scan(p, ".moving .qr");
    whole = part && read(part)?.text;
    await p.waitForTimeout(100);
  }
  assert(link.endsWith(whole));
  const request = readRequest(link);

  // Altered, foreign and unauthorized requests are refused before any signature.
  const wrong = [
    [
      repack(request, { changes: [{ kind: "pause", paused: false }] }),
      "says one thing and asks you to sign another",
    ],
    [
      repack(request, { changes: [{ kind: "close" }] }),
      "says one thing and asks you to sign another",
    ],
    [repack(request, { vault: "C" + "A".repeat(55) }), "different vault"],
    [
      repack(request, {
        approvals: { 1: request.approvals[0] },
      }),
      "A signature in this request is not valid",
    ],
    [link.slice(0, -300), "incomplete"],
  ];
  for (const [text, reason] of wrong) {
    await paste(donor, text);
    await notice(donor, reason);
  }
  await paste(stranger, link);
  await expect(stranger.locator(".checks .warn")).toContainText(
    "not one of this program’s guardians",
    { timeout: 40000 },
  );
  assert.equal(await stranger.locator(".primary").count(), 0);
  console.log("altered, foreign and unauthorized requests were refused");

  // The auditor opens the link, signs on their own device and sends it.
  await auditor.goto("about:blank");
  await auditor.goto(link);
  await heading(auditor, "Do you approve this?");
  await expect(auditor.locator(".asked")).toContainText("Pause the program");
  await expect(auditor.locator(".checks")).toContainText(
    "Relief agency has signed",
  );
  await sizes(auditor, "review");
  await button(auditor, "Sign and send to Stellar").click();
  await heading(auditor, "The program is paused.");
  await notice(auditor, "confirmed");
  await sizes(auditor, "sent");
  const sent = await auditor.locator(".notice a").getAttribute("href");
  await p.keyboard.press("Escape");
  await expect(p.locator(".requestbar")).toContainText("Two guardians signed", {
    timeout: 60000,
  });
  await expect(p.locator(".controls .alert")).toBeVisible({ timeout: 40000 });
  await shot(p, "agency-sees-pause");
  // The same signatures cannot pause the program again.
  await paste(donor, link);
  await expect(donor.locator('.panel [role="alert"]')).toContainText(
    "already on Stellar",
    { timeout: 40000 },
  );
  await button(donor, "Do not sign").click();
  console.log("two browser profiles paused program", program, sent);

  // This time the donor signs and hands it back, and the agency sends it.
  const next = await ask("Resume program");
  await paste(donor, next);
  await button(donor, "Sign and hand it back instead").click({
    timeout: 40000,
  });
  await heading(donor, "You have signed.");
  await sizes(donor, "hand-back");
  const reply = await copy(donor, "Copy request link");
  assert.deepEqual(Object.keys(readRequest(reply).approvals), ["0", "2"]);
  const box = p.locator("dialog");
  await box.getByLabel("Or paste their signature").fill(link);
  await button(box, "Open").click();
  await expect(box.locator(".notice")).toContainText("different request");
  await box.getByLabel("Or paste their signature").fill(reply);
  await button(box, "Open").click();
  await expect(p.locator(".requestbar")).toContainText("Two guardians signed", {
    timeout: 90000,
  });
  console.log("a signature that was handed back resumed the program");

  // Two outside guardians can act without the agency.
  await auditor.goto("about:blank");
  await auditor.goto(new URL("/?guardian", link).href);
  await auditor
    .getByRole("button", { name: /^Start a request myself/ })
    .click();
  await auditor.getByLabel("Program number").fill(String(program));
  await button(auditor, "Check").click();
  await button(auditor, "Close claims").click({ timeout: 40000 });
  await heading(auditor, "You have signed.");
  const close = await copy(auditor, "Copy request link");
  // Passed on as a file this time.
  const saving = auditor.waitForEvent("download");
  await button(auditor, "Save as file").click();
  await (await saving).saveAs(out + "/request.json");
  await donor.goto(new URL("/?guardian", link).href);
  await donor.getByLabel("Request file").setInputFiles(out + "/request.json");
  await expect(donor.locator(".asked")).toContainText("Close claims now", {
    timeout: 40000,
  });
  await button(donor, "Sign and send to Stellar").click();
  await heading(donor, "Claims are closed.");
  assert.equal(readRequest(close).changes[0].kind, "close");
  await button(donor, "Done").click();
  await donor.getByRole("button", { name: /^Start a request myself/ }).click();
  await donor.getByLabel("Program number").fill(String(program));
  await button(donor, "Check").click();
  await shot(donor, "watch");
  await button(donor, "Return money to donors").click({ timeout: 60000 });
  await heading(donor, "The money is back with its donors.");
  console.log("two guardians closed the program and returned the money");
}

/** A guardian moves to a new device with an encrypted key file. */
async function moved() {
  const old = await guardian("Old laptop");
  const mark = await old.locator(".context code").first().textContent();
  await button(old, "Back up key").click();
  await old.getByLabel("Password").fill("a long password");
  const saving = old.waitForEvent("download");
  await button(old, "Download key file").click();
  await (await saving).saveAs(out + "/key.json");
  const fresh = await open("new laptop", desktop, "/?guardian");
  await button(fresh, "I have a key file").click();
  await fresh.getByLabel("Key file").setInputFiles(out + "/key.json");
  await fresh.getByLabel("Its password").fill("the wrong password");
  await button(fresh, "Open my key").click();
  await expect(fresh.locator(".notice")).toBeVisible({ timeout: 30000 });
  await fresh.getByLabel("Its password").fill("a long password");
  await button(fresh, "Open my key").click();
  await expect(fresh.locator(".context code").first()).toHaveText(mark, {
    timeout: 30000,
  });
  console.log("an encrypted key file opened on another device");
}
await run({ cosign, moved });
