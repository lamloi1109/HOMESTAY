"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, AdminOrg, downloadRevenueCsv, getMonthlyRevenue, type MonthlyRevenue } from "@/app/admin/_lib/api";
import { CHANNEL_LABELS, formatDay as formatDate } from "@/app/admin/_lib/calendar";
import { csvFileName, currentMonth, monthLabel, shiftMonth, totalsByChannel, yearOptions } from "@/app/admin/_lib/revenue";
import { Button, Icon } from "@/components/gaoji";
import { NoPermission } from "./NoPermission";

const money = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);

export function RevenueView({ org }: { org: AdminOrg }) {
  const thisMonth = currentMonth();
  const [month, setMonth] = useState(thisMonth);
  const [report, setReport] = useState<MonthlyRevenue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Bấm đổi tháng nhanh: chỉ nhận kết quả của lần tải mới nhất, bỏ các kết quả về trễ.
  const latest = useRef(0);
  const load = useCallback(async (value: string) => {
    const ticket = ++latest.current;
    setLoading(true);
    try {
      const next = await getMonthlyRevenue(org.org_id, value);
      if (ticket !== latest.current) return;
      setReport(next);
      setError("");
    } catch (cause) {
      if (ticket !== latest.current) return;
      if (cause instanceof AdminApiError && cause.status === 403) setForbidden(true);
      else setError(cause instanceof AdminApiError ? cause.message : "Không tải được doanh thu.");
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [org.org_id]);

  useEffect(() => {
    // Tải doanh thu mỗi khi đổi tháng hoặc đổi org.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(month);
  }, [load, month]);

  async function download() {
    setDownloading(true);
    try {
      const blob = await downloadRevenueCsv(org.org_id, month);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = csvFileName(month);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
    } catch (cause) {
      setError(cause instanceof AdminApiError ? cause.message : "Không tải được file CSV.");
    } finally {
      setDownloading(false);
    }
  }

  if (forbidden) return <NoPermission />;
  const channels = report ? totalsByChannel(report.nightly.rows) : [];

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <Button type="button" size="sm" variant="outline" disabled={month <= `${yearOptions(thisMonth).at(-1)}-01`} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Tháng trước"><Icon name="chevron-left" size={16} /></Button>
        <label className="grid gap-1 font-sans text-xs font-semibold uppercase tracking-[.12em] text-[var(--text-muted)]">
          Tháng
          <select value={month.slice(5)} onChange={(event) => setMonth(`${month.slice(0, 4)}-${event.target.value}`)}
            className="min-h-11 border border-[var(--hairline-strong)] bg-white px-3 font-sans text-base normal-case tracking-normal text-[var(--text-body)]">
            {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map((value) =>
              <option key={value} value={value} disabled={`${month.slice(0, 4)}-${value}` > thisMonth}>Tháng {Number(value)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 font-sans text-xs font-semibold uppercase tracking-[.12em] text-[var(--text-muted)]">
          Năm
          <select value={month.slice(0, 4)} onChange={(event) => { const next = `${event.target.value}-${month.slice(5)}`; setMonth(next > thisMonth ? thisMonth : next); }}
            className="min-h-11 border border-[var(--hairline-strong)] bg-white px-3 font-sans text-base normal-case tracking-normal text-[var(--text-body)]">
            {yearOptions(thisMonth).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <Button type="button" size="sm" variant="outline" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Tháng sau"><Icon name="chevron-right" size={16} /></Button>
        <div className="flex-1" />
        <Button type="button" variant="jade" disabled={downloading || loading} onClick={download}>
          <Icon name={downloading ? "loader-circle" : "download"} size={16} className={downloading ? "animate-spin" : undefined} /> Tải CSV
        </Button>
      </div>

      {error && <p role="alert" className="border border-[var(--clay-500)] bg-[var(--canvas-warm)] p-4 font-sans text-sm text-[var(--text-body)]">{error}</p>}

      {loading && !report ? <p role="status" className="font-sans text-sm text-[var(--text-muted)]">Đang tải doanh thu…</p> : report && <>
        {loading && <p role="status" className="font-sans text-sm text-[var(--text-muted)]">Đang tải {monthLabel(month).toLowerCase()}…</p>}
        <div className={`grid gap-px bg-[var(--hairline)] sm:grid-cols-2 ${loading ? "opacity-50" : ""}`} aria-live="polite">
          <Tile label={`Thuê theo đêm, ${monthLabel(report.month).toLowerCase()}`} value={money(report.nightly.total)} note={`Tiền đã thu: ${report.nightly.rows.length} lần ghi nhận`} />
          <Tile label={`Thuê theo tháng, ${monthLabel(report.month).toLowerCase()}`} value={money(report.monthly.total)} note={`Tạm tính theo ${report.monthly.rows.length} hợp đồng, chưa phải tiền đã thu`} />
        </div>

        <section className="grid gap-3">
          <h2 className="font-display text-2xl">Thuê theo đêm</h2>
          {report.nightly.rows.length === 0 ? <p className="font-sans text-sm text-[var(--text-muted)]">Tháng này chưa ghi nhận tiền phòng theo đêm.</p> : <>
            <ul className="flex flex-wrap gap-2 font-sans text-sm">
              {channels.map((item) => <li key={item.channel} className="border border-[var(--hairline)] bg-white px-3 py-1.5">{item.label}: <strong>{money(item.amount)}</strong> ({item.count})</li>)}
            </ul>
            <div className="overflow-x-auto border border-[var(--hairline)] bg-white">
              <table className="w-full min-w-[640px] font-sans text-sm">
                <thead className="bg-[var(--canvas-warm)] text-left text-xs uppercase tracking-[.1em] text-[var(--text-muted)]">
                  <tr><th className="p-3">Ngày thu</th><th className="p-3">Booking</th><th className="p-3">Khách</th><th className="p-3">Phòng</th><th className="p-3">Nguồn</th><th className="p-3 text-right">Số tiền</th></tr>
                </thead>
                <tbody>
                  {report.nightly.rows.map((row, index) => <tr key={`${row.booking_code}-${index}`} className="border-t border-[var(--hairline)]">
                    <td className="p-3 whitespace-nowrap">{formatDate(row.recorded_on)}</td>
                    <td className="p-3 font-mono text-xs">{row.booking_code}</td>
                    <td className="p-3">{row.guest_name}<span className="block text-xs text-[var(--text-muted)]">{formatDate(row.check_in)} → {formatDate(row.check_out)} · {row.nights} đêm</span></td>
                    <td className="p-3">{row.room_code}</td>
                    <td className="p-3">{(CHANNEL_LABELS as Record<string, string>)[row.channel] ?? row.channel}</td>
                    <td className="p-3 text-right whitespace-nowrap">{money(row.amount)}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </>}
        </section>

        <section className="grid gap-3">
          <h2 className="font-display text-2xl">Thuê theo tháng</h2>
          <p className="font-sans text-sm text-[var(--text-muted)]">Tạm tính theo hợp đồng (giá thuê × số ngày ở trong tháng ÷ số ngày của tháng), chưa phải tiền đã thu.</p>
          {report.monthly.rows.length === 0 ? <p className="font-sans text-sm text-[var(--text-muted)]">Tháng này không có hợp đồng thuê tháng nào.</p> :
            <div className="overflow-x-auto border border-[var(--hairline)] bg-white">
              <table className="w-full min-w-[560px] font-sans text-sm">
                <thead className="bg-[var(--canvas-warm)] text-left text-xs uppercase tracking-[.1em] text-[var(--text-muted)]">
                  <tr><th className="p-3">Căn</th><th className="p-3">Khách</th><th className="p-3">Số ngày</th><th className="p-3 text-right">Giá thuê tháng</th><th className="p-3 text-right">Tạm tính</th></tr>
                </thead>
                <tbody>
                  {report.monthly.rows.map((row, index) => <tr key={`${row.guest_name}-${row.start_date}-${index}`} className="border-t border-[var(--hairline)]">
                    <td className="p-3">{row.unit_code ?? row.property_name}</td>
                    <td className="p-3">{row.guest_name}<span className="block text-xs text-[var(--text-muted)]">{formatDate(row.start_date)} → {formatDate(row.end_date)}</span></td>
                    <td className="p-3">{row.days}/{row.month_days}</td>
                    <td className="p-3 text-right whitespace-nowrap">{money(row.monthly_rent)}</td>
                    <td className="p-3 text-right whitespace-nowrap">{money(row.amount)}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
        </section>
      </>}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="bg-[var(--canvas-warm)] p-5">
    <p className="font-sans text-xs font-semibold uppercase tracking-[.12em] text-[var(--text-muted)]">{label}</p>
    <p className="font-display text-3xl text-[var(--jade-700)] mt-2">{value}</p>
    <p className="font-sans text-xs text-[var(--text-muted)] mt-1">{note}</p>
  </div>;
}
