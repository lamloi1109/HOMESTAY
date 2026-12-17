import assert from "node:assert/strict";
import test from "node:test";
import { occupantLabel, roomsForCleaning, stayFlags, stayLine, stayPlace, todayActions, todaySummary, type TodayBookingStay, type TodayData, type TodayLeaseStay, type TodayRoom } from "./today.ts";

const booking = (patch: Partial<TodayBookingStay> = {}): TodayBookingStay => ({
  kind: "booking", id: "b1", code: "BKAAAA2222", version: 1, status: "confirmed", room_id: "r1", room_code: "T101",
  property_id: "p1", property_name: "Căn T101", unit_code: "T101", guest_name: "Chen Wei", guest_phone: "+86 138",
  num_guests: 2, check_in: "2026-12-17", check_out: "2026-12-19", total_amount: "1000000", channel: "wechat",
  payment_status: null, nationality: "Trung Quốc", foreign: true, residence_registered: false, residence_registered_at: null,
  room_housekeeping: "clean", no_show: false, overstay: false, ...patch,
});
const lease = (patch: Partial<TodayLeaseStay> = {}): TodayLeaseStay => ({
  kind: "lease", id: "l1", property_id: "p2", property_name: "Căn T102", unit_code: "T102", guest_name: "Kim",
  guest_phone: null, check_in: "2026-12-17", check_out: "2027-01-16", nationality: "Hàn Quốc", foreign: true,
  residence_registered: false, residence_status: "pending", ...patch,
});
const room = (patch: Partial<TodayRoom> = {}): TodayRoom => ({
  id: "r1", code: "T101", status: "active", property_id: "p1", property_name: "Căn T101", unit_code: "T101",
  housekeeping: "clean", housekeeping_updated_at: null, occupant: null, ...patch,
});

test("a stay reads as its room and dates", () => {
  assert.equal(stayPlace(booking()), "T101");
  assert.equal(stayPlace(lease({ unit_code: null })), "Căn T102");
  assert.equal(stayLine(booking()), "BKAAAA2222 · 17/12/2026 → 19/12/2026 · 2 khách");
  assert.equal(stayLine(lease()), "Hợp đồng tháng · 17/12/2026 → hết ngày 16/01/2027");
});

test("flags say what is still owed for a stay", () => {
  assert.deepEqual(stayFlags(booking()), ["Chưa nhận tiền", "Chưa khai báo tạm trú"]);
  assert.deepEqual(stayFlags(booking({ payment_status: "success", residence_registered: true })), []);
  assert.deepEqual(stayFlags(booking({ payment_status: "success", foreign: null, nationality: null })), ["Chưa ghi quốc tịch"]);
  assert.deepEqual(stayFlags(booking({ payment_status: "success", foreign: false, nationality: "Việt Nam" })), []);
  assert.deepEqual(stayFlags(booking({ payment_status: "success", foreign: false, no_show: true, check_in: "2026-12-16" })), ["Chưa đến từ 16/12/2026"]);
  assert.deepEqual(stayFlags(booking({ payment_status: "success", foreign: false, overstay: true, check_out: "2026-12-16" }), "departures"), ["Quá hạn trả phòng từ 16/12/2026"]);
  // A dirty room matters for a guest about to arrive, not for one leaving.
  assert.deepEqual(stayFlags(booking({ payment_status: "success", foreign: false, room_housekeeping: "dirty" })), ["Phòng chưa dọn"]);
  assert.deepEqual(stayFlags(booking({ payment_status: "success", foreign: false, room_housekeeping: "dirty" }), "departures"), []);
  assert.deepEqual(stayFlags(lease()), ["Chưa khai báo tạm trú"]);
  assert.deepEqual(stayFlags(lease({ foreign: false })), []);
});

test("buttons follow the list, the booking status, the day shown and who is looking", () => {
  const labels = (actions: ReturnType<typeof todayActions>) => actions.map((action) => action.label);
  assert.deepEqual(labels(todayActions(booking(), "arrivals", true)), ["Nhận phòng"]);
  assert.deepEqual(labels(todayActions(booking({ status: "pending" }), "arrivals", true)), []);
  assert.deepEqual(labels(todayActions(booking({ status: "checked_in" }), "departures", true)), ["Trả phòng"]);
  assert.deepEqual(labels(todayActions(booking({ status: "checked_out" }), "departures", true)), []);
  // On tomorrow's board a tap would act now, so check-in and check-out are not offered there.
  assert.deepEqual(labels(todayActions(booking({ status: "checked_in" }), "departures", true, false)), []);
  assert.deepEqual(labels(todayActions(booking(), "residence", true)), ["Đã khai báo"]);
  assert.deepEqual(labels(todayActions(booking({ foreign: null }), "residence", true)), []);
  assert.deepEqual(labels(todayActions(lease(), "residence", true, false)), ["Đã khai báo"]);
  assert.deepEqual(todayActions(booking(), "arrivals", false), []);
});

test("rooms show who is in them and dirty rooms come first", () => {
  assert.equal(occupantLabel(room()), "Trống");
  assert.equal(occupantLabel(room({ occupant: { kind: "booking", guest_name: "Lan" } })), "Đang ở: Lan");
  assert.equal(occupantLabel(room({ occupant: { kind: "lease", guest_name: "Kim" } })), "Thuê tháng: Kim");
  assert.equal(occupantLabel(room({ occupant: { kind: "block", guest_name: null } })), "Đang khoá");
  const sorted = roomsForCleaning([room({ id: "a" }), room({ id: "b", housekeeping: "dirty" }), room({ id: "c" })]);
  assert.deepEqual(sorted.map((r) => r.id), ["b", "a", "c"]);
});

test("the summary counts arrivals, departures, rooms to clean and registrations owed", () => {
  const data: TodayData = {
    org_id: "o", date: "2026-12-17", arrivals: [booking(), lease()], departures: [booking({ id: "b2" })],
    residence_pending: [booking()], leases_ending: [], rooms: [room(), room({ id: "r2", housekeeping: "dirty" })],
  };
  assert.deepEqual(todaySummary(data), { arrivals: 2, departures: 1, dirty: 1, residence: 1 });
});
