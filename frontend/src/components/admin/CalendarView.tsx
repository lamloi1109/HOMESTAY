"use client";

import { Fragment, useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AdminApiError, AdminOrg, createRoomBlock, createStaffBooking, deleteRoomBlock, getBookingCalendar, runBookingAction } from "@/app/admin/_lib/api";
import {
  addDays,
  blockBars,
  blockPanel,
  bookingBars,
  bookingPanel,
  CALENDAR_NIGHTS,
  calendarNights,
  canWriteBookings,
  CHANNEL_LABELS,
  emptyBlockForm,
  emptyBookingForm,
  formatDay,
  formatMoney,
  groupRooms,
  leaseBars,
  leasePanel,
  roomBlockPayload,
  STAFF_CHANNELS,
  staffBookingPayload,
  STATUS_LABELS,
  vietnamToday,
  type BookingAction,
  type BookingChannel,
  type CalendarData,
  type RoomBlockForm,
  type StaffBookingForm,
} from "@/app/admin/_lib/calendar";
import { Button, Icon } from "@/components/gaoji";
import { NoPermission } from "./NoPermission";

const BAR_STYLES: Record<string, string> = {
  pending: "bg-[var(--gold-500)] text-[var(--jade-900)]",
  confirmed: "bg-[var(--jade-700)] text-[var(--gold-050)]",
  checked_in: "bg-[var(--clay-500)] text-white",
  // Đã trả phòng mà chưa ghi tiền: vẫn hiện để không quên thu.
  checked_out: "bg-[var(--hairline-strong)] text-[var(--ink-900)]",
};
const LEGEND = ["pending", "confirmed", "checked_in"] as const;
const LEASE_BAR = "bg-[var(--gold-050)] border border-[var(--jade-700)] text-[var(--jade-900)]";
const BLOCK_BAR = "bg-[var(--canvas)] border border-dashed border-[var(--clay-500)] text-[var(--clay-500)]";

/** Ngăn kéo bên phải: xem booking, hợp đồng, ngày khoá, hoặc form nhập mới. */
export type CalendarDrawer =
  | { kind: "booking" | "lease" | "block"; id: string }
  | { kind: "new-booking" }
  | { kind: "new-block" }
  | null;
const ROOM_COLUMN = "minmax(120px, 160px)";

