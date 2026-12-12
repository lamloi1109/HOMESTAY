/**
 * Logic thuần của lịch đặt phòng admin: tính cột ngày, vị trí thanh booking và
 * các thao tác hợp lệ theo trạng thái. Không import "@/..." để test bằng node --test
 * và để smoke test backend dùng chung.
 */

export type CalendarStatus = "pending" | "confirmed" | "checked_in";
export type BookingAction = "confirm" | "mark-paid" | "cancel" | "check-in" | "check-out";

export interface CalendarRoom {
  id: string;
  code: string;
  status: string;
  room_type: { id: string; name: string };
  property: { id: string; name: string };
}

export interface CalendarBooking {
  id: string;
  code: string;
  org_id: string;
  property_id: string;
  room_id: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string | null;
  check_in: string;
  check_out: string;
  num_guests: number;
  status: string;
  expires_at: string | null;
  version: number;
  total_amount: string;
  currency: string;
  /** Yêu cầu đặc biệt khách ghi khi giữ phòng. */
  note: string | null;
}

export interface CalendarData {
  org_id: string;
  from: string;
  to: string;
  rooms: CalendarRoom[];
  bookings: CalendarBooking[];
}

export const CALENDAR_NIGHTS = 14;

/**
 * Org mà bảng điều hành làm việc: org đầu tiên mà role được xem booking
 * (hoặc là system admin); không có thì lấy org đầu tiên để các mục khác vẫn hiện.
 */
export function pickAdminOrg<T extends { permissions?: string[] }>(orgs: T[]): T | null {
  const canReadBookings = (org: T) => (org.permissions ?? []).some((code) => code === "booking:read" || code === "system:admin");
  return orgs.find(canReadBookings) ?? orgs[0] ?? null;
}
const DAY = 86_400_000;

/** Ngày hôm nay (yyyy-mm-dd) theo giờ Việt Nam, bất kể máy đang ở múi giờ nào. */
export function vietnamToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

export function formatDay(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export function calendarNights(start: string, count = CALENDAR_NIGHTS) {
  return Array.from({ length: count }, (_, index) => {
    const iso = addDays(start, index);
    const [, m, d] = iso.split("-");
    return { iso, label: `${d}/${m}`, weekday: WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()] };
  });
}

/** Phòng gom theo property, giữ thứ tự backend trả về. */
export function groupRooms(rooms: CalendarRoom[]) {
  const groups: Array<{ property: CalendarRoom["property"]; rooms: CalendarRoom[] }> = [];
  for (const room of rooms) {
    const group = groups.find((item) => item.property.id === room.property.id);
    if (group) group.rooms.push(room);
    else groups.push({ property: room.property, rooms: [room] });
  }
  return groups;
}

/**
 * Thanh booking trên một hàng phòng phủ các đêm [check_in, check_out), cắt theo cửa sổ đang xem.
 * `column` tính từ 1 cho CSS grid; `continuesBefore/After` cho biết thanh bị cắt ở mép.
 */
export function bookingBars(bookings: CalendarBooking[], roomId: string, start: string, nights = CALENDAR_NIGHTS) {
  return bookings
    .filter((booking) => booking.room_id === roomId)
    .map((booking) => {
      const first = Math.max(0, daysBetween(start, booking.check_in));
      const last = Math.min(nights, daysBetween(start, booking.check_out));
      return {
        booking,
        column: first + 1,
        span: last - first,
        continuesBefore: booking.check_in < start,
        continuesAfter: booking.check_out > addDays(start, nights),
      };
    })
    .filter((bar) => bar.span > 0);
}

export const STATUS_LABELS: Record<string, string> = {
  pending: "Đang giữ chỗ",
  confirmed: "Đã xác nhận",
  checked_in: "Đang ở",
  checked_out: "Đã trả phòng",
  cancelled: "Đã hủy",
  expired: "Hết hạn giữ chỗ",
};

export const ACTION_LABELS: Record<BookingAction, string> = {
  confirm: "Xác nhận",
  "mark-paid": "Đã nhận tiền",
  cancel: "Hủy booking",
  "check-in": "Nhận phòng",
  "check-out": "Trả phòng",
};

export interface PanelAction {
  action: BookingAction;
  label: string;
  /** Lý do chưa bấm được (vd. chưa tới ngày nhận phòng); undefined là bấm được. */
  disabledReason?: string;
}

/** Thao tác hợp lệ theo trạng thái; nhận phòng chỉ từ ngày check-in (giờ Việt Nam). */
export function bookingActions(booking: Pick<CalendarBooking, "status" | "check_in">, today: string): PanelAction[] {
  const make = (action: BookingAction, disabledReason?: string): PanelAction => ({ action, label: ACTION_LABELS[action], disabledReason });
  switch (booking.status) {
    case "pending":
      return [make("confirm"), make("mark-paid"), make("cancel")];
    case "confirmed":
      return [
        make("check-in", today < booking.check_in ? `Nhận phòng từ ${formatDay(booking.check_in)}` : undefined),
        make("cancel"),
      ];
    case "checked_in":
      return [make("check-out")];
    default:
      return [];
  }
}

function money(amount: string, currency: string) {
  return `${new Intl.NumberFormat("vi-VN").format(Number(amount))} ${currency === "VND" ? "đ" : currency}`;
}

function clock(iso: string) {
  // Giờ Việt Nam, dạng HH:mm dd/mm/yyyy
  const local = new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
  return `${local.slice(11, 16)} ${formatDay(local.slice(0, 10))}`;
}

/** Nội dung bảng thao tác: các dòng thông tin và các nút hợp lệ. */
export function bookingPanel(booking: CalendarBooking, room: CalendarRoom | undefined, today: string) {
  const nights = daysBetween(booking.check_in, booking.check_out);
  const rows: Array<{ label: string; value: string }> = [
    { label: "Mã booking", value: booking.code },
    { label: "Trạng thái", value: STATUS_LABELS[booking.status] ?? booking.status },
    { label: "Khách", value: booking.guest_name },
    { label: "Email", value: booking.guest_email },
    { label: "Điện thoại", value: booking.guest_phone || "—" },
    { label: "Phòng", value: room ? `${room.code} · ${room.property.name}` : "—" },
    { label: "Ngày ở", value: `${formatDay(booking.check_in)} → ${formatDay(booking.check_out)} (${nights} đêm)` },
    { label: "Số khách", value: String(booking.num_guests) },
    { label: "Tổng tiền", value: money(booking.total_amount, booking.currency) },
  ];
  if (booking.note) rows.push({ label: "Yêu cầu của khách", value: booking.note });
  if (booking.status === "pending" && booking.expires_at) {
    rows.push({ label: "Giữ chỗ đến", value: clock(booking.expires_at) });
  }
  return { title: booking.code, rows, actions: bookingActions(booking, today) };
}
