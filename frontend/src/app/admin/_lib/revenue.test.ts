import assert from "node:assert/strict";
import { test } from "node:test";
import { canReadRevenue, csvFileName, currentMonth, isMonth, monthLabel, shiftMonth, totalsByChannel, yearOptions, type NightlyRevenueRow } from "./revenue.ts";

test("current month follows Vietnam time", () => {
  assert.equal(currentMonth(new Date("2030-01-31T16:59:00Z")), "2030-01");
  assert.equal(currentMonth(new Date("2030-01-31T17:00:00Z")), "2030-02");
});

test("months shift across years and validate", () => {
  assert.equal(shiftMonth("2030-01", -1), "2029-12");
  assert.equal(shiftMonth("2029-12", 1), "2030-01");
  assert.equal(shiftMonth("2030-05", 12), "2031-05");
  assert.equal(monthLabel("2030-01"), "Tháng 1/2030");
  assert.equal(csvFileName("2030-01"), "doanh-thu-2030-01.csv");
  assert.ok(isMonth("2030-12"));
  assert.ok(!isMonth("2030-13"));
  assert.ok(!isMonth("2030-1"));
  assert.ok(!isMonth("0000-01"));
  assert.deepEqual(yearOptions("2030-04", 2), ["2030", "2029", "2028"]);
});

test("only owners and system admins see revenue", () => {
  assert.ok(canReadRevenue({ permissions: ["revenue:read"] }));
  assert.ok(canReadRevenue({ permissions: ["system:admin"] }));
  assert.ok(!canReadRevenue({ permissions: ["booking:read", "booking:write"] }));
  assert.ok(!canReadRevenue({}));
});

test("channel totals group nightly money, biggest first", () => {
  const row = (channel: string, amount: number) => ({ channel, amount }) as NightlyRevenueRow;
  assert.deepEqual(totalsByChannel([row("wechat", 600000), row("phone", 900000), row("wechat", 600000), row("mystery", 1)]), [
    { channel: "wechat", label: "WeChat", amount: 1200000, count: 2 },
    { channel: "phone", label: "Điện thoại", amount: 900000, count: 1 },
    { channel: "mystery", label: "mystery", amount: 1, count: 1 },
  ]);
});
