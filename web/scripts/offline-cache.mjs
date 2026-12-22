// Builds the service worker with the exact list of files the app needs offline.
import { createHash } from "node:crypto";
import fs from "node:fs";

// Files outside the bundle. The walkthrough video is too large to store.
const extras = [
  "prover.wasm",
  "parameters.bin",
  "manifest.webmanifest",
  "icons/192.png",
  "icons/512.png",
  "icons/maskable.png",
];
export default () => ({
  name: "offline-cache",
  apply: "build",
  generateBundle(_, bundle) {
    const digest = createHash("sha256");
    for (const name of Object.keys(bundle).sort()) digest.update(name);
    for (const name of extras) digest.update(fs.readFileSync("public/" + name));
    const files = [
      "/",
      // Every browser that can run the prover reads woff2.
      ...Object.keys(bundle)
        .filter((name) => !/\.(html|woff)$/.test(name))
        .map((name) => "/" + name),
      ...extras.map((name) => "/" + name),
    ];
    const source = fs
      .readFileSync("src/sw.js", "utf8")
      .replace("__FILES__", JSON.stringify(files, null, 2))
      .replace("__VERSION__", digest.digest("hex").slice(0, 12));
    this.emitFile({ type: "asset", fileName: "sw.js", source });
  },
});
