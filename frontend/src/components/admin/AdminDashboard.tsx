"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AdminApiError,
  AdminInquiry,
  AdminLease,
  AdminOrg,
  AdminUnit,
  AdminUser,
  clearAdminSession,
  getAdminUser,
  listAdminInquiries,
  listAdminLeases,
  listAdminUnits,
  listMyOrgs,
} from "@/app/admin/_lib/api";
import { canWriteBookings, pickAdminOrg } from "@/app/admin/_lib/calendar";
import { canReadRevenue } from "@/app/admin/_lib/revenue";
import { Button, Icon, Logo } from "@/components/gaoji";
import { CalendarView, type CalendarDrawer } from "./CalendarView";
import { InquiryView } from "./InquiryView";
import { NoPermission } from "./NoPermission";
import { PricingView } from "./PricingView";
import { RevenueView } from "./RevenueView";
import { LeasesView } from "./LeasesView";
import { StatusView } from "./StatusView";
import { UnitsView } from "./UnitsView";

type View = "status" | "calendar" | "pricing" | "revenue" | "inbox" | "units" | "leases";
type Resource = "inquiries" | "units" | "leases";
// Which admin lists each view reads; any 403 among them replaces the view with the notice.
// The calendar and pricing views load their own data and show the notice themselves.
const VIEW_NEEDS: Record<View, Resource[]> = {
  status: ["units", "inquiries", "leases"],
  calendar: [],
  pricing: [],
  revenue: [],
  inbox: ["inquiries"],
  units: ["units"],
  leases: ["leases", "units"],
};

const VIEWS: Array<{ id: View; label: string; eyebrow: string; title: string; icon: string }> = [
  { id: "status", label: "Tình Trạng Căn Hộ", eyebrow: "Vận Hành Hằng Ngày", title: "Tình Trạng Căn Hộ", icon: "door-open" },
  { id: "calendar", label: "Lịch Đặt Phòng", eyebrow: "Booking Theo Đêm", title: "Lịch Đặt Phòng", icon: "calendar-check" },
  { id: "pricing", label: "Bảng Giá", eyebrow: "Giá Theo Mùa & Cuối Tuần", title: "Bảng Giá Phòng", icon: "credit-card" },
  { id: "revenue", label: "Doanh Thu", eyebrow: "Báo Cáo Theo Tháng", title: "Doanh Thu", icon: "landmark" },
  { id: "inbox", label: "Hộp Yêu Cầu", eyebrow: "Guest Relations", title: "Hộp Yêu Cầu Từ Khách", icon: "users" },
  { id: "units", label: "Quản Lý Căn Hộ", eyebrow: "Danh Mục Cho Thuê", title: "Quản Lý Căn Hộ", icon: "bed-double" },
  { id: "leases", label: "Hợp Đồng & Khách", eyebrow: "Pháp Lý & Cư Trú", title: "Hợp Đồng & Khách Thuê", icon: "shield-check" },
];

