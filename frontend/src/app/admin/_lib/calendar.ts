/**
 * Logic thuần của lịch đặt phòng admin: tính cột ngày, vị trí thanh booking và
 * các thao tác hợp lệ theo trạng thái. Không import "@/..." để test bằng node --test
 * và để smoke test backend dùng chung.
 */

export type CalendarStatus = "pending" | "confirmed" | "checked_in";
/**
 * Thao tác nhân viên bấm trên booking. Không còn "Xác nhận" riêng: chỉ "Đã nhận tiền" ghi tiền
 * vào sổ, và nó cũng chuyển booking đang giữ chỗ sang đã xác nhận.
 */
export type BookingAction = "mark-paid" | "cancel" | "check-in" | "check-out";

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
  /** Thanh toán của booking: null là chưa có; chỉ "success" là đã nhận tiền. */
  payment_status: PaymentStatus | null;
  /** Khách đặt qua đâu. */
  channel: BookingChannel;
}

export type PaymentStatus = "pending" | "success" | "failed" | "refunded";
export type BookingChannel = "web" | "phone" | "zalo" | "wechat" | "booking" | "agoda" | "airbnb" | "walk_in" | "other";

export const CHANNEL_LABELS: Record<BookingChannel, string> = {
  web: "Web",
  phone: "Điện thoại",
  zalo: "Zalo",
  wechat: "WeChat",
  booking: "Booking.com",
  agoda: "Agoda",
  airbnb: "Airbnb",
  walk_in: "Khách vãng lai",
  other: "Khác",
};
/** Nguồn nhân viên chọn khi nhập tay (web là khách tự đặt trên trang). */
export const STAFF_CHANNELS: BookingChannel[] = ["phone", "zalo", "wechat", "booking", "agoda", "airbnb", "walk_in", "other"];

const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  success: "Đã nhận tiền",
  pending: "Đang chờ cổng thanh toán",
  failed: "Chưa nhận tiền (thanh toán online lỗi)",
  refunded: "Đã hoàn tiền",
};

/** Chỉ ghi nhận tiền tay khi booking chưa có thanh toán, hoặc lần thanh toán online trước đã lỗi. */
export const canRecordPayment = (status: PaymentStatus | null) => status === null || status === "failed";

/** Hợp đồng thuê tháng: khoá mọi phòng của căn từ start_date tới hết ngày end_date. */
export interface CalendarLease {
  id: string;
  property_id: string;
  guest_name: string;
  nationality: string;
  phone: string | null;
  start_date: string;
  end_date: string;
  monthly_rent: string;
  residence_status: string;
}

/** Ngày khoá phòng: khoá các đêm [start_date, end_date), mở lại từ end_date. */
export interface CalendarBlock {
  id: string;
  room_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
}

export interface CalendarData {
  org_id: string;
  from: string;
  to: string;
  rooms: CalendarRoom[];
  bookings: CalendarBooking[];
  leases: CalendarLease[];
  blocks: CalendarBlock[];
}

export const CALENDAR_NIGHTS = 14;

/** Tài khoản được nhập/sửa booking trong org (nhân viên, chủ nhà, quản trị hệ thống). */
export const canWriteBookings = (org: { permissions?: string[] }) =>
  (org.permissions ?? []).some((code) => code === "booking:write" || code === "system:admin");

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
function span(from: string, toExclusive: string, start: string, nights: number) {
  const first = Math.max(0, daysBetween(start, from));
  const last = Math.min(nights, daysBetween(start, toExclusive));
  return {
    column: first + 1,
    span: last - first,
    continuesBefore: from < start,
    continuesAfter: toExclusive > addDays(start, nights),
  };
}

export function bookingBars(bookings: CalendarBooking[], roomId: string, start: string, nights = CALENDAR_NIGHTS) {
  return bookings
    .filter((booking) => booking.room_id === roomId)
    .map((booking) => ({ booking, ...span(booking.check_in, booking.check_out, start, nights) }))
    .filter((bar) => bar.span > 0);
}

