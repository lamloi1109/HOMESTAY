/**
 * Bảng giá theo mùa/lễ/cuối tuần (price rules) cho trang quản trị.
 * Module thuần (không import "@/..."), để test bằng node --test.
 * weekday: 0 = Thứ 2 … 6 = Chủ nhật, cùng cách mã hoá weekday_mask của backend (Monday = bit 0).
 */

export const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

export interface PriceRuleDates {
  date_start: string | null;
  date_end: string | null;
}

export interface PriceRule extends PriceRuleDates {
  id: string;
  room_type_id: string;
  name: string;
  weekday_mask: number | null;
  price: string;
  priority: number;
}

export interface PriceRulePayload extends PriceRuleDates {
  name: string;
  weekday_mask: number | null;
  price: number;
  priority: number;
}

export interface PricedRoomType {
  id: string;
  name: string;
  base_price: string;
  property: { id: string; name: string };
  price_rules: PriceRule[];
}

/** Không chọn thứ nào nghĩa là áp dụng mọi ngày (mask null). */
export function maskFromWeekdays(days: number[]): number | null {
  const mask = days.reduce((value, day) => value | (1 << day), 0);
  return mask === 0 ? null : mask;
}

export function weekdaysFromMask(mask: number | null): number[] {
  if (mask === null) return [];
  return WEEKDAY_LABELS.map((_, day) => day).filter((day) => (mask >> day) & 1);
}

const shortDate = (iso: string) => iso.split("-").reverse().join("/");

export function describeRule(rule: PriceRuleDates & { weekday_mask: number | null }): string {
  const { date_start: start, date_end: end } = rule;
  const range = start && end ? `${shortDate(start)} – ${shortDate(end)}`
    : start ? `Từ ${shortDate(start)}`
      : end ? `Đến ${shortDate(end)}`
        : "Mọi lúc";
  const days = weekdaysFromMask(rule.weekday_mask);
  const weekdays = days.length === 0 || days.length === 7 ? "mọi ngày" : days.map((day) => WEEKDAY_LABELS[day]).join(", ");
  return `${range} · ${weekdays}`;
}

/** Thứ của một ngày yyyy-mm-dd: 0 = Thứ 2 … 6 = Chủ nhật. */
function weekdayOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return (new Date(Date.UTC(year, month - 1, date)).getUTCDay() + 6) % 7;
}

/** Quy tắc áp cho đêm `day` (yyyy-mm-dd): trong khoảng ngày (hai đầu đều tính) và đúng thứ đã chọn. */
export function ruleIsActiveOn(rule: PriceRuleDates & { weekday_mask: number | null }, day: string): boolean {
  const inRange = (!rule.date_start || rule.date_start <= day) && (!rule.date_end || rule.date_end >= day);
  return inRange && (rule.weekday_mask === null || ((rule.weekday_mask >> weekdayOf(day)) & 1) === 1);
}
