import assert from "node:assert/strict";
import test from "node:test";
import { addDays, bookingActions, bookingBars, bookingPanel, calendarNights, groupRooms, pickAdminOrg, vietnamToday, type CalendarBooking, type CalendarRoom } from "./calendar.ts";

const room = (id: string, code: string, property: string): CalendarRoom => ({
  id, code, status: "active", room_type: { id: "rt", name: "Studio" }, property: { id: property, name: `Nhà ${property}` },
});
const booking = (patch: Partial<CalendarBooking>): CalendarBooking => ({
  id: "b1", code: "BKAAAA2222", org_id: "o", property_id: "p1", room_id: "r1", guest_name: "Lan", guest_email: "lan@example.com",
  guest_phone: "0901234567", check_in: "2026-12-14", check_out: "2026-12-17", num_guests: 2, status: "pending",
  expires_at: "2026-12-12T05:30:00Z", version: 3, total_amount: "6300000", currency: "VND", note: null, ...patch,
});

test("today is the Vietnam date and nights run 14 columns from the start", () => {
  assert.equal(vietnamToday(new Date("2026-12-12T16:59:00Z")), "2026-12-12");
  assert.equal(vietnamToday(new Date("2026-12-12T17:00:00Z")), "2026-12-13");
  const nights = calendarNights("2026-12-28");
  assert.equal(nights.length, 14);
  assert.deepEqual(nights[0], { iso: "2026-12-28", label: "28/12", weekday: "T2" });
  assert.equal(nights[13]!.iso, "2027-01-10");
  assert.equal(addDays("2026-12-12", -7), "2026-12-05");
});

test("rooms are grouped by property in API order", () => {
  const groups = groupRooms([room("r1", "A1", "p1"), room("r2", "B1", "p2"), room("r3", "A2", "p1")]);
  assert.deepEqual(groups.map((g) => [g.property.id, g.rooms.map((r) => r.code)]), [["p1", ["A1", "A2"]], ["p2", ["B1"]]]);
});

test("bars cover [check_in, check_out) and are clipped at the window edges", () => {
  const start = "2026-12-12";
  const bars = bookingBars([
    booking({ id: "inside" }),
    booking({ id: "before", check_in: "2026-12-08", check_out: "2026-12-13" }),
    booking({ id: "after", check_in: "2026-12-24", check_out: "2026-12-30" }),
    booking({ id: "gone", check_in: "2026-12-01", check_out: "2026-12-12" }),
    booking({ id: "other-room", room_id: "r2" }),
  ], "r1", start);
  assert.deepEqual(bars.map((b) => [b.booking.id, b.column, b.span, b.continuesBefore, b.continuesAfter]), [
    ["inside", 3, 3, false, false],
    ["before", 1, 1, true, false],
    ["after", 13, 2, false, true],
  ]);
});

test("each state offers only its valid actions; check-in waits for the arrival date", () => {
  const names = (status: string, today = "2026-12-12") => bookingActions({ status, check_in: "2026-12-14" }, today).map((a) => [a.action, Boolean(a.disabledReason)]);
  assert.deepEqual(names("pending"), [["confirm", false], ["mark-paid", false], ["cancel", false]]);
  assert.deepEqual(names("confirmed"), [["check-in", true], ["cancel", false]]);
  assert.deepEqual(names("confirmed", "2026-12-14"), [["check-in", false], ["cancel", false]]);
  assert.deepEqual(names("checked_in"), [["check-out", false]]);
  assert.deepEqual(names("cancelled"), []);
});

test("the panel lists the guest, stay, total and hold expiry", () => {
  const panel = bookingPanel(booking({}), room("r1", "P1.27.10", "p1"), "2026-12-12");
  assert.deepEqual(Object.fromEntries(panel.rows.map((r) => [r.label, r.value])), {
    "Mã booking": "BKAAAA2222",
    "Trạng thái": "Đang giữ chỗ",
    Khách: "Lan",
    Email: "lan@example.com",
    "Điện thoại": "0901234567",
    Phòng: "P1.27.10 · Nhà p1",
    "Ngày ở": "14/12/2026 → 17/12/2026 (3 đêm)",
    "Số khách": "2",
    "Tổng tiền": "6.300.000 đ",
    "Giữ chỗ đến": "12:30 12/12/2026",
  });
  assert.deepEqual(panel.actions.map((a) => a.label), ["Xác nhận", "Đã nhận tiền", "Hủy booking"]);
});

test("the admin works in the first org where the account can read bookings", () => {
  const guest = { org_id: "a", permissions: [] };
  const staff = { org_id: "b", permissions: ["property:read", "booking:read"] };
  const root = { org_id: "c", permissions: ["system:admin"] };
  assert.equal(pickAdminOrg([guest, staff])?.org_id, "b");
  assert.equal(pickAdminOrg([guest, root])?.org_id, "c");
  assert.equal(pickAdminOrg([guest])?.org_id, "a");
  assert.equal(pickAdminOrg([]), null);
});

test("the panel shows the guest's special request only when there is one", () => {
  const withNote = bookingPanel(booking({ note: "Đón sân bay 22h" }), room("r1", "P1.27.10", "p1"), "2026-12-12");
  assert.equal(withNote.rows.find((r) => r.label === "Yêu cầu của khách")?.value, "Đón sân bay 22h");
  const without = bookingPanel(booking({}), room("r1", "P1.27.10", "p1"), "2026-12-12");
  assert.equal(without.rows.some((r) => r.label === "Yêu cầu của khách"), false);
});
