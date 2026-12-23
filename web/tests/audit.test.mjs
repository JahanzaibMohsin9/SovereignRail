// A dropped connection is not evidence of anything, and a wrong answer always is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { unreachable } from "../src/audit.js";

test("only a missing answer is called unreachable", () => {
  const coded = (extra) => Object.assign(Error("x"), extra);
  for (const e of [
    new TypeError("fetch failed"),
    new TypeError("Failed to fetch"),
    coded({ isAxiosError: true }),
    coded({ status: 503 }),
    coded({ response: { status: 429 } }),
  ])
    assert.equal(unreachable(e), true, e.message + e.code);
  for (const e of [
    Error("The proof does not verify"),
    new TypeError("Cannot read properties of undefined"),
    coded({ status: 404 }),
    coded({ response: { status: 400 }, isAxiosError: true }),
    coded({ code: 404 }),
  ])
    assert.equal(unreachable(e), false, e.message);
});
