import type { BookingAction, CalendarBlock, CalendarBooking, CalendarData, RoomBlockPayload, StaffBookingPayload } from "./calendar";
import type { PricedRoomType, PriceRule, PriceRulePayload } from "./pricing";
import type { Housekeeping, TodayData, TodayRoom } from "./today";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const TOKEN_KEY = "gaoji-admin-token";

export type InquiryStage = "new" | "talking" | "hold" | "won" | "lost";
export type InquiryChannel = "zalo" | "phone" | "web_form" | "wechat" | "email";
export type OperationalStatus = "available" | "held" | "occupied" | "maintenance";
export type ResidenceStatus = "registered" | "pending" | "expired";
export type DocumentStatus = "complete" | "missing";

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
}

export interface AdminInquiry {
  id: string;
  org_id: string;
  property_id: string | null;
  unit_code: string | null;
  property_name: string | null;
  guest_name: string;
  phone: string | null;
  zalo: string | null;
  wechat: string | null;
  /** Ngôn ngữ khách dùng trên form: vi, en, cn (giản thể), tw (phồn thể). */
  language: string | null;
  email: string | null;
  checkin_date: string | null;
  rental_term: string | null;
  guest_count: number;
  note: string | null;
  channel: InquiryChannel;
  stage: InquiryStage;
  assigned_to_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUnit {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  unit_code: string | null;
  tower: string | null;
  floor: string | null;
  view_type: string | null;
  price_monthly: string | number | null;
  price_nightly: string | number | null;
  sqm: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  max_guests: number | null;
  room_layout: unknown;
  operational_status: OperationalStatus | null;
  description: string | null;
  address: string | null;
  city: string | null;
  status: "draft" | "active" | "inactive";
}

export interface AdminLease {
  id: string;
  org_id: string;
  property_id: string;
  unit_code: string | null;
  property_name: string | null;
  guest_name: string;
  nationality: string;
  phone: string | null;
  start_date: string;
  end_date: string;
  days_remaining: number | null;
  monthly_rent: string | number;
  residence_status: ResidenceStatus;
  document_status: DocumentStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeasePayload {
  property_id: string;
  guest_name: string;
  nationality: string;
  phone?: string | null;
  start_date: string;
  end_date: string;
  monthly_rent: number;
  residence_status: ResidenceStatus;
  document_status: DocumentStatus;
  note?: string | null;
}

export interface AdminOrg {
  org_id: string;
  slug: string;
  name: string;
  role_code: string;
  permissions: string[];
}

export class AdminApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function getToken() {
  return typeof window === "undefined" ? null : sessionStorage.getItem(TOKEN_KEY);
}

export function clearAdminSession() {
  if (typeof window !== "undefined") sessionStorage.removeItem(TOKEN_KEY);
}

async function parseError(response: Response) {
  try {
    const body = (await response.json()) as { detail?: string | Array<{ msg?: string }> };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) return body.detail.map((item) => item.msg).filter(Boolean).join(" · ");
  } catch {
    // The status-specific fallback below remains actionable when the body is not JSON.
  }
  if (response.status === 401) return "Phiên đăng nhập đã hết hạn.";
  if (response.status === 403) return "Tài khoản không có quyền thực hiện thao tác này.";
  return `Máy chủ trả về lỗi ${response.status}.`;
}

async function request<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  if (authenticated) {
    const token = getToken();
    if (!token) throw new AdminApiError(401, "Bạn cần đăng nhập để tiếp tục.");
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers, cache: "no-store" });
  } catch {
    throw new AdminApiError(0, "Không thể kết nối máy chủ. Kiểm tra backend rồi thử lại.");
  }
  if (!response.ok) {
    const message = await parseError(response);
    if (response.status === 401) clearAdminSession();
    throw new AdminApiError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function loginAdmin(email: string, password: string) {
  const token = await request<{ access_token: string }>(
    "/api/v1/auth/login",
    { method: "POST", body: JSON.stringify({ email, password }) },
    false,
  );
  sessionStorage.setItem(TOKEN_KEY, token.access_token);
  return getAdminUser();
}

export const getAdminUser = () => request<AdminUser>("/api/v1/auth/me");
export const listMyOrgs = () => request<AdminOrg[]>("/api/v1/auth/me/orgs");
export const listAdminInquiries = () => request<AdminInquiry[]>("/api/v1/admin/inquiries?limit=100");
export const listAdminUnits = () => request<AdminUnit[]>("/api/v1/admin/units");
export const listAdminLeases = () => request<AdminLease[]>("/api/v1/admin/leases");

export const updateAdminInquiry = (
  id: string,
  data: Partial<Pick<AdminInquiry, "stage" | "note" | "rental_term" | "checkin_date">>,
) => request<AdminInquiry>(`/api/v1/admin/inquiries/${id}`, { method: "PATCH", body: JSON.stringify(data) });

export const updateAdminUnit = (
  id: string,
  data: Partial<Pick<AdminUnit, "price_monthly" | "price_nightly" | "operational_status" | "description">>,
) => request<AdminUnit>(`/api/v1/admin/units/${id}`, { method: "PATCH", body: JSON.stringify(data) });

export const createAdminLease = (data: LeasePayload) =>
  request<AdminLease>("/api/v1/admin/leases", { method: "POST", body: JSON.stringify(data) });

export const updateAdminLease = (id: string, data: Partial<Omit<LeasePayload, "property_id">>) =>
  request<AdminLease>(`/api/v1/admin/leases/${id}`, { method: "PATCH", body: JSON.stringify(data) });

export type { BookingAction, CalendarBlock, CalendarBooking, CalendarData, CalendarLease, CalendarRoom } from "./calendar";

export const getBookingCalendar = (orgId: string, from: string, to: string) =>
  request<CalendarData>(`/api/v1/orgs/${orgId}/calendar?${new URLSearchParams({ from, to }).toString()}`);

/** Nhân viên nhập booking (khách gọi điện, Zalo, đặt qua sàn): xác nhận ngay, không gửi Telegram. */
export const createStaffBooking = (orgId: string, data: StaffBookingPayload) =>
  request<CalendarBooking>(`/api/v1/orgs/${orgId}/bookings`, { method: "POST", body: JSON.stringify(data) });

/** Khoá phòng các đêm [start_date, end_date) (sửa chữa, chủ ở, giữ cho người quen…). */
export const createRoomBlock = (orgId: string, data: RoomBlockPayload) =>
  request<CalendarBlock>(`/api/v1/orgs/${orgId}/room-blocks`, { method: "POST", body: JSON.stringify(data) });

export const deleteRoomBlock = (blockId: string) => request<void>(`/api/v1/room-blocks/${blockId}`, { method: "DELETE" });

/** Chạy một bước của booking (mark-paid, cancel, check-in, check-out) với version hiện tại. */
export const runBookingAction = (bookingId: string, action: BookingAction, version: number) =>
  request<CalendarBooking>(`/api/v1/bookings/${bookingId}/${action}`, { method: "POST", body: JSON.stringify({ version }) });

export type { PricedRoomType, PriceRule, PriceRulePayload } from "./pricing";

/** Loại phòng của org kèm giá cơ bản và các quy tắc giá theo mùa/lễ/cuối tuần. */
export const getOrgPricing = (orgId: string) => request<PricedRoomType[]>(`/api/v1/orgs/${orgId}/pricing`);

export const createPriceRule = (roomTypeId: string, data: PriceRulePayload) =>
  request<PriceRule>(`/api/v1/room-types/${roomTypeId}/price-rules`, { method: "POST", body: JSON.stringify(data) });

export const updatePriceRule = (id: string, data: PriceRulePayload) =>
  request<PriceRule>(`/api/v1/price-rules/${id}`, { method: "PUT", body: JSON.stringify(data) });

export const deletePriceRule = (id: string) => request<void>(`/api/v1/price-rules/${id}`, { method: "DELETE" });

export type { Housekeeping, TodayData, TodayRoom, TodayStay } from "./today";

/** Bảng Hôm nay: khách đến, khách đi, phòng cần dọn, khách nước ngoài chưa khai báo tạm trú. Bỏ trống date là hôm nay giờ Việt Nam. */
export const getToday = (orgId: string, date?: string) =>
  request<TodayData>(`/api/v1/orgs/${orgId}/today${date ? `?${new URLSearchParams({ date }).toString()}` : ""}`);

export const setRoomHousekeeping = (roomId: string, housekeeping: Housekeeping) =>
  request<Pick<TodayRoom, "id" | "code" | "housekeeping" | "housekeeping_updated_at">>(
    `/api/v1/rooms/${roomId}/housekeeping`, { method: "PATCH", body: JSON.stringify({ housekeeping }) });

/** Ghi quốc tịch khách đêm, hoặc đánh dấu đã khai báo tạm trú. */
export const updateBookingGuest = (bookingId: string, data: { guest_nationality?: string | null; residence_registered?: boolean }) =>
  request<{ id: string; code: string; guest_nationality: string | null; residence_registered_at: string | null }>(
    `/api/v1/bookings/${bookingId}/guest`, { method: "PATCH", body: JSON.stringify(data) });
export type { MonthlyRevenue, NightlyRevenueRow, MonthlyRevenueRow } from "./revenue";
export const getMonthlyRevenue = (orgId: string, month: string) =>
  request<import("./revenue").MonthlyRevenue>(`/api/v1/orgs/${orgId}/revenue/monthly?month=${encodeURIComponent(month)}`);

/** Tải file CSV doanh thu: cần gửi kèm token nên không dùng được link thường. */
export async function downloadRevenueCsv(orgId: string, month: string): Promise<Blob> {
  const token = getToken();
  if (!token) throw new AdminApiError(401, "Bạn cần đăng nhập để tiếp tục.");
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/v1/orgs/${orgId}/revenue/monthly.csv?month=${encodeURIComponent(month)}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
    });
  } catch {
    throw new AdminApiError(0, "Không thể kết nối máy chủ. Kiểm tra backend rồi thử lại.");
  }
  if (!response.ok) {
    const message = await parseError(response);
    if (response.status === 401) clearAdminSession();
    throw new AdminApiError(response.status, message);
  }
  return response.blob();
}
