"use client";

import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import {
  AdminApiError,
  AdminOrg,
  createPriceRule,
  deletePriceRule,
  getOrgPricing,
  updatePriceRule,
  type PricedRoomType,
  type PriceRule,
  type PriceRulePayload,
} from "@/app/admin/_lib/api";
import { vietnamToday } from "@/app/admin/_lib/calendar";
import { describeRule, maskFromWeekdays, ruleIsActiveOn, WEEKDAY_LABELS, weekdaysFromMask } from "@/app/admin/_lib/pricing";
import { Badge, Button } from "@/components/gaoji";
import { NoPermission } from "./NoPermission";

interface RuleForm {
  name: string;
  date_start: string;
  date_end: string;
  weekdays: number[];
  price: number;
  priority: number;
}
type Editor = { roomType: PricedRoomType; rule: PriceRule | null };

const EMPTY: RuleForm = { name: "", date_start: "", date_end: "", weekdays: [], price: 0, priority: 10 };
const money = (value: string | number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value));
const formFromRule = (rule: PriceRule): RuleForm => ({
  name: rule.name, date_start: rule.date_start ?? "", date_end: rule.date_end ?? "",
  weekdays: weekdaysFromMask(rule.weekday_mask), price: Number(rule.price), priority: rule.priority,
});
const payload = (form: RuleForm): PriceRulePayload => ({
  name: form.name.trim(), date_start: form.date_start || null, date_end: form.date_end || null,
  weekday_mask: maskFromWeekdays(form.weekdays), price: form.price, priority: form.priority,
});

