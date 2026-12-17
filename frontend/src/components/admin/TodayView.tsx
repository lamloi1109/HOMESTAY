"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { AdminApiError, AdminOrg, getToday, runBookingAction, setRoomHousekeeping, updateAdminLease, updateBookingGuest } from "@/app/admin/_lib/api";
import { addDays, canWriteBookings, formatDay, STATUS_LABELS, vietnamToday } from "@/app/admin/_lib/calendar";
import {
  COMMON_NATIONALITIES,
  HOUSEKEEPING_LABELS,
  occupantLabel,
  roomsForCleaning,
  stayFlags,
  stayLine,
  stayPlace,
  todayActions,
  todaySummary,
  type TodayAction,
  type TodayData,
  type TodayList,
  type TodayRoom,
  type TodayStay,
} from "@/app/admin/_lib/today";
import { Badge, Button, Icon } from "@/components/gaoji";
import { NoPermission } from "./NoPermission";

const SECTION = "border border-[var(--hairline-strong)] bg-[var(--surface-raised)]";
const HEADING = "p-5 border-b border-[var(--hairline)] flex flex-wrap gap-3 items-baseline justify-between";
const LABEL = "font-sans text-[.6875rem] font-semibold uppercase tracking-[.15em] text-[var(--text-muted)]";

