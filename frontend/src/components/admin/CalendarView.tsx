"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { AdminApiError, AdminOrg, getBookingCalendar, runBookingAction } from "@/app/admin/_lib/api";
import {
  addDays,
  bookingBars,
  bookingPanel,
  CALENDAR_NIGHTS,
  calendarNights,
  formatDay,
  groupRooms,
  STATUS_LABELS,
  vietnamToday,
  type BookingAction,
  type CalendarData,
} from "@/app/admin/_lib/calendar";
import { Button, Icon } from "@/components/gaoji";
import { NoPermission } from "./NoPermission";

const BAR_STYLES: Record<string, string> = {
  pending: "bg-[var(--gold-500)] text-[var(--jade-900)]",
  confirmed: "bg-[var(--jade-700)] text-[var(--gold-050)]",
  checked_in: "bg-[var(--clay-500)] text-white",
};
const LEGEND = ["pending", "confirmed", "checked_in"] as const;
const ROOM_COLUMN = "minmax(120px, 160px)";

export function CalendarView({ org }: { org: AdminOrg }) {
  const today = vietnamToday();
  const [start, setStart] = useState(today);
  const [data, setData] = useState<CalendarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<BookingAction | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getBookingCalendar(org.org_id, start, addDays(start, CALENDAR_NIGHTS));
      setData(next);
      setError("");
      setForbidden(false);
      return next;
    } catch (cause) {
      if (cause instanceof AdminApiError && cause.status === 403) setForbidden(true);
      else setError(cause instanceof AdminApiError ? cause.message : "Không tải được lịch đặt phòng.");
      return null;
    } finally {
      setLoading(false);
    }
  }, [org.org_id, start]);

  useEffect(() => {
    // Tải lại lịch mỗi khi đổi tuần hoặc đổi org.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function act(action: BookingAction, bookingId: string, version: number) {
    setBusy(action);
    setMessage("");
    try {
      const updated = await runBookingAction(bookingId, action, version);
      setMessage(`${STATUS_LABELS[updated.status] ?? updated.status}: ${updated.code}`);
    } catch (cause) {
      const conflict = cause instanceof AdminApiError && cause.status === 409;
      setMessage(conflict
        ? `Booking vừa thay đổi hoặc không còn hợp lệ (${cause.message}). Đã tải lại dữ liệu mới nhất.`
        : cause instanceof AdminApiError ? cause.message : "Không thực hiện được thao tác.");
    } finally {
      const next = await load();
      if (next && !next.bookings.some((item) => item.id === bookingId)) setSelectedId(null);
      setBusy(null);
    }
  }

  if (forbidden) return <NoPermission />;

  const nights = calendarNights(start);
  const groups = groupRooms(data?.rooms ?? []);
  const selected = data?.bookings.find((item) => item.id === selectedId);
  const panel = selected && bookingPanel(selected, data?.rooms.find((room) => room.id === selected.room_id), today);
  const columns = `${ROOM_COLUMN} repeat(${CALENDAR_NIGHTS}, minmax(44px, 1fr))`;

  return <section className="border border-[var(--hairline-strong)] bg-[var(--surface-raised)]" aria-labelledby="calendar-title">
    <div className="p-5 border-b border-[var(--hairline)] flex flex-wrap gap-3 items-center justify-between">
      <div>
        <h2 id="calendar-title" className="font-display text-2xl font-normal">{formatDay(start)} – {formatDay(addDays(start, CALENDAR_NIGHTS - 1))}</h2>
        <ul className="flex flex-wrap gap-4 mt-2 font-sans text-xs text-[var(--text-muted)]">
          {LEGEND.map((status) => <li key={status} className="flex items-center gap-1.5"><span className={`inline-block h-3 w-5 ${BAR_STYLES[status]}`} aria-hidden />{STATUS_LABELS[status]}</li>)}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" icon="chevron-left" onClick={() => setStart(addDays(start, -7))}>Tuần trước</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setStart(today)} disabled={start === today}>Hôm nay</Button>
        <Button type="button" variant="outline" size="sm" iconAfter="chevron-right" onClick={() => setStart(addDays(start, 7))}>Tuần sau</Button>
      </div>
    </div>

    {message && !panel && <p role="status" className="px-5 pt-4 font-sans text-sm">{message}</p>}
    {error && <p role="alert" className="px-5 pt-4 font-sans text-sm text-[var(--clay-500)]">{error} <button type="button" className="underline" onClick={() => void load()}>Thử lại</button></p>}

    <div className="overflow-x-auto" aria-busy={loading}>
      <div className="min-w-[760px] grid" style={{ gridTemplateColumns: columns }}>
        <div className="sticky left-0 z-10 bg-[var(--surface-raised)] p-3 border-b border-[var(--hairline)] font-sans text-[.625rem] font-semibold uppercase tracking-[.15em] text-[var(--text-muted)]">Phòng</div>
        {nights.map((night) => <div key={night.iso} className={`p-2 border-b border-l border-[var(--hairline)] text-center font-sans text-xs ${night.iso === today ? "bg-[var(--canvas-warm)] font-semibold" : "text-[var(--text-muted)]"}`}><span className="block">{night.weekday}</span>{night.label}</div>)}

        {groups.map((group) => <Fragment key={group.property.id}>
          <div className="col-span-full px-3 py-2 bg-[var(--canvas)] border-b border-[var(--hairline)] font-sans text-xs font-semibold uppercase tracking-[.12em]">{group.property.name}</div>
          {group.rooms.map((room) => <div key={room.id} className="col-span-full grid relative border-b border-[var(--hairline)] min-h-12" style={{ gridTemplateColumns: columns }}>
            <div className="sticky left-0 z-10 bg-[var(--surface-raised)] p-3 font-sans text-sm" style={{ gridColumn: 1, gridRow: 1 }}>
              <strong className="block">{room.code}</strong>
              <span className="text-xs text-[var(--text-muted)]">{room.room_type.name}{room.status !== "active" ? " · bảo trì" : ""}</span>
            </div>
            {nights.map((night, index) => <div key={night.iso} aria-hidden className={`border-l border-[var(--hairline)] ${night.iso === today ? "bg-[var(--canvas-warm)]" : ""}`} style={{ gridColumn: index + 2, gridRow: 1 }} />)}
            {bookingBars(data?.bookings ?? [], room.id, start).map((bar) => <button
              key={bar.booking.id}
              type="button"
              onClick={() => { setSelectedId(bar.booking.id); setMessage(""); }}
              className={`self-center mx-0.5 my-2 h-8 px-2 truncate text-left font-sans text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--gold-500)] ${BAR_STYLES[bar.booking.status] ?? ""} ${bar.continuesBefore ? "rounded-l-none" : "rounded-l-md"} ${bar.continuesAfter ? "rounded-r-none" : "rounded-r-md"}`}
              style={{ gridColumn: `${bar.column + 1} / span ${bar.span}`, gridRow: 1 }}
              aria-label={`${bar.booking.guest_name}, ${STATUS_LABELS[bar.booking.status] ?? bar.booking.status}, ${formatDay(bar.booking.check_in)} đến ${formatDay(bar.booking.check_out)}`}
            >{bar.booking.guest_name}</button>)}
          </div>)}
        </Fragment>)}
      </div>
      {!loading && data && data.rooms.length === 0 && <p className="p-8 font-italic italic text-[var(--text-muted)]">Org này chưa có phòng nào.</p>}
    </div>

    {selected && panel && <>
      <button type="button" aria-label="Đóng thông tin booking" className="admin-drawer-backdrop" onClick={() => setSelectedId(null)} />
      <aside className="admin-drawer p-6 sm:p-8" aria-label="Thông tin booking">
        <button type="button" onClick={() => setSelectedId(null)} className="absolute right-5 top-5 min-h-11 min-w-11 grid place-items-center text-[var(--text-muted)]" aria-label="Đóng"><Icon name="x" size={20} /></button>
        <span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">Booking</span>
        <h2 className="font-display text-3xl font-normal mt-2 font-mono">{panel.title}</h2>
        <dl className="grid gap-3 mt-6 font-sans text-sm">
          {panel.rows.map((row) => <div key={row.label} className="flex justify-between gap-4 border-b border-[var(--hairline)] pb-2"><dt className="text-[var(--text-muted)]">{row.label}</dt><dd className="text-right font-medium break-all">{row.value}</dd></div>)}
        </dl>
        {message && <p role="status" className="mt-5 font-sans text-sm">{message}</p>}
        <div className="grid gap-3 mt-6">
          {panel.actions.map((item) => <div key={item.action}>
            <Button type="button" full variant={item.action === "cancel" ? "danger" : "jade"} disabled={Boolean(item.disabledReason) || busy !== null} onClick={() => void act(item.action, selected.id, selected.version)}>{busy === item.action ? "Đang xử lý…" : item.label}</Button>
            {item.disabledReason && <p className="mt-1 font-sans text-xs text-[var(--text-muted)]">{item.disabledReason}</p>}
          </div>)}
          {panel.actions.length === 0 && <p className="font-sans text-sm text-[var(--text-muted)]">Không còn thao tác nào cho trạng thái này.</p>}
        </div>
      </aside>
    </>}
  </section>;
}
