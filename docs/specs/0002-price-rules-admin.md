# Spec: Bảng giá theo mùa, lễ và cuối tuần trong trang quản trị

_Viết theo template `to-spec` (mattpocock/skills). Lưu trong repo thay vì GitHub issue._

## Problem Statement

Backend đã tính tiền phòng theo `price_rules` (giá theo khoảng ngày, theo thứ trong tuần, có độ ưu
tiên), nhưng chủ nhà không có cách nào tạo hay sửa các quy tắc này ngoài việc sửa thẳng database.
Muốn tăng giá dịp Tết, Giáng sinh, Quốc khánh, hay giá riêng cho tối thứ 7, chủ nhà phải nhờ dev.

## Solution

Trang quản trị có mục "Bảng Giá". Mỗi loại phòng hiện giá cơ bản và các quy tắc giá đang áp dụng.
Người có quyền `property:write` thêm, sửa, xoá quy tắc: tên, khoảng ngày (tuỳ chọn), các thứ trong
tuần (tuỳ chọn), giá mỗi đêm và độ ưu tiên. Nhân viên chỉ có `property:read` thì xem được, không sửa.

## User Stories

1. As an owner, I want to set a higher nightly price for Tết dates, so that I earn more in peak season.
2. As an owner, I want a weekend price that repeats every Friday and Saturday night, so that I do not create a rule per week.
3. As an owner, I want to combine a date range with weekdays (weekends in summer only), so that one rule covers the season.
4. As an owner, I want to say which rule wins when two overlap, so that a holiday beats the weekend price.
5. As an owner, I want to edit or delete a rule, so that I can fix a wrong price quickly.
6. As a staff member, I want to see current prices without being able to change them, so that I can answer guests correctly.
7. As an owner of one organization, I want other organizations unable to see or change my prices, so that pricing stays private.

## Implementation Decisions

- New module `pricing` in the backend, no schema change (table `price_rules` exists).
- `GET /api/v1/orgs/:org_id/pricing` (`property:read`): room types of the org with `property`, `base_price`
  and their `price_rules`, sorted by property then room type; rules by priority desc then creation.
- `POST /api/v1/room-types/:room_type_id/price-rules` (`property:write` in the room type's org) → 201 rule.
- `PUT /api/v1/price-rules/:rule_id` (same permission) replaces the rule's fields → 200 rule.
- `DELETE /api/v1/price-rules/:rule_id` → 204.
- Rule body: `name` (1–255), `date_start`/`date_end` nullable dates (end ≥ start, inclusive), `weekday_mask`
  nullable integer 1–127 with Monday = bit 0 (same encoding the booking price SQL already uses),
  `price` positive integer VND, `priority` integer (default 0).
- Frontend: admin view "Bảng Giá" with a drawer form like "Hợp Đồng & Khách"; weekdays as checkboxes
  (T2…CN). Pure helpers for mask ⇄ weekdays and a one-line rule description.

## Testing Decisions

- Seam: the HTTP API with real PostgreSQL (prior art `test/admin-access.test.ts`, `test/booking.test.ts`).
- A rule created through the API changes the total of a booking for those nights (expected totals are literals).
- Validation (422), permissions (401/403 across roles and orgs), 404 for missing room type/rule.
- Frontend helpers tested with `node --test`.

## Out of Scope

- Minimum-stay rules, discounts for long stays, per-guest pricing.
- Changing `base_price` of a room type (separate catalog work).

## Further Notes

Rules apply to new holds only; existing bookings keep the price stored on their nights.
