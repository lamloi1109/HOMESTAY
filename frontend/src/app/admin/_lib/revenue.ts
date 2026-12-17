/** Doanh thu theo tháng: logic thuần cho màn hình Doanh thu (không đụng tới React). */
import { CHANNEL_LABELS } from "./calendar.ts";

export interface NightlyRevenueRow {
  recorded_on: string;
  booking_code: string;
  room_code: string;
  property_name: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  nights: number;
  channel: string;
  provider: string | null;
  amount: number;
}

export interface MonthlyRevenueRow {
  unit_code: string | null;
  property_name: string;
  guest_name: string;
  start_date: string;
  end_date: string;
  days: number;
  month_days: number;
  monthly_rent: number;
  amount: number;
}

export interface MonthlyRevenue {
  org_id: string;
  month: string;
  currency: string;
  nightly: { total: number; rows: NightlyRevenueRow[] };
  monthly: { total: number; rows: MonthlyRevenueRow[] };
}

export const canReadRevenue = (org: { permissions?: string[] }) =>
  (org.permissions ?? []).some((code) => code === "revenue:read" || code === "system:admin");

/** Tháng hiện tại theo giờ Việt Nam, dạng YYYY-MM. */
export function currentMonth(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 7);
}

/** Cộng/trừ số tháng vào YYYY-MM. */
export function shiftMonth(month: string, delta: number): string {
  const [year, value] = month.split("-").map(Number);
  const index = year * 12 + (value - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export const monthLabel = (month: string) => `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;

export const isMonth = (value: string) => /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(value);

export const csvFileName = (month: string) => `doanh-thu-${month}.csv`;

export interface ChannelTotal { channel: string; label: string; amount: number; count: number }

/** Tiền đã thu theo nguồn đặt, nhiều nhất lên trước. */
export function totalsByChannel(rows: NightlyRevenueRow[]): ChannelTotal[] {
  const totals = new Map<string, ChannelTotal>();
  for (const row of rows) {
    const current = totals.get(row.channel) ?? { channel: row.channel, label: (CHANNEL_LABELS as Record<string, string>)[row.channel] ?? row.channel, amount: 0, count: 0 };
    current.amount += row.amount;
    current.count += 1;
    totals.set(row.channel, current);
  }
  return [...totals.values()].sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
}

/** Năm cho ô chọn tháng: từ năm hiện tại lùi lại `back` năm. */
export const yearOptions = (month: string, back = 5) => {
  const year = Number(month.slice(0, 4));
  return Array.from({ length: back + 1 }, (_, index) => String(year - index));
};