/** Màn đầu của admin: việc của lễ tân trong một ngày, tính theo giờ Việt Nam. */
export function TodayView({ org }: { org: AdminOrg }) {
  const today = vietnamToday();
  const [date, setDate] = useState(today);
  const [data, setData] = useState<TodayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  // Trả phòng xoá các đêm còn lại và không hoàn tác được, nên bấm hai lần: lần đầu hỏi lại.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showAllRooms, setShowAllRooms] = useState(false);
  const canWrite = canWriteBookings(org);
  const isToday = date === today;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getToday(org.org_id, date));
      setError("");
      setForbidden(false);
    } catch (cause) {
      if (cause instanceof AdminApiError && cause.status === 403) setForbidden(true);
      else setError(cause instanceof AdminApiError ? cause.message : "Không tải được bảng hôm nay.");
    } finally {
      setLoading(false);
    }
  }, [org.org_id, date]);

  useEffect(() => {
    // Tải lại khi đổi ngày hoặc đổi org.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  /** Chạy một thao tác, báo kết quả bằng một câu, rồi tải lại bảng để thấy dữ liệu mới nhất. */
  async function run(key: string, work: () => Promise<string>) {
    setBusy(key);
    setMessage("");
    try {
      setMessage(await work());
    } catch (cause) {
      setMessage(cause instanceof AdminApiError ? cause.message : "Không thực hiện được thao tác.");
    } finally {
      await load();
      setBusy(null);
    }
  }

  function act(stay: TodayStay, action: TodayAction) {
    const key = `${stay.kind}:${stay.id}:${action.label}`;
    if (action.kind === "booking" && action.action === "check-out" && confirming !== key) { setConfirming(key); return; }
    setConfirming(null);
    if (action.kind === "booking" && stay.kind === "booking") {
      return run(key, async () => {
        await runBookingAction(stay.id, action.action, stay.version);
        return `${action.label}: ${stay.guest_name} (${stayPlace(stay)})`;
      });
    }
    return run(key, async () => {
      if (stay.kind === "booking") await updateBookingGuest(stay.id, { residence_registered: true });
      else await updateAdminLease(stay.id, { residence_status: "registered" });
      return `Đã ghi nhận khai báo tạm trú cho ${stay.guest_name}.`;
    });
  }

  function saveNationality(stay: TodayStay, nationality: string) {
    return run(`nationality:${stay.id}`, async () => {
      await updateBookingGuest(stay.id, { guest_nationality: nationality });
      return `Đã ghi quốc tịch của ${stay.guest_name}.`;
    });
  }

  function toggleRoom(room: TodayRoom) {
    const next = room.housekeeping === "dirty" ? "clean" : "dirty";
    return run(`room:${room.id}`, async () => {
      await setRoomHousekeeping(room.id, next);
      return `Phòng ${room.code}: ${HOUSEKEEPING_LABELS[next].toLowerCase()}.`;
    });
  }

  if (forbidden) return <NoPermission />;
  const summary = data && todaySummary(data);
  const stats = summary ? [
    { value: summary.arrivals, label: "Khách đến", color: "var(--jade-700)" },
    { value: summary.departures, label: "Khách đi", color: "var(--gold-900)" },
    { value: summary.dirty, label: "Phòng cần dọn", color: "var(--clay-500)" },
    { value: summary.residence, label: "Chưa khai báo tạm trú", color: "var(--clay-500)" },
  ] : [];

  return (
    <div className="grid gap-7">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h2 className="font-display text-2xl font-normal">{isToday ? "Hôm nay" : date === addDays(today, 1) ? "Ngày mai" : date === addDays(today, -1) ? "Hôm qua" : "Ngày"} {formatDay(date)}</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn ngày">
          {[["Hôm qua", -1], ["Hôm nay", 0], ["Ngày mai", 1]].map(([label, offset]) => <Button key={label} size="sm" variant={date === addDays(today, Number(offset)) ? "jade" : "outline"} onClick={() => { setConfirming(null); setDate(addDays(today, Number(offset))); }}>{label}</Button>)}
          <Button size="sm" variant="outline" icon="refresh-cw" disabled={loading} onClick={() => void load()} aria-label="Tải lại">Tải lại</Button>
        </div>
      </div>
      {!isToday && <p className="font-sans text-sm text-[var(--text-muted)]">Đang xem ngày khác: nút nhận phòng và trả phòng chỉ hiện ở bảng hôm nay.</p>}

      {error && <p role="alert" className="border border-[var(--danger)] p-4 font-sans text-sm text-[var(--danger)]">{error}</p>}
      {message && <p role="status" className="fixed bottom-4 left-4 right-4 sm:left-auto sm:max-w-md z-50 border border-[var(--jade-700)] bg-[var(--surface-raised)] p-4 font-sans text-sm shadow-lg flex gap-3 items-start"><span className="flex-1">{message}</span><button type="button" onClick={() => setMessage("")} aria-label="Đóng" className="text-[var(--text-muted)]"><Icon name="x" size={16} /></button></p>}
      {loading && !data && <p role="status" className="font-sans text-sm text-[var(--text-muted)]">Đang tải…</p>}

      {data && <>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-px bg-[var(--hairline-strong)] border border-[var(--hairline-strong)]">
          {stats.map((stat) => <div key={stat.label} className="bg-[var(--surface-raised)] p-5 sm:p-6 grid gap-2"><strong className="font-display text-3xl sm:text-4xl font-normal leading-none" style={{ color: stat.color }}>{stat.value}</strong><span className={LABEL}>{stat.label}</span></div>)}
        </div>

        <StayList title="Khách đến" empty="Không có khách đến." stays={data.arrivals} list="arrivals" canWrite={canWrite} isToday={isToday} confirming={confirming} busy={busy} onAct={act} onNationality={saveNationality} />
        <StayList title="Khách đi" empty="Không có khách đi." stays={data.departures} list="departures" canWrite={canWrite} isToday={isToday} confirming={confirming} busy={busy} onAct={act} onNationality={saveNationality} />
        <StayList title="Cần khai báo tạm trú" empty="Khách nước ngoài đều đã khai báo." stays={data.residence_pending} list="residence" canWrite={canWrite} isToday={isToday} confirming={confirming} busy={busy} onAct={act} onNationality={saveNationality} />

        <section className={SECTION} aria-labelledby="rooms-title">
          <div className={HEADING}><h3 id="rooms-title" className="font-display text-xl font-normal">Dọn phòng</h3><span className="font-sans text-xs text-[var(--text-muted)]">Trả phòng xong, phòng tự chuyển sang cần dọn</span></div>
          {data.rooms.length === 0 ? <p className="p-6 font-italic italic text-[var(--text-muted)]">Chưa có phòng.</p> : <ul className="grid gap-px bg-[var(--hairline)]">
            {roomsForCleaning(data.rooms).filter((room) => showAllRooms || room.housekeeping === "dirty").map((room) => <li key={room.id} className="bg-[var(--surface-raised)] p-4 flex flex-wrap gap-4 items-center">
              <div className="flex-1 basis-40 min-w-0"><strong className="font-sans text-sm uppercase tracking-[.12em] text-[var(--ink-900)]">{room.code}</strong><p className="font-sans text-sm text-[var(--text-muted)] mt-1">{occupantLabel(room)}</p></div>
              <Badge tone={room.housekeeping === "dirty" ? "clay" : "available"}>{HOUSEKEEPING_LABELS[room.housekeeping]}</Badge>
              {canWrite && <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void toggleRoom(room)}>{room.housekeeping === "dirty" ? "Đã dọn xong" : "Cần dọn"}</Button>}
            </li>)}
            {summary!.dirty === 0 && !showAllRooms && <li className="bg-[var(--surface-raised)] p-4 font-italic italic text-sm text-[var(--text-muted)]">Không có phòng cần dọn.</li>}
          </ul>}
          {data.rooms.length > 0 && <div className="p-4 border-t border-[var(--hairline)]"><Button size="sm" variant="outline" onClick={() => setShowAllRooms((value) => !value)}>{showAllRooms ? "Chỉ xem phòng cần dọn" : `Xem cả ${data.rooms.length} phòng`}</Button></div>}
        </section>

        {data.leases_ending.length > 0 && <section className={SECTION} aria-labelledby="ending-title">
          <div className={HEADING}><h3 id="ending-title" className="font-display text-xl font-normal">Hợp đồng tháng sắp hết (30 ngày)</h3><span className="font-sans text-xs text-[var(--text-muted)]">{data.leases_ending.length}</span></div>
          <ul className="grid gap-px bg-[var(--hairline)]">
            {data.leases_ending.map((lease) => <li key={lease.id} className="bg-[var(--surface-raised)] p-4 flex flex-wrap gap-3 items-center">
              <p className="flex-1 basis-56 font-sans text-sm"><strong className="uppercase tracking-[.12em] text-[var(--ink-900)]">{stayPlace(lease)}</strong> · {lease.guest_name} · hết ngày {formatDay(lease.check_out)}</p>
              {lease.document_status === "missing" && <Badge tone="clay" size="sm">Còn thiếu giấy tờ</Badge>}
            </li>)}
          </ul>
        </section>}
      </>}
    </div>
  );
}