export function AdminDashboard() {
  const router = useRouter();
  const [view, setView] = useState<View>("status");
  const [user, setUser] = useState<AdminUser | null>(null);
  // The admin works inside the first organization where the account can read bookings.
  const [org, setOrg] = useState<AdminOrg | null>(null);
  const [inquiries, setInquiries] = useState<AdminInquiry[]>([]);
  const [units, setUnits] = useState<AdminUnit[]>([]);
  const [leases, setLeases] = useState<AdminLease[]>([]);
  // Lists the account may not read (403) are shown as a no-permission notice per view.
  const [forbidden, setForbidden] = useState<Set<Resource>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // "Thêm booking" ở đầu trang mở lịch với form nhập sẵn; key mới để lịch mở lại form mỗi lần bấm.
  const [calendarOpen, setCalendarOpen] = useState<{ key: number; drawer: CalendarDrawer }>({ key: 0, drawer: null });

  useEffect(() => {
    let active = true;
    Promise.all([getAdminUser(), listMyOrgs()])
      .then(async ([nextUser, orgs]) => {
        if (!active) return;
        setUser(nextUser);
        const chosen = pickAdminOrg(orgs);
        setOrg(chosen);
        if (!chosen) return;
        const [nextInquiries, nextUnits, nextLeases] = await Promise.allSettled([
          listAdminInquiries(),
          listAdminUnits(),
          listAdminLeases(),
        ]);
        if (!active) return;
        const denied = new Set<Resource>();
        const take = <T,>(resource: Resource, result: PromiseSettledResult<T[]>, set: (value: T[]) => void) => {
          if (result.status === "fulfilled") { set(result.value); return; }
          if (result.reason instanceof AdminApiError && result.reason.status === 403) { denied.add(resource); set([]); return; }
          throw result.reason;
        };
        take("inquiries", nextInquiries, setInquiries);
        take("units", nextUnits, setUnits);
        take("leases", nextLeases, setLeases);
        setForbidden(denied);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof AdminApiError && cause.status === 401) {
        router.replace("/admin/login");
        return;
      }
      setError(cause instanceof AdminApiError ? cause.message : "Không thể tải dữ liệu quản trị.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey, router]);

  function logout() {
    clearAdminSession();
    router.replace("/admin/login");
  }

  function retry() {
    setLoading(true);
    setError("");
    setReloadKey((value) => value + 1);
  }

  // Doanh thu chỉ hiện với tài khoản có quyền xem (chủ nhà); nhân viên không thấy mục này.
  const visibleViews = VIEWS.filter((item) => item.id !== "revenue" || (org !== null && canReadRevenue(org)));
  const active = visibleViews.find((item) => item.id === view) ?? visibleViews[0];
  const newCount = inquiries.filter((item) => item.stage === "new").length;
  const todayLabel = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
  function openNewBooking() {
    setView("calendar");
    setCalendarOpen((current) => ({ key: current.key + 1, drawer: { kind: "new-booking" } }));
  }
  function openView(id: View) {
    setView(id);
    if (id === "calendar") setCalendarOpen((current) => ({ key: current.key, drawer: null }));
  }
  const replaceInquiry = (value: AdminInquiry) => setInquiries((items) => items.map((item) => item.id === value.id ? value : item));
  const replaceUnit = (value: AdminUnit) => setUnits((items) => items.map((item) => item.id === value.id ? value : item));
  const replaceLease = (value: AdminLease) => setLeases((items) => items.map((item) => item.id === value.id ? value : item));

  if (loading) {
    return <main className="admin-root min-h-screen bg-[var(--canvas)] grid place-items-center p-8"><div role="status" className="grid justify-items-center gap-4 text-[var(--jade-700)]"><Icon name="loader-circle" size={32} className="animate-spin" /><span className="font-sans text-xs font-semibold uppercase tracking-[.18em]">Đang tải bảng điều hành</span></div></main>;
  }

  if (error) {
    return <main className="admin-root min-h-screen bg-[var(--canvas)] grid place-items-center p-8"><section className="max-w-lg border border-[var(--clay-500)] bg-[var(--canvas-warm)] p-8"><Icon name="alert-triangle" size={28} color="var(--clay-500)" /><h1 className="font-display text-3xl mt-4">Không tải được bảng điều hành</h1><p role="alert" className="font-sans text-base text-[var(--text-body)] mt-3">{error}</p><div className="flex flex-wrap gap-3 mt-6"><Button type="button" variant="jade" onClick={retry}>Thử lại</Button><Button type="button" variant="outline" onClick={logout}>Đăng nhập lại</Button></div></section></main>;
  }

  return <div className="admin-root min-h-screen bg-[var(--canvas)] text-[var(--ink-900)] flex flex-col lg:flex-row">
    <aside className="w-full lg:w-[260px] lg:min-h-screen lg:sticky lg:top-0 lg:self-start bg-[var(--jade-900)] text-[var(--gold-050)] flex flex-col border-r border-[rgba(212,175,55,.22)] shrink-0">
      <div className="p-5 border-b border-[rgba(212,175,55,.22)] grid gap-2 justify-items-start"><Logo variant="dark" size="sm" showTagline={false} /><span className="font-sans text-[.625rem] font-semibold uppercase tracking-[.18em] text-[rgba(250,243,234,.55)]">Bảng điều hành nội bộ</span></div>
      <nav aria-label="Khu vực quản trị" className="p-0 flex lg:grid overflow-x-auto gap-px bg-[rgba(212,175,55,.16)]">
        {visibleViews.map((item) => <button key={item.id} type="button" aria-current={view === item.id ? "page" : undefined} onClick={() => openView(item.id)} className={`flex-none lg:w-full min-h-13 px-4 lg:px-5 flex items-center gap-3 font-sans text-xs font-semibold uppercase tracking-[.12em] text-left focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--gold-500)] ${view === item.id ? "bg-[var(--jade-700)] text-[var(--gold-050)]" : "bg-[var(--jade-900)] text-[rgba(250,243,234,.62)] hover:text-white"}`}><Icon name={item.icon} size={18} /><span className="flex-1 whitespace-nowrap">{item.label}</span>{item.id === "inbox" && newCount > 0 && <span className="min-w-6 px-1.5 py-0.5 bg-[var(--gold-500)] text-[var(--jade-900)] text-center">{newCount}</span>}</button>)}
      </nav>
      <div className="mt-auto p-5 border-t border-[rgba(212,175,55,.22)] grid gap-3"><div><span className="block font-sans text-[.625rem] font-semibold uppercase tracking-[.18em] text-[rgba(250,243,234,.55)]">Đang đăng nhập</span><strong className="block font-display text-lg font-normal mt-1">{user?.full_name}</strong><span className="font-sans text-xs text-[rgba(250,243,234,.55)] break-all">{user?.email}</span>{org && <span className="block font-sans text-xs text-[rgba(250,243,234,.55)] mt-1">{org.name}</span>}</div><button type="button" onClick={logout} className="min-h-11 flex items-center gap-2 font-sans text-xs font-semibold uppercase tracking-[.14em] text-[var(--gold-500)] focus:outline-none focus:ring-2 focus:ring-[var(--gold-500)]"><Icon name="log-out" size={15} /> Đăng xuất</button><Link href="/" className="min-h-11 flex items-center gap-2 font-sans text-xs font-semibold uppercase tracking-[.14em] text-[rgba(250,243,234,.65)] hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--gold-500)]"><Icon name="arrow-left" size={15} /> Về trang khách</Link></div>
    </aside>
    <main className="flex-1 min-w-0">
      <header className="border-b border-[var(--hairline-strong)] bg-[var(--canvas-warm)] px-5 sm:px-8 lg:px-10 py-6 flex flex-wrap gap-4 items-end justify-between"><div><span className="font-sans text-[.6875rem] font-semibold uppercase tracking-[.18em] text-[var(--gold-900)]">{active.eyebrow}</span><h1 className="font-display text-3xl sm:text-4xl font-normal leading-tight mt-1">{active.title}</h1></div><div className="flex flex-wrap items-center gap-3"><span className="font-sans text-xs font-semibold uppercase tracking-[.14em] text-[var(--text-muted)]">{todayLabel}</span>{org && canWriteBookings(org) && <Button type="button" variant="primary" size="sm" icon="plus" onClick={openNewBooking}>Thêm Booking</Button>}</div></header>
      <div className="p-5 sm:p-8 lg:p-10">
        {!org ? <p role="status" className="border border-[var(--hairline-strong)] bg-[var(--surface-raised)] p-8 font-italic italic text-[var(--text-muted)]">Tài khoản chưa thuộc org nào. Liên hệ quản trị viên để được cấp quyền.</p> : <>
        {VIEW_NEEDS[view].some((resource) => forbidden.has(resource)) ? <NoPermission /> : <>
        {view === "status" && <StatusView units={units} inquiries={inquiries} leases={leases} />}
        {view === "calendar" && <CalendarView key={calendarOpen.key} org={org} initialDrawer={calendarOpen.drawer} />}
        {view === "pricing" && <PricingView org={org} />}
        {view === "revenue" && <RevenueView org={org} />}
        {view === "inbox" && <InquiryView inquiries={inquiries} onChange={replaceInquiry} />}
        {view === "units" && <UnitsView units={units} onChange={replaceUnit} />}
        {view === "leases" && <LeasesView leases={leases} units={units} onCreate={(lease) => setLeases((items) => [...items, lease].sort((a, b) => a.end_date.localeCompare(b.end_date)))} onChange={replaceLease} />}
        </>}
        </>}
      </div>
    </main>
  </div>;
}
