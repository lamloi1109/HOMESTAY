import assert from "node:assert/strict";
import { test } from "node:test";
import { POLICY_LANGUAGES, POLICY_SECTIONS, POLICY_TEXT, policiesComplete, type PolicySection } from "./policyText.ts";

test("every policy heading and page line exists in all four languages", () => {
  const keys = Object.keys(POLICY_TEXT.vi).sort();
  for (const lang of POLICY_LANGUAGES) {
    assert.deepEqual(Object.keys(POLICY_TEXT[lang]).sort(), keys, lang);
    for (const section of POLICY_SECTIONS) assert.ok(section.title[lang].trim(), `${section.id}.${lang}`);
  }
  assert.equal(new Set(POLICY_SECTIONS.map((s) => s.id)).size, POLICY_SECTIONS.length);
});

test("the page counts as complete only when every section is filled in every language", () => {
  const filled = (body: string[]): PolicySection[] =>
    POLICY_SECTIONS.map((s) => ({ ...s, body: { vi: body, en: body, cn: body, tw: body } }));
  assert.equal(policiesComplete(filled(["Đoạn 1"])), true);
  assert.equal(policiesComplete(filled(["  "])), false);
  assert.equal(policiesComplete(filled([])), false);
  const oneMissing = filled(["Đoạn 1"]);
  oneMissing[0] = { ...oneMissing[0], body: { ...oneMissing[0].body, tw: null } };
  assert.equal(policiesComplete(oneMissing), false);
});