function StayList({ title, empty, stays, list, canWrite, isToday, confirming, busy, onAct, onNationality }: {
  title: string;
  empty: string;
  stays: TodayStay[];
  list: TodayList;
  canWrite: boolean;
  isToday: boolean;
  confirming: string | null;
  busy: string | null;
  onAct: (stay: TodayStay, action: TodayAction) => void;
  onNationality: (stay: TodayStay, nationality: string) => void;
}) {
  const id = `today-${list}`;
  return (
    <section className={SECTION} aria-labelledby={id}>
      <div className={HEADING}><h3 id={id} className="font-display text-xl font-normal">{title}</h3><span className="font-sans text-xs text-[var(--text-muted)]">{stays.length}</span></div>
      {stays.length === 0 ? <p className="p-6 font-italic italic text-[var(--text-muted)]">{empty}</p> : <ul className="grid gap-px bg-[var(--hairline)]">
        {stays.map((stay) => <li key={`${stay.kind}:${stay.id}`} className="bg-[var(--surface-raised)] p-4 grid gap-3 sm:flex sm:flex-wrap sm:items-center">
          <div className="flex-1 basis-56 min-w-0">
            <p className="font-sans text-sm"><strong className="uppercase tracking-[.12em] text-[var(--ink-900)]">{stayPlace(stay)}</strong> · {stay.guest_name}{stay.guest_phone ? ` · ${stay.guest_phone}` : ""}</p>
            <p className="font-sans text-xs text-[var(--text-muted)] mt-1">{stayLine(stay)}{stay.nationality ? ` · ${stay.nationality}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {stay.kind === "booking" && <Badge tone={stay.status === "checked_in" ? "jade" : "neutral"} size="sm">{STATUS_LABELS[stay.status] ?? stay.status}</Badge>}
            {stayFlags(stay, list).map((flag) => <Badge key={flag} tone="clay" size="sm">{flag}</Badge>)}
          </div>
          {canWrite && list !== "departures" && stay.kind === "booking" && stay.foreign === null && <NationalityForm disabled={busy !== null} onSave={(value) => onNationality(stay, value)} />}
          <div className="flex flex-wrap gap-2">
            {todayActions(stay, list, canWrite, isToday).map((action) => {
              const key = `${stay.kind}:${stay.id}:${action.label}`;
              return <Button key={action.label} size="sm" variant={action.kind === "booking" ? "jade" : "outline"} disabled={busy !== null} onClick={() => onAct(stay, action)}>
                {busy === key ? <Icon name="loader-circle" size={14} className="animate-spin" /> : confirming === key ? `Bấm lần nữa: trả phòng ${stayPlace(stay)}` : action.label}
              </Button>;
            })}
          </div>
        </li>)}
      </ul>}
    </section>
  );
}

/** Ghi quốc tịch khách đêm ngay trên bảng; khách nước ngoài sẽ hiện vào mục cần khai báo tạm trú. */
function NationalityForm({ disabled, onSave }: { disabled: boolean; onSave: (value: string) => void }) {
  const [value, setValue] = useState("");
  const inputId = useId();
  function submit(event: FormEvent) {
    event.preventDefault();
    if (value.trim()) onSave(value.trim());
  }
  return (
    <form onSubmit={submit} className="flex gap-2 items-center">
      <label className="sr-only" htmlFor={inputId}>Quốc tịch</label>
      <datalist id={`${inputId}-list`}>{COMMON_NATIONALITIES.map((name) => <option key={name} value={name} />)}</datalist>
      <input id={inputId} list={`${inputId}-list`} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Quốc tịch, vd. Trung Quốc" maxLength={120}
        className="min-h-10 w-48 border border-[var(--hairline-strong)] bg-[var(--canvas)] px-3 font-sans text-sm" />
      <Button size="sm" variant="outline" type="submit" disabled={disabled || !value.trim()}>Lưu</Button>
    </form>
  );
}
