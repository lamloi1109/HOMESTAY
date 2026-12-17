# Spec: Nhân viên tự nhập booking, khoá ngày, hợp đồng tháng chặn đêm lẻ

_Viết theo template `to-spec` (mattpocock/skills). Lưu trong repo thay vì GitHub issue._

## Problem Statement

Phần lớn khách của Gao Ji House đặt qua điện thoại, Zalo, WeChat hay sàn, không qua form web.
Admin chỉ tạo được booking bằng cách giả làm khách trên trang công khai, nên lịch đặt phòng thiếu
phần lớn lượt ở. Nhân viên cũng không có cách khoá phòng khi sửa chữa hay chủ nhà dùng.

Hợp đồng thuê tháng nằm riêng ở mục Hợp đồng & Khách và không chặn gì: một căn đang cho thuê tháng
vẫn nhận booking theo đêm, dễ xếp trùng khách.

Nút "Xác nhận" và "Đã nhận tiền" nằm cạnh nhau; chỉ "Đã nhận tiền" ghi thanh toán, nhưng nó cũng
không ghi sổ, nên API doanh thu luôn trả 0.

## Solution

- Trên lịch quản trị có nút **Thêm booking**: chọn phòng, nguồn đặt (điện thoại, Zalo, WeChat, sàn…),
  ngày, khách, số khách, tổng tiền (để trống thì theo bảng giá; bắt buộc khi đã nhận tiền), ghi chú,
  ô **Đã nhận tiền**. Booking vào thẳng trạng thái đã xác nhận.
- Nút **Khoá ngày**: chọn phòng, đêm bắt đầu, ngày mở lại, lý do. Bấm vào thanh khoá để **Mở khoá**.
- Hợp đồng tháng hiện trên lịch ở mọi phòng của căn và chặn đặt phòng theo đêm trong thời hạn hợp
  đồng. Tạo/sửa hợp đồng trùng booking hay ngày khoá bị chặn.
- Bỏ nút "Xác nhận". "Đã nhận tiền" vừa xác nhận booking đang giữ chỗ vừa ghi thanh toán và bút toán
  doanh thu; với booking chưa thu tiền, nút còn hiện tới khi thu, kể cả sau khi trả phòng (booking đã
  trả phòng mà chưa thu vẫn nằm trên lịch). Bấm hai lần: lần đầu hiện số tiền sẽ ghi.
- Booking đã nhận tiền không hủy được (chưa có hoàn tiền), để doanh thu không bị tính hai lần khi bán lại phòng.
- Lúc deploy, ghi bù bút toán cho các thanh toán cũ để báo cáo doanh thu có số từ đầu.

## User Stories

1. As staff, I want to enter a booking a guest made by phone or Zalo, so that the calendar shows every stay.
2. As staff, I want to leave the price blank and get the price-list total, or type the price we agreed, so that the record matches what the guest pays.
3. As staff, I want to tick "Đã nhận tiền" when the guest already paid, so that revenue is recorded in one step.
4. As staff, I want to close a room for repairs or the owner's own use, and reopen it, so that nobody books it meanwhile.
5. As an owner, I want monthly leases to block nightly bookings on the same unit, so that a leased flat is never double-sold.
6. As staff, I want one money button instead of "Xác nhận" plus "Đã nhận tiền", so that a booking is never marked confirmed without its money being recorded.
7. As an owner, I want the revenue report to count payments marked in admin, so that it stops showing zero.

## Implementation Decisions

- New endpoints `POST /orgs/:org_id/bookings`, `POST /orgs/:org_id/room-blocks`, `DELETE /room-blocks/:id`
  (permission `booking:write`). See `docs/backend-api-contract.md`.
- Staff bookings: `confirmed`, no hold expiry, no Telegram alert, email optional, past dates allowed
  (entering stays that already happened). Same max-nights and capacity rules as the public form.
- Room blocks live in a new table `room_blocks` (migration `002_room_blocks.sql`, first migration after
  the frozen baseline; `migrate.ts` now runs numbered files after the baseline and refuses a changed
  released file). `end_date` is the reopen day: nights `[start_date, end_date)`.
- Lease nights run **through `end_date` inclusive** (the guest still sleeps there the last night). Safer
  against double booking; if the owner treats end_date as move-out morning, staff can shorten the lease by a day.
- Conflicts are checked in one place (`roomConflict`) for public bookings, staff bookings and blocks:
  booking nights, then leases on the room's unit, then blocks. Blocks may overlap other blocks.
  Lease vs lease overlap is not checked (out of scope).
- Lease create/update locks the unit's rooms and rejects nights held by bookings or blocks; an update
  only checks nights it adds.
- `mark-paid` now works on any booking without a payment (pending → confirmed; other states keep their
  status) and writes a balanced ledger pair (`cash` / `room_revenue`) so `/revenue` counts it.
  No backfill for payments recorded before this change.
- The `/confirm` endpoint stays for API compatibility; the admin UI no longer shows it.
- `bookings.channel` (varchar + CHECK, no enum): `web` for site bookings, staff pick one (default `phone`).
- A `failed` online payment row is replaced by the manual one; `pending`/`refunded` rows block mark-paid.
- Cancel is refused once a successful payment exists (owner decision pending: refund flow).
- The baseline drift check now runs only when a database is first adopted, so later migrations may
  alter baseline tables.
- Migration 002 back-fills ledger pairs for old successful payments (not for cancelled/expired bookings
  or bookings that already have ledger rows), dated at the payment's `created_at`.

## Testing Decisions

- Backend: `test/staff-bookings.test.ts` drives the HTTP API against a real Postgres schema: staff
  booking create, paid flow into revenue, permission and validation errors, conflicts both ways,
  block lifecycle, lease blocking (inclusive end, extend/shrink), mark-paid on a confirmed staff booking.
- Frontend: pure logic in `calendar.ts` tested with `node --test` (actions per state, lease/block bars,
  form checks, amount parsing). The backend smoke test runs the same panel logic against the live API.

## Out of Scope

- Editing a booking's dates or guest after creation.
- Partial payments, deposits, refunds (so cancelling a paid booking is refused for now).
- Who entered a booking or took the money (no `created_by`/`paid_by` yet).
- Guest nationality on nightly bookings (the Today board PR decides how residence registration works).
- Channel-manager sync with booking sites.
- The "Hôm nay" board, CSV export (next PRs).

## Further Notes

Deploy needs the migration before the new code (README checklist).