export function PricingView({ org }: { org: AdminOrg }) {
  const canEdit = org.permissions.includes("property:write") || org.permissions.includes("system:admin");
  const today = vietnamToday();
  const [roomTypes, setRoomTypes] = useState<PricedRoomType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [form, setForm] = useState<RuleForm>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRoomTypes(await getOrgPricing(org.org_id));
      setError("");
      setForbidden(false);
    } catch (cause) {
      if (cause instanceof AdminApiError && cause.status === 403) setForbidden(true);
      else setError(cause instanceof AdminApiError ? cause.message : "Không tải được bảng giá.");
    } finally {
      setLoading(false);
    }
  }, [org.org_id]);

  useEffect(() => {
    // Tải bảng giá khi mở mục này hoặc đổi org.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function open(roomType: PricedRoomType, rule: PriceRule | null) {
    setEditor({ roomType, rule });
    setForm(rule ? formFromRule(rule) : EMPTY);
    setConfirmDelete(false);
    setMessage("");
  }
  function close() { setEditor(null); setMessage(""); setConfirmDelete(false); }
  function change<K extends keyof RuleForm>(key: K, value: RuleForm[K]) { setForm((current) => ({ ...current, [key]: value })); setMessage(""); }
  function toggleDay(day: number) {
    change("weekdays", form.weekdays.includes(day) ? form.weekdays.filter((item) => item !== day) : [...form.weekdays, day].sort());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    if (!form.name.trim()) { setMessage("Đặt tên cho quy tắc, ví dụ “Tết Nguyên Đán” hoặc “Cuối tuần”."); return; }
    if (form.date_start && form.date_end && form.date_end < form.date_start) { setMessage("Ngày kết thúc phải từ ngày bắt đầu trở đi."); return; }
    if (!Number.isInteger(form.price) || form.price <= 0) { setMessage("Giá mỗi đêm phải là số nguyên lớn hơn 0."); return; }
    setSaving(true);
    setMessage("");
    try {
      if (editor.rule) await updatePriceRule(editor.rule.id, payload(form));
      else await createPriceRule(editor.roomType.id, payload(form));
      await load();
      close();
    } catch (cause) {
      setMessage(cause instanceof AdminApiError ? cause.message : "Không lưu được quy tắc giá.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!editor?.rule) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setSaving(true);
    try {
      await deletePriceRule(editor.rule.id);
      await load();
      close();
    } catch (cause) {
      setMessage(cause instanceof AdminApiError ? cause.message : "Không xoá được quy tắc giá.");
    } finally {
      setSaving(false);
    }
  }

  if (forbidden) return <NoPermission />;
  if (loading && roomTypes.length === 0) return <p role="status" className="font-sans text-sm text-[var(--text-muted)]">Đang tải bảng giá…</p>;
  if (error) return <div role="alert" className="border border-[var(--clay-500)] bg-[var(--canvas-warm)] p-5 font-sans text-sm grid gap-3 justify-items-start"><span>{error}</span><Button type="button" variant="outline" size="sm" onClick={() => void load()}>Thử lại</Button></div>;

  return <div className="grid gap-6">
    <p className="font-sans text-sm text-[var(--text-body)] max-w-3xl">Giá theo quy tắc thay cho giá cơ bản vào những đêm khớp khoảng ngày và thứ đã chọn. Nhiều quy tắc cùng khớp thì quy tắc có độ ưu tiên cao hơn thắng. Booking đã giữ phòng giữ nguyên giá cũ.{canEdit ? "" : " Tài khoản của bạn chỉ xem được bảng giá."}</p>
    {roomTypes.length === 0 && <p className="border border-[var(--hairline-strong)] bg-[var(--surface-raised)] p-8 font-italic italic text-[var(--text-muted)]">Org này chưa có loại phòng nào.</p>}
    {roomTypes.map((roomType) => <section key={roomType.id} aria-label={`Bảng giá ${roomType.name}`} className="border border-[var(--hairline-strong)] bg-[var(--surface-raised)]">
      <header className="p-5 flex flex-wrap gap-4 items-end justify-between border-b border-[var(--hairline)]">
        <div><span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">{roomType.property.name}</span><h2 className="font-display text-2xl font-normal mt-1">{roomType.name}</h2><p className="font-sans text-sm text-[var(--text-muted)] mt-1">Giá cơ bản {money(roomType.base_price)}/đêm</p></div>
        {canEdit && <Button type="button" variant="gold" size="sm" onClick={() => open(roomType, null)}>Thêm Quy Tắc Giá</Button>}
      </header>
      {roomType.price_rules.length === 0 ? <p className="p-5 font-italic italic text-[var(--text-muted)]">Chưa có quy tắc. Mọi đêm tính giá cơ bản.</p> : <div className="grid gap-px bg-[var(--hairline)]">{roomType.price_rules.map((rule) => <article key={rule.id} className="bg-[var(--surface-raised)] p-5 flex flex-wrap gap-4 items-center">
        <div className="flex-1 basis-56"><h3 className="font-display text-xl font-normal">{rule.name}</h3><p className="font-sans text-sm text-[var(--text-muted)]">{describeRule(rule)} · ưu tiên {rule.priority}</p></div>
        <strong className="font-sans text-base">{money(rule.price)}/đêm</strong>
        {ruleIsActiveOn(rule, today) ? <Badge tone="available">Đang áp dụng</Badge> : rule.date_end && rule.date_end < today ? <Badge tone="neutral">Đã qua</Badge> : <Badge tone="gold">Sắp tới</Badge>}
        {canEdit && <Button type="button" variant="outline" size="sm" onClick={() => open(roomType, rule)}>Chỉnh sửa</Button>}
      </article>)}</div>}
    </section>)}
    {editor && <><button type="button" aria-label="Đóng biểu mẫu giá" className="admin-drawer-backdrop" onClick={close} /><form onSubmit={submit} className="admin-drawer p-5 sm:p-7 grid content-start gap-4">
      <button type="button" onClick={close} className="absolute right-5 top-5 min-h-11 min-w-11 grid place-items-center text-[var(--text-muted)]" aria-label="Đóng"><span aria-hidden="true">×</span></button>
      <div><span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">{editor.roomType.name}</span><h2 className="font-display text-2xl font-normal mt-1">{editor.rule ? "Sửa quy tắc giá" : "Quy tắc giá mới"}</h2></div>
      <Field label="Tên quy tắc"><input required value={form.name} onChange={(event) => change("name", event.target.value)} placeholder="Tết Nguyên Đán" className="admin-field" /></Field>
      <div className="grid sm:grid-cols-2 gap-4"><Field label="Từ ngày (tuỳ chọn)"><input type="date" value={form.date_start} onChange={(event) => change("date_start", event.target.value)} className="admin-field" /></Field><Field label="Đến hết ngày (tuỳ chọn)"><input type="date" value={form.date_end} min={form.date_start || undefined} onChange={(event) => change("date_end", event.target.value)} className="admin-field" /></Field></div>
      <fieldset className="grid gap-2"><legend className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.14em] text-[var(--text-muted)]">Đêm áp dụng (bỏ trống = mọi đêm)</legend><div className="flex flex-wrap gap-2">{WEEKDAY_LABELS.map((label, day) => <label key={label} className={`min-h-11 min-w-11 px-3 grid place-items-center border font-sans text-sm cursor-pointer ${form.weekdays.includes(day) ? "border-[var(--jade-700)] bg-[var(--jade-700)] text-[var(--gold-050)]" : "border-[var(--hairline-strong)]"}`}><input type="checkbox" className="sr-only" checked={form.weekdays.includes(day)} onChange={() => toggleDay(day)} />{label}</label>)}</div><p className="font-sans text-xs text-[var(--text-muted)]">Đêm thứ 7 là đêm nhận phòng thứ 7, trả phòng chủ nhật.</p></fieldset>
      <div className="grid sm:grid-cols-2 gap-4"><Field label="Giá mỗi đêm (VNĐ)"><input type="number" min="1" step="50000" required value={form.price || ""} onChange={(event) => change("price", Number(event.target.value))} className="admin-field" /></Field><Field label="Độ ưu tiên"><input type="number" min="-1000" max="1000" step="1" value={form.priority} onChange={(event) => change("priority", Number(event.target.value))} className="admin-field" /></Field></div>
      {message && <p role="status" className="font-sans text-sm text-[var(--text-body)]">{message}</p>}
      <Button type="submit" variant="jade" full disabled={saving}>{saving ? "Đang lưu…" : editor.rule ? "Lưu quy tắc" : "Thêm quy tắc"}</Button>
      {editor.rule && <Button type="button" variant="danger" full disabled={saving} onClick={() => void remove()}>{confirmDelete ? "Bấm lần nữa để xoá" : "Xoá quy tắc"}</Button>}
    </form></>}
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="grid gap-2 font-sans text-[.6875rem] font-semibold uppercase tracking-[.14em] text-[var(--text-muted)]">{label}{children}</label>; }
