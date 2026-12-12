import assert from "node:assert/strict";
import test from "node:test";
import { describeRule, maskFromWeekdays, ruleIsActiveOn, weekdaysFromMask } from "./pricing.ts";

test("weekdays and the backend mask round-trip with Monday as bit 0", () => {
  assert.equal(maskFromWeekdays([4, 5]), 0b0110000); // Thứ 6 + Thứ 7
  assert.equal(maskFromWeekdays([0, 1, 2, 3, 4, 5, 6]), 127);
  assert.equal(maskFromWeekdays([]), null);
  assert.deepEqual(weekdaysFromMask(0b1000001), [0, 6]);
  assert.deepEqual(weekdaysFromMask(null), []);
});

test("a rule reads as one line an owner understands", () => {
  assert.equal(describeRule({ date_start: "2027-02-05", date_end: "2027-02-12", weekday_mask: null }), "05/02/2027 – 12/02/2027 · mọi ngày");
  assert.equal(describeRule({ date_start: null, date_end: null, weekday_mask: 0b0110000 }), "Mọi lúc · T6, T7");
  assert.equal(describeRule({ date_start: "2027-06-01", date_end: null, weekday_mask: 0b1000000 }), "Từ 01/06/2027 · CN");
  assert.equal(describeRule({ date_start: null, date_end: "2027-06-01", weekday_mask: 127 }), "Đến 01/06/2027 · mọi ngày");
});

test("a rule is shown as running today only inside its date range", () => {
  const rule = { date_start: "2027-02-05", date_end: "2027-02-12", weekday_mask: null };
  assert.equal(ruleIsActiveOn(rule, "2027-02-04"), false);
  assert.equal(ruleIsActiveOn(rule, "2027-02-05"), true);
  assert.equal(ruleIsActiveOn(rule, "2027-02-12"), true);
  assert.equal(ruleIsActiveOn(rule, "2027-02-13"), false);
  assert.equal(ruleIsActiveOn({ date_start: null, date_end: null, weekday_mask: null }, "2030-01-01"), true);
});

test("a weekday-only rule is active only on its own nights", () => {
  const saturdays = { date_start: "2027-01-01", date_end: "2027-12-31", weekday_mask: 0b0100000 };
  assert.equal(ruleIsActiveOn(saturdays, "2027-02-06"), true); // thứ 7
  assert.equal(ruleIsActiveOn(saturdays, "2027-02-08"), false); // thứ 2
  assert.equal(ruleIsActiveOn({ ...saturdays, weekday_mask: null }, "2027-02-08"), true);
});
