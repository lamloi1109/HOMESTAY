import assert from "node:assert/strict";
import { test } from "node:test";
import { BOOKING_TEXT, GUEST_COUNT_VALUES, INQUIRY_TEXT, inquiryProblem, RENTAL_TERM_VALUES, replyChannel, replyRoute } from "./guestText.ts";

test("every language has every line, and option lists match the values sent", () => {
  for (const texts of [INQUIRY_TEXT, BOOKING_TEXT]) {
    const keys = Object.keys(texts.vi).sort();
    for (const [lang, text] of Object.entries(texts)) assert.deepEqual(Object.keys(text).sort(), keys, lang);
  }
  for (const text of Object.values(INQUIRY_TEXT)) {
    assert.equal(text.terms.length, RENTAL_TERM_VALUES.length);
    assert.equal(text.guestOptions.length, GUEST_COUNT_VALUES.length);
  }
  for (const text of Object.values(BOOKING_TEXT)) assert.deepEqual(Object.keys(text.status).sort(), Object.keys(BOOKING_TEXT.vi.status).sort());
});

test("an inquiry needs a name and a phone or a WeChat ID", () => {
  assert.equal(inquiryProblem(" ", { phone: "0901234567", wechat: "" }), "needName");
  assert.equal(inquiryProblem("Chen", { phone: " ", wechat: " " }), "needContact");
  assert.equal(inquiryProblem("Chen", { phone: "", wechat: "chenwei" }), null);
  assert.equal(inquiryProblem("Chen", { phone: "123", wechat: "chenwei" }), "shortPhone");
  assert.equal(inquiryProblem("Lan", { phone: "0901234567", wechat: "" }), null);
});

test("an inquiry phone needs 8 digits, whatever the punctuation", () => {
  assert.equal(inquiryProblem("Chen", { phone: "1-2-3-4-5", wechat: "" }), "shortPhone");
  assert.equal(inquiryProblem("Chen", { phone: "+86 138 0000 0000", wechat: "" }), null);
});

test("the guest's thank-you note and the admin reply button pick the same channel", () => {
  assert.equal(replyRoute({ phone: "", wechat: "chenwei" }), "wechat");
  assert.equal(replyRoute({ phone: "0901234567", wechat: "chenwei", language: "tw" }), "wechat");
  assert.equal(replyRoute({ phone: "0901234567", wechat: "chenwei", language: "en" }), "zalo");
  assert.equal(replyRoute({ phone: "+84 90 123 4567" }), "zalo");
  assert.equal(replyRoute({ phone: "+86 138 0000 0000", language: "en" }), "phone");
  assert.equal(replyRoute({ phone: null, wechat: null }), null);

  assert.equal(replyChannel({ phone: "", wechat: "chenwei" }, "en"), "WeChat (chenwei)");
  assert.equal(replyChannel({ phone: "0901234567", wechat: "chenwei" }, "cn"), "微信（chenwei）");
  assert.equal(replyChannel({ phone: "0901234567", wechat: "" }, "vi"), "Zalo (0901234567)");
  assert.equal(replyChannel({ phone: "+86 138 0000 0000", wechat: "" }, "en"), "phone (+86 138 0000 0000)");
});

test("Chinese text uses Chinese punctuation, so sentences don't end in a stray ASCII stop", () => {
  for (const lang of ["cn", "tw"] as const) {
    for (const text of [INQUIRY_TEXT[lang], BOOKING_TEXT[lang]]) {
      for (const [key, value] of Object.entries(text)) {
        if (typeof value !== "string") continue;
        assert.doesNotMatch(value, /[\u4e00-\u9fff][.,)](\s|$)/, `${lang}.${key}`);
        assert.doesNotMatch(value, /^[.)]/, `${lang}.${key}`);
      }
    }
  }
});
