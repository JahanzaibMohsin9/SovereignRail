// What a returning visitor gets after a new build is published. Two builds are
// served in turn from one address, and the connection is then cut.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const types = {
  "": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
};
const onlyInFirst = "/assets/first-build-only.js";

export async function updates(browser) {
  const page = fs.readFileSync("dist/index.html", "utf8");
  const worker = fs.readFileSync("dist/sw.js", "utf8");
  const mark = (name) =>
    page.replace("<head>", `<head><meta name="build" content="${name}" />`);
  const version = (name) =>
    worker.replace(/"sovereignrail-\w+"/, `"sovereignrail-${name}"`);
  const first = {
    "/": mark("first"),
    "/sw.js": version("first").replace(
      "const FILES = [",
      `const FILES = ["${onlyInFirst}",`,
    ),
    [onlyInFirst]: "export {};",
  };
  let site = first;
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const file = path.join("dist", pathname);
    const body =
      site[pathname] ?? (fs.existsSync(file) && fs.readFileSync(file));
    const type = types[path.extname(pathname)];
    res.writeHead(body ? 200 : 404, {
      "content-type": type || "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(body || "");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext();
  try {
    const p = await context.newPage();
    /** Look for a new worker now, and wait until it is in charge. */
    const installed = async (name) => {
      await p.evaluate(async () => {
        const at = await navigator.serviceWorker.ready;
        await at.update();
      });
      await expect
        .poll(
          () =>
            p.evaluate(async (cache) => {
              const at = await navigator.serviceWorker.ready;
              return (
                at.active.state === "activated" &&
                !at.installing &&
                !at.waiting &&
                !!navigator.serviceWorker.controller &&
                (await caches.keys()).includes(cache)
              );
            }, "sovereignrail-" + name),
          { timeout: 30000 },
        )
        .toBe(true);
    };
    const shows = async (name, why) => {
      // A deep link has to find the same page as the front door.
      for (const link of ["/", "/?agency"]) {
        await p.goto(base + link);
        const build = p.locator('meta[name="build"]');
        await expect(build, why).toHaveAttribute("content", name);
        await expect(p.locator("h1"), why).toBeVisible();
      }
    };
    const stored = () =>
      p.evaluate(async () => {
        const [key] = (await caches.keys()).slice(-1);
        return (await (await (await caches.open(key)).match("/")).text()).match(
          /name="build" content="([\w-]+)"/,
        )[1];
      });

    await shows("first", "first visit");
    await installed("first");

    // A new build. Both caches now exist, and the older one was made first.
    site = { "/": mark("second"), "/sw.js": version("second") };
    await p.goto(base);
    await installed("second");
    assert.equal(await p.evaluate(async () => (await caches.keys()).length), 2);
    await context.setOffline(true);
    await shows("second", "offline after an update");
    // A tab opened before the update can still load its own files.
    assert(await p.evaluate(async (f) => (await fetch(f)).ok, onlyInFirst));
    await context.setOffline(false);

    // The page alone changed, and every file it names is already stored.
    site["/"] = mark("second-edited");
    await shows("second-edited", "online");
    await expect.poll(stored, { timeout: 30000 }).toBe("second-edited");
    await context.setOffline(true);
    await shows("second-edited", "offline after an edit");
    await context.setOffline(false);

    // A page whose files are not stored would open blank offline, so it waits
    // for its own worker. This one has not arrived yet.
    site["/"] = mark("third").replace("</head>", (end) => {
      return `<link rel="prefetch" href="/assets/third-build.js" />${end}`;
    });
    await shows("third", "online with a newer page");
    await context.setOffline(true);
    await shows("second-edited", "offline with an incomplete update");
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
  }
}