export function CalendarView({ org, initialDrawer = null }: { org: AdminOrg; initialDrawer?: CalendarDrawer }) {
  const today = vietnamToday();
  const [start, setStart] = useState(today);
  const [data, setData] = useState<CalendarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [drawer, setDrawer] = useState<CalendarDrawer>(initialDrawer);
  const [busy, setBusy] = useState<BookingAction | "unblock" | null>(null);
  const [message, setMessage] = useState("");
  const [bookingForm, setBookingForm] = useState<StaffBookingForm>(() => emptyBookingForm(today));
  const [blockForm, setBlockForm] = useState<RoomBlockForm>(() => emptyBlockForm(today));
  const [saving, setSaving] = useState(false);
  const [formMessage, setFormMessage] = useState("");
  // "Đã nhận tiền" ghi doanh thu và không có nút hoàn tác, nên bấm hai lần: lần đầu hiện số tiền.
  const [confirmingPaid, setConfirmingPaid] = useState(false);
  const canWrite = canWriteBookings(org);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getBookingCalendar(org.org_id, start, addDays(start, CALENDAR_NIGHTS));
      setData(next);
      // Form mở trước khi lịch tải xong thì chọn sẵn phòng đầu tiên.
      const firstRoom = next.rooms[0]?.id ?? "";
      setBookingForm((form) => form.room_id ? form : { ...form, room_id: firstRoom });
      setBlockForm((form) => form.room_id ? form : { ...form, room_id: firstRoom });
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
    if (action === "mark-paid" && !confirmingPaid) { setConfirmingPaid(true); return; }
    setConfirmingPaid(false);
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
      if (next && !next.bookings.some((item) => item.id === bookingId)) setDrawer(null);
      setBusy(null);
    }
  }

  async function unblock(blockId: string) {
    setBusy("unblock");
    setMessage("");
    try {
      await deleteRoomBlock(blockId);
      setDrawer(null);
      setMessage("Đã mở khoá phòng.");
    } catch (cause) {
      setMessage(cause instanceof AdminApiError ? cause.message : "Không mở khoá được.");
    } finally {
      await load();
      setBusy(null);
    }
  }

  function openForm(kind: "new-booking" | "new-block") {
    const roomId = data?.rooms[0]?.id ?? "";
    if (kind === "new-booking") setBookingForm(emptyBookingForm(today, roomId));
    else setBlockForm(emptyBlockForm(today, roomId));
    setFormMessage("");
    setMessage("");
    setDrawer({ kind });
  }

  async function submitBooking(event: FormEvent) {
    event.preventDefault();
    const checked = staffBookingPayload(bookingForm);
    if (!checked.payload) { setFormMessage(checked.error); return; }
    setSaving(true);
    setFormMessage("");
    try {
      const created = await createStaffBooking(org.org_id, checked.payload);
      setMessage(`Đã thêm booking ${created.code}.`);
      if (created.check_in < start || created.check_in >= addDays(start, CALENDAR_NIGHTS)) setStart(created.check_in);
      else await load();
      setDrawer({ kind: "booking", id: created.id });
    } catch (cause) {
      setFormMessage(cause instanceof AdminApiError ? cause.message : "Không lưu được booking.");
    } finally {
      setSaving(false);
    }
  }

  async function submitBlock(event: FormEvent) {
    event.preventDefault();
    const checked = roomBlockPayload(blockForm);
    if (!checked.payload) { setFormMessage(checked.error); return; }
    setSaving(true);
    setFormMessage("");
    try {
      const created = await createRoomBlock(org.org_id, checked.payload);
      setMessage("Đã khoá phòng.");
      if (created.start_date < start || created.start_date >= addDays(start, CALENDAR_NIGHTS)) setStart(created.start_date);
      else await load();
      setDrawer(null);
    } catch (cause) {
      setFormMessage(cause instanceof AdminApiError ? cause.message : "Không khoá được phòng.");
    } finally {
      setSaving(false);
    }
  }

  if (forbidden) return <NoPermission />;

  const nights = calendarNights(start);
  const rooms = data?.rooms ?? [];
  const groups = groupRooms(rooms);
  const roomById = (id: string) => rooms.find((room) => room.id === id);
  const selectedBooking = drawer?.kind === "booking" ? data?.bookings.find((item) => item.id === drawer.id) : undefined;
  const selectedLease = drawer?.kind === "lease" ? data?.leases.find((item) => item.id === drawer.id) : undefined;
  const selectedBlock = drawer?.kind === "block" ? data?.blocks.find((item) => item.id === drawer.id) : undefined;
  const panel = selectedBooking && bookingPanel(selectedBooking, roomById(selectedBooking.room_id), today);
  const infoPanel = selectedLease
    ? { eyebrow: "Hợp đồng tháng", ...leasePanel(selectedLease, rooms.find((room) => room.property.id === selectedLease.property_id)?.property.name) }
    : selectedBlock ? { eyebrow: "Ngày khoá", ...blockPanel(selectedBlock, roomById(selectedBlock.room_id)) } : undefined;
  const drawerOpen = Boolean(panel || infoPanel || drawer?.kind === "new-booking" || drawer?.kind === "new-block");
  const columns = `${ROOM_COLUMN} repeat(${CALENDAR_NIGHTS}, minmax(44px, 1fr))`;
  const select = (next: CalendarDrawer) => { setDrawer(next); setMessage(""); setConfirmingPaid(false); };
  const changeBooking = <K extends keyof StaffBookingForm>(key: K, value: StaffBookingForm[K]) => setBookingForm((form) => ({ ...form, [key]: value }));
  const changeBlock = <K extends keyof RoomBlockForm>(key: K, value: RoomBlockForm[K]) => setBlockForm((form) => ({ ...form, [key]: value }));
  const roomOptions = groups.map((group) => <optgroup key={group.property.id} label={group.property.name}>{group.rooms.map((room) => <option key={room.id} value={room.id}>{room.code} · {room.room_type.name}{room.status !== "active" ? " (bảo trì)" : ""}</option>)}</optgroup>);

  return <section className="border border-[var(--hairline-strong)] bg-[var(--surface-raised)]" aria-labelledby="calendar-title">
    <div className="p-5 border-b border-[var(--hairline)] flex flex-wrap gap-3 items-center justify-between">
      <div>
        <h2 id="calendar-title" className="font-display text-2xl font-normal">{formatDay(start)} – {formatDay(addDays(start, CALENDAR_NIGHTS - 1))}</h2>
        <ul className="flex flex-wrap gap-4 mt-2 font-sans text-xs text-[var(--text-muted)]">
          {LEGEND.map((status) => <li key={status} className="flex items-center gap-1.5"><span className={`inline-block h-3 w-5 ${BAR_STYLES[status]}`} aria-hidden />{STATUS_LABELS[status]}</li>)}
          <li className="flex items-center gap-1.5"><span className={`inline-block h-3 w-5 ${LEASE_BAR}`} aria-hidden />Hợp đồng tháng</li>
          <li className="flex items-center gap-1.5"><span className={`inline-block h-3 w-5 ${BLOCK_BAR}`} aria-hidden />Đang khoá</li>
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        {canWrite && <Button type="button" variant="jade" size="sm" icon="plus" onClick={() => openForm("new-booking")} disabled={rooms.length === 0}>Thêm booking</Button>}
        {canWrite && <Button type="button" variant="outline" size="sm" icon="lock" onClick={() => openForm("new-block")} disabled={rooms.length === 0}>Khoá ngày</Button>}
        <Button type="button" variant="outline" size="sm" icon="chevron-left" onClick={() => setStart(addDays(start, -7))}>Tuần trước</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setStart(today)} disabled={start === today}>Hôm nay</Button>
        <Button type="button" variant="outline" size="sm" iconAfter="chevron-right" onClick={() => setStart(addDays(start, 7))}>Tuần sau</Button>
      </div>
    </div>

    {message && !drawerOpen && <p role="status" className="px-5 pt-4 font-sans text-sm">{message}</p>}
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
              onClick={() => select({ kind: "booking", id: bar.booking.id })}
              className={`relative z-[2] self-center mx-0.5 my-2 h-8 px-2 truncate text-left font-sans text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--gold-500)] ${BAR_STYLES[bar.booking.status] ?? ""} ${bar.continuesBefore ? "rounded-l-none" : "rounded-l-md"} ${bar.continuesAfter ? "rounded-r-none" : "rounded-r-md"}`}
              style={{ gridColumn: `${bar.column + 1} / span ${bar.span}`, gridRow: 1 }}
              aria-label={`${bar.booking.guest_name}, ${STATUS_LABELS[bar.booking.status] ?? bar.booking.status}, ${formatDay(bar.booking.check_in)} đến ${formatDay(bar.booking.check_out)}`}
            >{bar.booking.guest_name}</button>)}
            {leaseBars(data?.leases ?? [], room, start).map((bar) => <button
              key={bar.lease.id}
              type="button"
              onClick={() => select({ kind: "lease", id: bar.lease.id })}
              className={`self-center mx-0.5 my-2 h-8 px-2 truncate text-left font-sans text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--gold-500)] ${LEASE_BAR} ${bar.continuesBefore ? "rounded-l-none" : "rounded-l-md"} ${bar.continuesAfter ? "rounded-r-none" : "rounded-r-md"}`}
              style={{ gridColumn: `${bar.column + 1} / span ${bar.span}`, gridRow: 1 }}
              aria-label={`Hợp đồng tháng của ${bar.lease.guest_name}, ${formatDay(bar.lease.start_date)} đến hết ${formatDay(bar.lease.end_date)}`}
            >{bar.lease.guest_name} · tháng</button>)}
            {blockBars(data?.blocks ?? [], room.id, start).map((bar) => <button
              key={bar.block.id}
              type="button"
              onClick={() => select({ kind: "block", id: bar.block.id })}
              className={`self-center mx-0.5 my-2 h-8 px-2 truncate text-left font-sans text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--gold-500)] ${BLOCK_BAR} ${bar.continuesBefore ? "rounded-l-none" : "rounded-l-md"} ${bar.continuesAfter ? "rounded-r-none" : "rounded-r-md"}`}
              style={{ gridColumn: `${bar.column + 1} / span ${bar.span}`, gridRow: 1 }}
              aria-label={`Phòng khoá từ ${formatDay(bar.block.start_date)}, mở lại ${formatDay(bar.block.end_date)}${bar.block.reason ? `: ${bar.block.reason}` : ""}`}
            >Khoá{bar.block.reason ? ` · ${bar.block.reason}` : ""}</button>)}
          </div>)}
        </Fragment>)}
      </div>
      {!loading && data && data.rooms.length === 0 && <p className="p-8 font-italic italic text-[var(--text-muted)]">Org này chưa có phòng nào.</p>}
    </div>

    {drawerOpen && <button type="button" aria-label="Đóng ngăn bên phải" className="admin-drawer-backdrop" onClick={() => setDrawer(null)} />}

    {selectedBooking && panel && <aside className="admin-drawer p-6 sm:p-8" aria-label="Thông tin booking">
      <CloseButton onClick={() => setDrawer(null)} />
      <span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">Booking</span>
      <h2 className="font-display text-3xl font-normal mt-2 font-mono">{panel.title}</h2>
      <InfoRows rows={panel.rows} />
      {message && <p role="status" className="mt-5 font-sans text-sm">{message}</p>}
      {canWrite && <div className="grid gap-3 mt-6">
        {panel.actions.map((item) => <div key={item.action}>
          <Button type="button" full variant={item.action === "cancel" ? "danger" : "jade"} disabled={Boolean(item.disabledReason) || busy !== null} onClick={() => void act(item.action, selectedBooking.id, selectedBooking.version)}>{busy === item.action ? "Đang xử lý…" : item.action === "mark-paid" && confirmingPaid ? `Bấm lần nữa: đã nhận ${formatMoney(selectedBooking.total_amount, selectedBooking.currency)}` : item.label}</Button>
          {item.disabledReason && <p className="mt-1 font-sans text-xs text-[var(--text-muted)]">{item.disabledReason}</p>}
        </div>)}
        {panel.actions.length === 0 && <p className="font-sans text-sm text-[var(--text-muted)]">Không còn thao tác nào cho trạng thái này.</p>}
        {selectedBooking.payment_status === "success" && ["pending", "confirmed"].includes(selectedBooking.status) && <p className="font-sans text-xs text-[var(--text-muted)]">Booking đã nhận tiền nên không hủy ở đây được (chưa có hoàn tiền).</p>}
      </div>}
    </aside>}

    {infoPanel && <aside className="admin-drawer p-6 sm:p-8" aria-label={infoPanel.eyebrow}>
      <CloseButton onClick={() => setDrawer(null)} />
      <span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">{infoPanel.eyebrow}</span>
      <h2 className="font-display text-3xl font-normal mt-2">{infoPanel.title}</h2>
      <InfoRows rows={infoPanel.rows} />
      {message && <p role="status" className="mt-5 font-sans text-sm">{message}</p>}
      {selectedLease && <p className="mt-6 font-sans text-sm text-[var(--text-muted)]">Hợp đồng khoá mọi phòng của căn tới hết ngày kết thúc. Sửa ngày ở mục Hợp Đồng &amp; Khách.</p>}
      {selectedBlock && canWrite && <div className="mt-6"><Button type="button" full variant="danger" disabled={busy !== null} onClick={() => void unblock(selectedBlock.id)}>{busy === "unblock" ? "Đang mở khoá…" : "Mở khoá"}</Button></div>}
    </aside>}

    {drawer?.kind === "new-booking" && <form onSubmit={submitBooking} className="admin-drawer p-5 sm:p-7 grid content-start gap-4" aria-label="Thêm booking">
      <CloseButton onClick={() => setDrawer(null)} />
      <div><span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">Khách đặt qua điện thoại, Zalo, sàn</span><h2 className="font-display text-2xl font-normal mt-1">Thêm booking</h2></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Phòng"><select required value={bookingForm.room_id} onChange={(event) => changeBooking("room_id", event.target.value)} className="admin-field">{roomOptions}</select></Field>
        <Field label="Khách đặt qua"><select value={bookingForm.channel} onChange={(event) => changeBooking("channel", event.target.value as BookingChannel)} className="admin-field">{STAFF_CHANNELS.map((channel) => <option key={channel} value={channel}>{CHANNEL_LABELS[channel]}</option>)}</select></Field>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Nhận phòng"><input type="date" required value={bookingForm.check_in} onChange={(event) => changeBooking("check_in", event.target.value)} className="admin-field" /></Field>
        <Field label="Trả phòng"><input type="date" required min={bookingForm.check_in ? addDays(bookingForm.check_in, 1) : undefined} value={bookingForm.check_out} onChange={(event) => changeBooking("check_out", event.target.value)} className="admin-field" /></Field>
      </div>
      <Field label="Tên khách"><input required value={bookingForm.guest_name} onChange={(event) => changeBooking("guest_name", event.target.value)} className="admin-field" /></Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Điện thoại / Zalo / WeChat"><input maxLength={32} autoCapitalize="off" value={bookingForm.guest_phone} onChange={(event) => changeBooking("guest_phone", event.target.value)} className="admin-field" /></Field>
        <Field label="Email (tuỳ chọn)"><input type="email" value={bookingForm.guest_email} onChange={(event) => changeBooking("guest_email", event.target.value)} className="admin-field" /></Field>
      </div>
      <Field label="Quốc tịch (khách nước ngoài cần khai báo tạm trú)"><input maxLength={120} placeholder="Để trống nếu chưa biết" value={bookingForm.guest_nationality} onChange={(event) => changeBooking("guest_nationality", event.target.value)} className="admin-field" /></Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Số khách"><input type="number" min="1" max="40" step="1" required value={bookingForm.num_guests} onChange={(event) => changeBooking("num_guests", event.target.value)} className="admin-field" /></Field>
        <Field label="Tổng tiền (VNĐ)"><input inputMode="numeric" placeholder="Để trống = theo bảng giá" value={bookingForm.total_amount} onChange={(event) => changeBooking("total_amount", event.target.value)} className="admin-field" /></Field>
      </div>
      <Field label="Ghi chú"><textarea rows={3} maxLength={1000} value={bookingForm.note} onChange={(event) => changeBooking("note", event.target.value)} className="admin-field" placeholder="Mã đặt phòng trên sàn, yêu cầu của khách…" /></Field>
      <label className="flex items-start gap-3 font-sans text-sm"><input type="checkbox" className="mt-1 size-4" checked={bookingForm.paid} onChange={(event) => changeBooking("paid", event.target.checked)} /><span>Đã nhận tiền<span className="block text-xs text-[var(--text-muted)]">Nhập đúng số tiền đã nhận ở ô Tổng tiền; số này vào doanh thu ngay.</span></span></label>
      {formMessage && <p role="alert" className="font-sans text-sm text-[var(--clay-500)]">{formMessage}</p>}
      <Button type="submit" variant="jade" full disabled={saving}>{saving ? "Đang lưu…" : "Lưu booking"}</Button>
    </form>}

    {drawer?.kind === "new-block" && <form onSubmit={submitBlock} className="admin-drawer p-5 sm:p-7 grid content-start gap-4" aria-label="Khoá ngày">
      <CloseButton onClick={() => setDrawer(null)} />
      <div><span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">Sửa chữa, chủ ở, giữ cho người quen</span><h2 className="font-display text-2xl font-normal mt-1">Khoá ngày</h2></div>
      <Field label="Phòng"><select required value={blockForm.room_id} onChange={(event) => changeBlock("room_id", event.target.value)} className="admin-field">{roomOptions}</select></Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Khoá từ đêm"><input type="date" required value={blockForm.start_date} onChange={(event) => changeBlock("start_date", event.target.value)} className="admin-field" /></Field>
        <Field label="Mở lại từ ngày (nhận khách được)"><input type="date" required min={blockForm.start_date ? addDays(blockForm.start_date, 1) : undefined} value={blockForm.end_date} onChange={(event) => changeBlock("end_date", event.target.value)} className="admin-field" /></Field>
      </div>
      <Field label="Lý do (tuỳ chọn)"><input maxLength={500} value={blockForm.reason} onChange={(event) => changeBlock("reason", event.target.value)} className="admin-field" /></Field>
      {formMessage && <p role="alert" className="font-sans text-sm text-[var(--clay-500)]">{formMessage}</p>}
      <Button type="submit" variant="jade" full disabled={saving}>{saving ? "Đang lưu…" : "Khoá phòng"}</Button>
    </form>}
  </section>;
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} className="absolute right-5 top-5 min-h-11 min-w-11 grid place-items-center text-[var(--text-muted)]" aria-label="Đóng"><Icon name="x" size={20} /></button>;
}

function InfoRows({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return <dl className="grid gap-3 mt-6 font-sans text-sm">
    {rows.map((row) => <div key={row.label} className="flex justify-between gap-4 border-b border-[var(--hairline)] pb-2"><dt className="text-[var(--text-muted)]">{row.label}</dt><dd className="text-right font-medium break-all">{row.value}</dd></div>)}
  </dl>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-2 font-sans text-[.6875rem] font-semibold uppercase tracking-[.14em] text-[var(--text-muted)]">{label}{children}</label>;
}