/** Hợp đồng tháng phủ mọi phòng của căn, gồm cả đêm của ngày end_date. */
export function leaseBars(leases: CalendarLease[], room: CalendarRoom, start: string, nights = CALENDAR_NIGHTS) {
  return leases
    .filter((lease) => lease.property_id === room.property.id)
    .map((lease) => ({ lease, ...span(lease.start_date, addDays(lease.end_date, 1), start, nights) }))
    .filter((bar) => bar.span > 0);
}

export function blockBars(blocks: CalendarBlock[], roomId: string, start: string, nights = CALENDAR_NIGHTS) {
  return blocks
    .filter((block) => block.room_id === roomId)
    .map((block) => ({ block, ...span(block.start_date, block.end_date, start, nights) }))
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

/**
 * Thao tác hợp lệ theo trạng thái; nhận phòng chỉ từ ngày check-in (giờ Việt Nam).
 * "Đã nhận tiền" hiện cho tới khi booking có thanh toán, kể cả khi khách đã ở hoặc đã trả phòng.
 */
export function bookingActions(booking: Pick<CalendarBooking, "status" | "check_in" | "payment_status">, today: string): PanelAction[] {
  const make = (action: BookingAction, disabledReason?: string): PanelAction => ({ action, label: ACTION_LABELS[action], disabledReason });
  const paid = canRecordPayment(booking.payment_status) ? [make("mark-paid")] : [];
  // Tiền đã ghi thì không hủy ở đây (chưa có hoàn tiền), nên nút hủy chỉ hiện khi chưa nhận tiền.
  const cancel = booking.payment_status === "success" ? [] : [make("cancel")];
  switch (booking.status) {
    case "pending":
      return [...paid, ...cancel];
    case "confirmed":
      return [
        make("check-in", today < booking.check_in ? `Nhận phòng từ ${formatDay(booking.check_in)}` : undefined),
        ...paid,
        ...cancel,
      ];
    case "checked_in":
      return [make("check-out"), ...paid];
    case "checked_out":
      return paid;
    default:
      return [];
  }
}

export function formatMoney(amount: string, currency = "VND") {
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
    { label: "Tổng tiền", value: formatMoney(booking.total_amount, booking.currency) },
    { label: "Thanh toán", value: booking.payment_status ? PAYMENT_LABELS[booking.payment_status] : "Chưa nhận tiền" },
    { label: "Nguồn", value: CHANNEL_LABELS[booking.channel] ?? booking.channel },
  ];
  if (booking.note) rows.push({ label: "Yêu cầu của khách", value: booking.note });
  if (booking.status === "pending" && booking.expires_at) {
    rows.push({ label: "Giữ chỗ đến", value: clock(booking.expires_at) });
  }
  return { title: booking.code, rows, actions: bookingActions(booking, today) };
}

const RESIDENCE_LABELS: Record<string, string> = {
  registered: "Đã đăng ký",
  pending: "Chưa đăng ký",
  expired: "Hết hạn",
};

/** Bảng thông tin hợp đồng tháng trên lịch (chỉ xem; sửa ở mục Hợp đồng & Khách). */
export function leasePanel(lease: CalendarLease, propertyName: string | undefined) {
  return {
    title: lease.guest_name,
    rows: [
      { label: "Căn", value: propertyName ?? "—" },
      { label: "Quốc tịch", value: lease.nationality },
      { label: "Điện thoại", value: lease.phone || "—" },
      { label: "Thời hạn", value: `${formatDay(lease.start_date)} → hết ngày ${formatDay(lease.end_date)}` },
      { label: "Tiền thuê/tháng", value: formatMoney(lease.monthly_rent) },
      { label: "Tạm trú", value: RESIDENCE_LABELS[lease.residence_status] ?? lease.residence_status },
    ],
  };
}

export function blockPanel(block: CalendarBlock, room: CalendarRoom | undefined) {
  return {
    title: room ? `Khoá ${room.code}` : "Ngày khoá",
    rows: [
      { label: "Phòng", value: room ? `${room.code} · ${room.property.name}` : "—" },
      { label: "Khoá từ đêm", value: formatDay(block.start_date) },
      { label: "Mở lại từ", value: formatDay(block.end_date) },
      { label: "Lý do", value: block.reason || "—" },
    ],
  };
}

