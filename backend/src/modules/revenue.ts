import type { Express } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { asyncRoute, requirePermission, requireUser, validate, type AppContext } from '../core.js';
import { uuid } from './catalog.js';

const monthParam = z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, 'month phải có dạng YYYY-MM');

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS;
const daysInMonth = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
/** The k-th contract month after `start`, keeping its day of month (31 Jan + 1 month = 28/29 Feb). */
function contractMonth(start: string, k: number): number {
  const year = Number(start.slice(0, 4));
  const month0 = Number(start.slice(5, 7)) - 1 + k;
  const y = year + Math.floor(month0 / 12);
  const m = ((month0 % 12) + 12) % 12;
  return Date.UTC(y, m, Math.min(Number(start.slice(8, 10)), daysInMonth(y, m))) / DAY_MS;
}

/**
 * Rent of a lease that falls in one calendar month. Each contract month (e.g. 15 Jan – 14 Feb) costs
 * exactly the monthly rent, spread evenly over its own days, so the months of a lease always add up
 * to the contract. Dates are inclusive on both ends, as leases are stored.
 */
export function leaseRentInMonth(lease: { start_date: string; end_date: string; monthly_rent: number }, month: string) {
  const first = dayNumber(`${month}-01`);
  const after = first + daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1);
  const leaseStart = dayNumber(lease.start_date);
  const leaseAfter = dayNumber(lease.end_date) + 1;
  const from = Math.max(first, leaseStart);
  const until = Math.min(after, leaseAfter);
  if (until <= from) return { days: 0, amount: 0 };
  let amount = 0;
  // Start at the contract month that contains `from`; at most two or three periods touch one calendar month.
  let k = Math.max(0, (new Date(from * DAY_MS).getUTCFullYear() - Number(lease.start_date.slice(0, 4))) * 12
    + new Date(from * DAY_MS).getUTCMonth() - (Number(lease.start_date.slice(5, 7)) - 1) - 1);
  for (; contractMonth(lease.start_date, k) < until; k += 1) {
    const periodStart = contractMonth(lease.start_date, k);
    const periodAfter = contractMonth(lease.start_date, k + 1);
    const overlap = Math.min(periodAfter, until) - Math.max(periodStart, from);
    if (overlap > 0) amount += lease.monthly_rent * overlap / (periodAfter - periodStart);
  }
  return { days: until - from, amount: Math.round(amount) };
}

/**
 * Revenue of one month in Vietnam time. Nightly stays: room revenue recorded in the ledger that month
 * (credits minus debits, so refunds will net out once they exist). Monthly leases: rent due by contract
 * for the days of the month; lease payments are not recorded yet, so this part is an estimate.
 */
export async function monthlyRevenue(pool: Pool, orgId: string, month: string) {
  const start = `${month}-01`;
  const nightly = (await pool.query<{
    recorded_on: string; booking_code: string; room_code: string; property_name: string; guest_name: string;
    check_in: string; check_out: string; nights: number; channel: string; provider: string | null; back_filled: boolean; amount: string;
  }>(`
    SELECT ((le.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::text AS recorded_on, b.code AS booking_code, r.code AS room_code,
      p.name AS property_name, b.guest_name, b.check_in::text, b.check_out::text, (b.check_out - b.check_in) AS nights, b.channel,
      pm.provider::text AS provider, coalesce(le.memo LIKE '%(ghi bù)', false) AS back_filled, (le.credit - le.debit)::text AS amount
    FROM ledger_entries le JOIN bookings b ON b.id=le.booking_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=b.property_id
      LEFT JOIN payments pm ON pm.id=le.payment_id
    WHERE le.org_id=$1 AND le.account='room_revenue'
      AND le.created_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND le.created_at < (($2::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
    ORDER BY le.created_at, b.code`, [orgId, start])).rows;
  const leases = (await pool.query<{
    unit_code: string | null; property_name: string; guest_name: string; start_date: string; end_date: string; monthly_rent: string;
  }>(`
    SELECT p.unit_code, p.name AS property_name, l.guest_name, l.start_date::text, l.end_date::text, l.monthly_rent::text
    FROM leases l JOIN properties p ON p.id=l.property_id
    WHERE l.org_id=$1 AND l.start_date < ($2::date + interval '1 month') AND l.end_date >= $2::date
    ORDER BY p.name, l.start_date`, [orgId, start])).rows;
  const nightlyRows = nightly.map(row => ({ ...row, amount: Number(row.amount) }));
  const monthlyRows = leases.map(row => {
    const monthly_rent = Number(row.monthly_rent);
    return { ...row, monthly_rent, ...leaseRentInMonth({ ...row, monthly_rent }, month) };
  });
  return {
    org_id: orgId, month, currency: 'VND',
    nightly: { total: nightlyRows.reduce((sum, row) => sum + row.amount, 0), rows: nightlyRows },
    monthly: { total: monthlyRows.reduce((sum, row) => sum + row.amount, 0), rows: monthlyRows },
  };
}

