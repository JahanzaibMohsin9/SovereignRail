// The optional Varial wallet, against Stellar Testnet. A stand-in extension
// answers Varial's own messages, which still carry the wallet's old name,
// Freighter, and signs with a real key, so everything after
// the approval window is real. It never shows a window, so that part is not tested.
//   npm run test:wallet            both parts, or name one of: gift, shop
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { nothingCovered } from "./health.mjs";
import { button, desktop, kit, notice, phone } from "./kit.mjs";

const { open, sizes, copy, agency, run } = await kit("wallet");
const programOf = async (p) =>
  (await p.locator(".dash .note").first().textContent()).match(/#(\d+)/)[1];

/** Put a wallet in this browser. `mood` is what its owner does with a request. */
async function install(p, mood = {}) {
  const key = Keypair.random();
  const asked = [];
  const answers = {
    REQUEST_CONNECTION_STATUS: () => ({ isConnected: true }),
    REQUEST_ACCESS: () =>
      mood.refuses
        ? { publicKey: "", apiError: { code: -4, message: "User declined" } }
        : { publicKey: key.publicKey() },
    REQUEST_NETWORK: () => answers.REQUEST_NETWORK_DETAILS(),
    REQUEST_NETWORK_DETAILS: () => {
      const networkPassphrase = mood.mainnet
        ? Networks.PUBLIC
        : Networks.TESTNET;
      const network = mood.mainnet ? "PUBLIC" : "TESTNET";
      return {
        network,
        networkPassphrase,
        networkDetails: { network, networkPassphrase, networkUrl: "" },
      };
    },
    SUBMIT_TRANSACTION: ({ transactionXdr, networkPassphrase }) => {
      const tx = TransactionBuilder.fromXDR(transactionXdr, networkPassphrase);
      asked.push(tx);
      if (mood.refuses)
        return { apiError: { code: -4, message: "User declined" } };
      if (mood.swaps) {
        const other = TransactionBuilder.cloneFrom(tx, { fee: "777" });
        const swapped = other.build();
        swapped.sign(key);
        return {
          signedTransaction: swapped.toXDR(),
          signerAddress: key.publicKey(),
        };
      }
      tx.sign(key);
      return { signedTransaction: tx.toXDR(), signerAddress: key.publicKey() };
    },
  };
  await p.exposeFunction("walletAnswers", (m) => answers[m.type]?.(m) || {});
  await p.evaluate(() =>
    window.addEventListener("message", async ({ data }) => {
      if (data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      window.postMessage({
        ...(await window.walletAnswers(data)),
        source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
        messagedId: data.messageId,
      });
    }),
  );
  return { address: key.publicKey(), asked, mood };
}
const connect = (p) => button(p, "Connect Varial").click();

await run({
  async gift() {
    const a = await agency("agency", { list: "Name\nAda\nBen" });
    const program = await programOf(a);
    const p = await open("donor", desktop, "/?report=" + program);
    const fund = p.locator(".cofund");
    // Nothing is installed: the page says so and the test account stays chosen.
    await connect(p);
    await expect(fund.locator(".account")).toContainText(
      "Varial is not installed",
      { timeout: 10000 },
    );
    await expect(
      p.getByRole("button", { name: "Test account" }),
    ).toHaveAttribute("aria-pressed", "true");
    await sizes(p, "no-wallet");
    await nothingCovered(p, "co-funding without a wallet");

    const wallet = await install(p, { mainnet: true });
    await connect(p);
    await expect(fund.locator(".account")).toContainText("another network");
    wallet.mood.mainnet = false;
    wallet.mood.refuses = true;
    await connect(p);
    await expect(fund.locator(".account")).toContainText("did not share");
    wallet.mood.refuses = false;
    await connect(p);
    await expect(fund.locator(".account code")).toHaveAttribute(
      "title",
      wallet.address,
    );
    await sizes(p, "connected");

    // A refusal, or a different transaction coming back, sends nothing.
    await button(p, "1 voucher").click();
    wallet.mood.refuses = true;
    await button(p, "Give 50 XLM").click();
    await notice(p, "Varial did not sign. No funds moved.");
    wallet.mood.refuses = false;
    wallet.mood.swaps = true;
    await button(p, "Give 50 XLM").click();
    await notice(p, "signed something else");
    const table = p.getByRole("table", { name: "Who funded this pool" });
    await expect(table.locator("tbody tr")).toHaveCount(1);

    wallet.mood.swaps = false;
    await button(p, "Give 50 XLM").click();
    await notice(p, "Funding confirmed");
    await expect(p.locator(".yours")).toContainText("You gave 50 XLM");
    await expect(table.locator("tbody tr")).toHaveCount(2, { timeout: 30000 });
    // The vault credits the wallet's own address, and its key never came here.
    await expect(table.locator(`a[href$="${wallet.address}"]`)).toBeVisible();
    assert(wallet.asked.every((tx) => tx.source === wallet.address));
    const stored = await p.evaluate(async () => {
      const db = await new Promise((done) => {
        const ask = indexedDB.open("keyval-store");
        ask.onsuccess = () => done(ask.result);
      });
      const all = await new Promise((done) => {
        const ask = db.transaction("keyval").objectStore("keyval").getAll();
        ask.onsuccess = () => done(ask.result);
      });
      return all.filter((s) => s?.wallet).map((s) => Object.keys(s));
    });
    assert.equal(stored.length, 1);
    assert(!stored[0].includes("sponsor"));
    await sizes(p, "gave");
    console.log("a wallet funded program", program, "as", wallet.address);
  },

  async shop() {
    const p = await agency("agency two", { list: "Name\nFay\nGus" });
    const program = await programOf(p);
    // A shop that keeps its own key asks the agency to add it.
    const till = await open("shop", phone, "/?merchant=" + program);
    const own = await install(till);
    await button(till, "My shop is not listed").click({ timeout: 60000 });
    await till.getByLabel("Shop name").fill("Hill Pharmacy");
    await connect(till);
    await sizes(till, "shop-wallet");
    await button(till, "Use this wallet").click();
    const details = await copy(till, "Copy shop details");
    assert(details.startsWith("srs1."));

    // The agency can also point a new shop at a wallet in its own browser.
    const wallet = await install(p);
    await button(p, "Register a local shop").click();
    await p.getByLabel("Shop name").fill("Corner Bakery");
    await connect(p);
    await expect(p.locator("dialog .account code")).toBeVisible();
    await sizes(p, "register-wallet");
    const add = async () => {
      await button(p, "Continue to signatures").click();
      const box = p.locator("dialog");
      await button(box, "Sign as Relief agency").click({ timeout: 60000 });
      await button(box, "Sign as Donor representative").click({
        timeout: 40000,
      });
      await button(box, "Approve shop").click({ timeout: 40000 });
      await expect(box.locator(".donemark")).toBeVisible({ timeout: 100000 });
      await button(box, "Done").click();
    };
    await add();
    await button(p, "Register a local shop").click();
    await button(p, "It sent its details").click();
    await p.getByLabel("Shop details").fill(details);
    await add();

    const report = await open("report", desktop, "/?report=" + program);
    const table = report.getByRole("table", { name: "Approved shops" });
    for (const [name, { address }] of [
      ["Corner Bakery", wallet],
      ["Hill Pharmacy", own],
    ])
      await expect(
        table.locator("tr", { hasText: name }).locator("a"),
      ).toHaveAttribute("href", new RegExp(address + "$"), { timeout: 60000 });
    console.log("two shops were approved with wallet addresses", program);
  },
});
