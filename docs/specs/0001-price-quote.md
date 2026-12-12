# Spec: Báo giá đúng theo đêm trước khi giữ phòng

_Viết theo template `to-spec` (mattpocock/skills). Lưu trong repo thay vì GitHub issue._

## Problem Statement

Khách chọn ngày trên trang căn hộ thấy tổng tiền = giá cơ bản × số đêm. Nhưng khi giữ phòng,
backend tính tiền theo `price_rules` (giá cuối tuần, lễ, mùa cao điểm). Hai con số lệch nhau:
khách thấy 1.000.000 đ, bấm giữ phòng xong lại thấy 1.765.432 đ. Với khách cao cấp và khách
Trung Quốc, giá "nhảy" sau khi bấm là mất niềm tin ngay.

## Solution

Backend có một endpoint báo giá công khai, dùng đúng công thức đang dùng khi tạo booking.
Form đặt phòng gọi endpoint này và hiện tổng tiền thật, kèm bảng giá từng đêm khi các đêm
có giá khác nhau.

## User Stories

1. As a guest, I want the total shown before I hold a room to equal the amount on my booking, so that I am not surprised.
2. As a guest, I want to see which nights cost more (weekend, holiday), so that I can move my dates to save money.
3. As a guest, I want the form to say clearly when it cannot load the price, so that I do not book blind.
4. As an owner, I want one pricing formula for quotes and bookings, so that a price rule I add is reflected everywhere.

## Implementation Decisions

- New public route `GET /api/v1/room-types/:room_type_id/quote?check_in&check_out`.
  Response: `{room_type_id, check_in, check_out, nights:[{night, price}], total_amount, currency}`;
  money stays a decimal string like the rest of the API.
- Validation matches booking creation: 422 when `check_out` is not after `check_in`, when
  `check_in` is in the past, or when the stay exceeds `maxBookingNights`; 404 for an unknown room type.
- The per-night SQL moves out of `createBooking` into one shared `quoteNights` function in the
  booking module; `createBooking` keeps using it inside its locked transaction.
- Frontend `BookingWidget` fetches the quote for the selected room type and dates, shows
  `total_amount`, and lists nights when prices differ. No schema change.

## Testing Decisions

- Seam: the HTTP API (supertest against real PostgreSQL), like `booking.test.ts`.
- Key test: with weekday/date price rules, the quote total equals a known literal AND the
  total of a booking created for the same stay.
- Error contracts: 422/404 as above.
- Frontend: pure helper `nightlyBreakdown` (group equal prices) tested with `node --test`.

## Out of Scope

- Online payment, discounts/coupons, taxes and fees.
- Price per guest count.

## Further Notes

Prior art: `test/booking.test.ts` "pricing respects priority…".