const CHANNELS: Record<string, string> = {
  web: 'Web', phone: 'Điện thoại', zalo: 'Zalo', wechat: 'WeChat', booking: 'Booking.com', agoda: 'Agoda',
  airbnb: 'Airbnb', walk_in: 'Khách vãng lai', other: 'Khác',
};
const PROVIDERS: Record<string, string> = { manual: 'Nhân viên ghi', vnpay: 'VNPay', momo: 'MoMo' };

/** One CSV cell: quoted when needed, and never read by a spreadsheet as a formula. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[\s=+\-@＝＋－＠]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || text !== String(value) ? `"${text.replace(/"/g, '""')}"` : text;
}

const HEADER = ['Loại', 'Trạng thái', 'Mã booking', 'Căn', 'Phòng', 'Khách', 'Từ ngày', 'Đến ngày', 'Số đêm / ngày ở',
  'Nguồn đặt', 'Cách thu', 'Ngày ghi nhận', 'Giá thuê tháng', 'Số tiền (VND)'];
const totalLine = (label: string, amount: number) => [label, ...Array(HEADER.length - 2).fill(''), amount];

/**
 * One flat table (filterable and importable), then totals and a note. UTF-8 with a byte order mark,
 * CRLF lines and ISO dates (YYYY-MM-DD), which spreadsheets read as dates in any locale.
 */
export function revenueCsv(report: Awaited<ReturnType<typeof monthlyRevenue>>): Buffer {
  const lines: Array<Array<string | number | null>> = [
    HEADER,
    ...report.nightly.rows.map(row => ['Theo đêm', 'Đã thu', row.booking_code, row.property_name, row.room_code, row.guest_name, row.check_in, row.check_out,
      row.nights, CHANNELS[row.channel] ?? row.channel, row.back_filled ? 'Ghi bù' : row.provider ? PROVIDERS[row.provider] ?? row.provider : '',
      row.recorded_on, '', row.amount]),
    ...report.monthly.rows.map(row => ['Theo tháng', 'Tạm tính', '', row.unit_code ?? row.property_name, '', row.guest_name, row.start_date, row.end_date,
      row.days, '', '', '', row.monthly_rent, row.amount]),
    [],
    totalLine('Tổng thuê theo đêm (đã thu)', report.nightly.total),
    totalLine('Tổng thuê theo tháng (tạm tính theo hợp đồng)', report.monthly.total),
    [],
    [`Tháng ${report.month.slice(5)}/${report.month.slice(0, 4)}. Thuê theo đêm là tiền đã ghi nhận trong tháng (giờ Việt Nam). Thuê theo tháng tính theo hợp đồng cho số ngày ở trong tháng, chưa phải tiền đã thu. Ô bắt đầu bằng dấu ' là để bảng tính không chạy nó như công thức.`],
  ];
  const text = lines.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
}

export function registerRevenue(app: Express, ctx: AppContext): void {
  const load = async (req: Parameters<Parameters<typeof asyncRoute>[0]>[0]) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    const month = validate(monthParam, req.query.month);
    await requirePermission(ctx, user, orgId, 'revenue:read');
    return monthlyRevenue(ctx.pool, orgId, month);
  };
  app.get('/api/v1/orgs/:org_id/revenue/monthly', asyncRoute(async (req, res) => { res.json(await load(req)); }));
  app.get('/api/v1/orgs/:org_id/revenue/monthly.csv', asyncRoute(async (req, res) => {
    const report = await load(req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="doanh-thu-${report.month}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(revenueCsv(report));
  }));
}
