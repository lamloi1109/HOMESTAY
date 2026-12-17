import { formatDay, type BookingAction, type BookingChannel, type PaymentStatus } from "./calendar.ts";

export type Housekeeping = "clean" | "dirty";

interface StayBase {
  id: string;
  property_id: string;
  property_name: string;
  unit_code: string | null;
  guest_name: string;
  guest_phone: string | null;
  check_in: string;
  check_out: string;
  nationality: string | null;
  /** true: khách nước ngoài; false: khách Việt; null: chưa ghi quốc tịch. */
  foreign: boolean | null;
  residence_registered: boolean;
}

export interface TodayBookingStay extends StayBase {
  kind: "booking";
  code: string;
  version: number;
  status: "pending" | "confirmed" | "checked_in" | "checked_out";
  room_id: string;
  room_code: string;
  num_guests: number;
  total_amount: string;
  channel: BookingChannel;
  payment_status: PaymentStatus | null;
  residence_registered_at: string | null;
  room_housekeeping: Housekeeping;
  /** Đã xác nhận mà quá ngày nhận phòng chưa thấy khách. */
  no_show: boolean;
  /** Đang ở mà đã quá ngày trả phòng. */
  overstay: boolean;
}

export interface TodayLeaseStay extends StayBase {
  kind: "lease";
  residence_status: "registered" | "pending" | "expired";
}

export type TodayStay = TodayBookingStay | TodayLeaseStay;

export interface TodayRoom {
  id: string;
  code: string;
  status: string;
  property_id: string;
  property_name: string;
  unit_code: string | null;
  housekeeping: Housekeeping;
  housekeeping_updated_at: string | null;
  occupant: { kind: "booking" | "lease"; guest_name: string } | { kind: "block"; guest_name: null } | null;
}

export interface TodayData {
  org_id: string;
  date: string;
  arrivals: TodayStay[];
  departures: TodayStay[];
  residence_pending: TodayStay[];
  /** Hợp đồng tháng hết hạn trong 30 ngày tới. */
  leases_ending: Array<TodayLeaseStay & { document_status: "complete" | "missing" }>;
  rooms: TodayRoom[];
}

export type TodayList = "arrivals" | "departures" | "residence";

/** Căn/phòng của một lượt ở, như nhân viên gọi. */
export function stayPlace(stay: TodayStay) {
  return stay.kind === "booking" ? stay.room_code : stay.unit_code ?? stay.property_name;
}

/** Một dòng mô tả lượt ở: loại, ngày, số khách. */
export function stayLine(stay: TodayStay) {
  if (stay.kind === "lease") return `Hợp đồng tháng · ${formatDay(stay.check_in)} → hết ngày ${formatDay(stay.check_out)}`;
  return `${stay.code} · ${formatDay(stay.check_in)} → ${formatDay(stay.check_out)} · ${stay.num_guests} khách`;
}

/** Cảnh báo cần làm cho một lượt ở trong một danh sách; rỗng là không có gì cần làm. */
export function stayFlags(stay: TodayStay, list: TodayList = "arrivals"): string[] {
  const flags: string[] = [];
  if (stay.kind === "booking") {
    if (stay.no_show) flags.push(`Chưa đến từ ${formatDay(stay.check_in)}`);
    if (stay.overstay) flags.push(`Quá hạn trả phòng từ ${formatDay(stay.check_out)}`);
    if (list === "arrivals" && stay.status !== "checked_in" && stay.room_housekeeping === "dirty") flags.push("Phòng chưa dọn");
    if (stay.payment_status !== "success") flags.push("Chưa nhận tiền");
    if (stay.foreign === null) flags.push("Chưa ghi quốc tịch");
  }
  if (stay.foreign === true && !stay.residence_registered) flags.push("Chưa khai báo tạm trú");
  return flags;
}

export type TodayAction =
  | { kind: "booking"; action: Extract<BookingAction, "check-in" | "check-out">; label: string }
  | { kind: "residence"; label: string };

/**
 * Nút trên bảng: nhận phòng ở mục khách đến, trả phòng ở mục khách đi, chỉ khi đang xem hôm nay
 * (bấm trên bảng ngày mai sẽ trả phòng ngay bây giờ). Đánh dấu khai báo tạm trú chỉ ở mục khai báo,
 * để mỗi việc có một nút. Người chỉ xem thì không có nút nào.
 */
export function todayActions(stay: TodayStay, list: TodayList, canWrite: boolean, isToday = true): TodayAction[] {
  if (!canWrite) return [];
  const actions: TodayAction[] = [];
  if (isToday && stay.kind === "booking" && list === "arrivals" && stay.status === "confirmed") {
    actions.push({ kind: "booking", action: "check-in", label: "Nhận phòng" });
  }
  if (isToday && stay.kind === "booking" && list === "departures" && stay.status === "checked_in") {
    actions.push({ kind: "booking", action: "check-out", label: "Trả phòng" });
  }
  if (list === "residence" && stay.foreign === true && !stay.residence_registered) actions.push({ kind: "residence", label: "Đã khai báo" });
  return actions;
}

/** Quốc tịch hay gặp, gợi ý khi gõ; vẫn gõ tự do được. */
export const COMMON_NATIONALITIES = ["Việt Nam", "Trung Quốc", "Đài Loan", "Hồng Kông", "Hàn Quốc", "Nhật Bản", "Singapore", "Malaysia", "Thái Lan", "Mỹ", "Úc", "Pháp", "Đức", "Anh", "Nga", "Ấn Độ"];

export const HOUSEKEEPING_LABELS: Record<Housekeeping, string> = { clean: "Đã dọn", dirty: "Cần dọn" };

/** Ai đang ở phòng: khách đêm, khách hợp đồng tháng, hay phòng đang khoá. */
export function occupantLabel(room: TodayRoom) {
  if (!room.occupant) return "Trống";
  if (room.occupant.kind === "block") return "Đang khoá";
  return `${room.occupant.kind === "lease" ? "Thuê tháng" : "Đang ở"}: ${room.occupant.guest_name}`;
}

/** Bốn con số đầu bảng. */
export function todaySummary(data: TodayData) {
  return {
    arrivals: data.arrivals.length,
    departures: data.departures.length,
    dirty: data.rooms.filter((room) => room.housekeeping === "dirty").length,
    residence: data.residence_pending.length,
  };
}

/** Phòng cần dọn lên đầu, rồi theo căn và mã phòng như máy chủ trả về. */
export function roomsForCleaning(rooms: TodayRoom[]) {
  return [...rooms].sort((a, b) => (a.housekeeping === b.housekeeping ? 0 : a.housekeeping === "dirty" ? -1 : 1));
}