export interface StaffBookingForm {
  room_id: string;
  check_in: string;
  check_out: string;
  guest_name: string;
  guest_phone: string;
  guest_email: string;
  num_guests: string;
  total_amount: string;
  note: string;
  paid: boolean;
  channel: BookingChannel;
  guest_nationality: string;
}

export interface StaffBookingPayload {
  room_id: string;
  check_in: string;
  check_out: string;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string;
  num_guests: number;
  total_amount: number | null;
  note: string | null;
  paid: boolean;
  channel: BookingChannel;
  /** Để trống là chưa biết; khách nước ngoài cần khai báo tạm trú. */
  guest_nationality: string | null;
}

export interface RoomBlockForm {
  room_id: string;
  start_date: string;
  end_date: string;
  reason: string;
}

export interface RoomBlockPayload {
  room_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
}

type Checked<T> = { payload: T; error?: undefined } | { payload?: undefined; error: string };

/** "1.800.000", "1,800,000 đ" hay "1800000" đều thành 1800000; để trống là theo bảng giá (null). */
export function parseAmount(text: string): number | null | undefined {
  const cleaned = text.trim().replace(/\s*(đ|vnd|vnđ)$/i, "").replace(/[\s.,]/g, "");
  if (!cleaned) return null;
  return /^\d{1,12}$/.test(cleaned) ? Number(cleaned) : undefined;
}

export function emptyBookingForm(today: string, roomId = ""): StaffBookingForm {
  return { room_id: roomId, check_in: today, check_out: addDays(today, 1), guest_name: "", guest_phone: "", guest_email: "", num_guests: "1", total_amount: "", note: "", paid: false, channel: "phone", guest_nationality: "" };
}

export function emptyBlockForm(today: string, roomId = ""): RoomBlockForm {
  return { room_id: roomId, start_date: today, end_date: addDays(today, 1), reason: "" };
}

/** Kiểm tra form nhập booking trước khi gửi; lỗi trả về bằng câu nhân viên đọc được. */
export function staffBookingPayload(form: StaffBookingForm): Checked<StaffBookingPayload> {
  if (!form.room_id) return { error: "Chọn phòng." };
  if (!form.check_in || !form.check_out) return { error: "Chọn ngày nhận và trả phòng." };
  if (form.check_out <= form.check_in) return { error: "Ngày trả phòng phải sau ngày nhận phòng." };
  const guestName = form.guest_name.trim();
  if (!guestName) return { error: "Nhập tên khách." };
  const guests = Number(form.num_guests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 40) return { error: "Số khách từ 1 đến 40." };
  const total = parseAmount(form.total_amount);
  if (total === undefined) return { error: "Tổng tiền chỉ gồm chữ số, ví dụ 1.800.000." };
  // Ghi tiền vào doanh thu thì nhân viên phải thấy đúng số tiền mình đã nhận.
  if (form.paid && total === null) return { error: "Đã nhận tiền thì nhập số tiền đã nhận." };
  return {
    payload: {
      room_id: form.room_id,
      check_in: form.check_in,
      check_out: form.check_out,
      guest_name: guestName,
      guest_phone: form.guest_phone.trim() || null,
      guest_email: form.guest_email.trim(),
      num_guests: guests,
      total_amount: total,
      note: form.note.trim() || null,
      paid: form.paid,
      channel: form.channel,
      guest_nationality: form.guest_nationality.trim() || null,
    },
  };
}

export function roomBlockPayload(form: RoomBlockForm): Checked<RoomBlockPayload> {
  if (!form.room_id) return { error: "Chọn phòng." };
  if (!form.start_date || !form.end_date) return { error: "Chọn ngày bắt đầu khoá và ngày mở lại." };
  if (form.end_date <= form.start_date) return { error: "Ngày mở lại phải sau ngày bắt đầu khoá." };
  return { payload: { room_id: form.room_id, start_date: form.start_date, end_date: form.end_date, reason: form.reason.trim() || null } };
}
