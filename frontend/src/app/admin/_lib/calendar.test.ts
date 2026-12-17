import assert from "node:assert/strict";
import test from "node:test";
import { addDays, blockBars, blockPanel, bookingActions, bookingBars, bookingPanel, calendarNights, emptyBookingForm, groupRooms, leaseBars, leasePanel, parseAmount, pickAdminOrg, roomBlockPayload, staffBookingPayload, vietnamToday, type CalendarBlock, type CalendarBooking, type CalendarLease, type CalendarRoom } from "./calendar.ts";

const room = (id: string, code: string, property: string): CalendarRoom => ({
  id, code, status: "active", room_type: { id: "rt", name: "Studio" }, property: { id: property, name: `Nhà ${property}` },
});
const booking = (patch: Partial<CalendarBooking>): CalendarBooking => ({
  id: "b1", code: "BKAAAA2222", org_id: "o", property_id: "p1", room_id: "r1", guest_name: "Lan", guest_email: "lan@example.com",
  guest_phone: "0901234567", check_in: "2026-12-14", check_out: "2026-12-17", num_guests: 2, status: "pending",
  expires_at: "2026-12-12T05:30:00Z", version: 3, total_amount: "6300000", currency: "VND", note: null, payment_status: null, channel: "web", ...patch,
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
  const names = (status: string, today = "2026-12-12", payment_status: "success" | null = "success") => bookingActions({ status, check_in: "2026-12-14", payment_status }, today).map((a) => [a.action, Boolean(a.disabledReason)]);
  // No separate Confirm: only "Đã nhận tiền" records money, and it confirms a held booking.
  assert.deepEqual(names("pending", "2026-12-12", null), [["mark-paid", false], ["cancel", false]]);
  // Paid stays cannot be cancelled here: the revenue would stay while the room is resold.
  assert.deepEqual(names("confirmed"), [["check-in", true]]);
  assert.deepEqual(names("confirmed", "2026-12-14"), [["check-in", false]]);
  assert.deepEqual(names("checked_in"), [["check-out", false]]);
  assert.deepEqual(names("checked_out"), []);
  assert.deepEqual(names("cancelled"), []);
});

test("a staff booking not paid yet keeps offering 'Đã nhận tiền' until money is recorded", () => {
  const names = (status: string, payment_status: "failed" | "pending" | null = null) => bookingActions({ status, check_in: "2026-12-14", payment_status }, "2026-12-14").map((a) => a.action);
  assert.deepEqual(names("confirmed"), ["check-in", "mark-paid", "cancel"]);
  assert.deepEqual(names("checked_in"), ["check-out", "mark-paid"]);
  assert.deepEqual(names("checked_out"), ["mark-paid"]);
  assert.deepEqual(names("cancelled"), []);
  // A failed online attempt still lets staff record cash; a pending gateway payment does not.
  assert.deepEqual(names("confirmed", "failed"), ["check-in", "mark-paid", "cancel"]);
  assert.deepEqual(names("confirmed", "pending"), ["check-in", "cancel"]);
});

test("monthly leases cover every room of the unit through the end date; blocks reopen on their end date", () => {
  const start = "2026-12-12";
  const lease: CalendarLease = { id: "l1", property_id: "p1", guest_name: "Wang", nationality: "CN", phone: null, start_date: "2026-12-10", end_date: "2026-12-14", monthly_rent: "15000000", residence_status: "pending" };
  const bars = leaseBars([lease, { ...lease, id: "other", property_id: "p2" }], room("r1", "A1", "p1"), start);
  assert.deepEqual(bars.map((b) => [b.lease.id, b.column, b.span, b.continuesBefore]), [["l1", 1, 3, true]]);
  const block: CalendarBlock = { id: "k1", room_id: "r1", start_date: "2026-12-15", end_date: "2026-12-17", reason: "Sửa máy lạnh" };
  assert.deepEqual(blockBars([block, { ...block, id: "k2", room_id: "r2" }], "r1", start).map((b) => [b.block.id, b.column, b.span]), [["k1", 4, 2]]);
  assert.deepEqual(Object.fromEntries(leasePanel(lease, "Gao Ji 1").rows.map((r) => [r.label, r.value])), {
    "Căn": "Gao Ji 1", "Quốc tịch": "CN", "Điện thoại": "—", "Thời hạn": "10/12/2026 → hết ngày 14/12/2026",
    "Tiền thuê/tháng": "15.000.000 đ", "Tạm trú": "Chưa đăng ký",
  });
  assert.deepEqual(blockPanel(block, room("r1", "A1", "p1")).rows.map((r) => r.value), ["A1 · Nhà p1", "15/12/2026", "17/12/2026", "Sửa máy lạnh"]);
});

test("amounts accept Vietnamese thousand separators; blank means the price list", () => {
  assert.equal(parseAmount(""), null);
  assert.equal(parseAmount(" 1.800.000 "), 1800000);
  assert.equal(parseAmount("1,800,000 đ"), 1800000);
  assert.equal(parseAmount("0"), 0);
  assert.equal(parseAmount("1tr8"), undefined);
  assert.equal(parseAmount("-5"), undefined);
});

test("the staff booking form is checked before it is sent", () => {
  const form = { ...emptyBookingForm("2026-12-12", "r1"), guest_name: "  Chen  ", guest_phone: " ", num_guests: "2", total_amount: "1.800.000", paid: true };
  assert.deepEqual(staffBookingPayload(form).payload, {
    room_id: "r1", check_in: "2026-12-12", check_out: "2026-12-13", guest_name: "Chen", guest_phone: null, guest_email: "",
    num_guests: 2, total_amount: 1800000, note: null, paid: true, channel: "phone", guest_nationality: null,
  });
  assert.equal(staffBookingPayload({ ...form, guest_nationality: " Trung Quốc " }).payload?.guest_nationality, "Trung Quốc");
  assert.equal(staffBookingPayload({ ...form, room_id: "" }).error, "Chọn phòng.");
  assert.equal(staffBookingPayload({ ...form, check_out: "2026-12-12" }).error, "Ngày trả phòng phải sau ngày nhận phòng.");
  assert.equal(staffBookingPayload({ ...form, guest_name: " " }).error, "Nhập tên khách.");
  assert.equal(staffBookingPayload({ ...form, num_guests: "0" }).error, "Số khách từ 1 đến 40.");
  assert.match(staffBookingPayload({ ...form, total_amount: "1tr8" }).error ?? "", /chữ số/);
  assert.equal(staffBookingPayload({ ...form, total_amount: "", paid: false }).payload?.total_amount, null);
  assert.equal(staffBookingPayload({ ...form, total_amount: "" }).error, "Đã nhận tiền thì nhập số tiền đã nhận.");
});

test("a block needs a room and a reopen day after its first night", () => {
  const form = { room_id: "r1", start_date: "2026-12-12", end_date: "2026-12-14", reason: " " };
  assert.deepEqual(roomBlockPayload(form).payload, { room_id: "r1", start_date: "2026-12-12", end_date: "2026-12-14", reason: null });
  assert.equal(roomBlockPayload({ ...form, end_date: "2026-12-12" }).error, "Ngày mở lại phải sau ngày bắt đầu khoá.");
  assert.equal(roomBlockPayload({ ...form, room_id: "" }).error, "Chọn phòng.");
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
    "Thanh toán": "Chưa nhận tiền",
    "Nguồn": "Web",
    "Giữ chỗ đến": "12:30 12/12/2026",
  });
  assert.deepEqual(panel.actions.map((a) => a.label), ["Đã nhận tiền", "Hủy booking"]);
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
