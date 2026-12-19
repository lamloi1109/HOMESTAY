import assert from "node:assert/strict";
import { test } from "node:test";
import { NOINDEX_SOURCES, PRIVATE_PATHS, noindexHeaders } from "./privatePages.ts";

test("every private path is kept out of search results", () => {
  const rules = noindexHeaders();
  assert.equal(rules.length, PRIVATE_PATHS.length);
  for (const path of PRIVATE_PATHS) {
    const base = path.replace(/\/$/, "");
    assert.ok(NOINDEX_SOURCES.some((source) => source === base || source.startsWith(`${base}/`)), path);
  }
  for (const rule of rules) {
    assert.deepEqual(rule.headers, [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]);
  }
});

test("the admin login and dashboard are both covered", () => {
  assert.ok(NOINDEX_SOURCES.includes("/admin/:path*"));
  assert.ok(PRIVATE_PATHS.includes("/admin"));
});
