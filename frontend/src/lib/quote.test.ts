import assert from "node:assert/strict";
import test from "node:test";
import { priceRuns } from "./quote.ts";

test("consecutive nights at the same price collapse into one line", () => {
  const runs = priceRuns([
    { night: "2026-12-24", price: "500000" },
    { night: "2026-12-25", price: "500000" },
    { night: "2026-12-26", price: "765432" },
    { night: "2026-12-27", price: "500000" },
  ]);
  assert.deepEqual(runs, [
    { firstNight: "2026-12-24", lastNight: "2026-12-25", nights: 2, price: "500000", subtotal: "1000000" },
    { firstNight: "2026-12-26", lastNight: "2026-12-26", nights: 1, price: "765432", subtotal: "765432" },
    { firstNight: "2026-12-27", lastNight: "2026-12-27", nights: 1, price: "500000", subtotal: "500000" },
  ]);
});

test("a stay at one price is a single line and money never loses precision", () => {
  const runs = priceRuns([
    { night: "2026-01-01", price: "9007199254740993" },
    { night: "2026-01-02", price: "9007199254740993" },
  ]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].subtotal, "18014398509481986");
});

test("no nights gives no lines", () => {
  assert.deepEqual(priceRuns([]), []);
});
