# Spec: Yêu cầu đặc biệt của khách và giới hạn số khách khi giữ phòng

_Viết theo template `to-spec` (mattpocock/skills). Lưu trong repo thay vì GitHub issue._

## Problem Statement

Khách căn hộ dịch vụ thường có yêu cầu đi kèm: nhận phòng sớm, đón sân bay, nôi cho em bé, tầng cao.
API đặt phòng nhận trường `note` nhưng bỏ đi không lưu (giữ nguyên hành vi backend cũ lúc chuyển
sang Node), form đặt phòng cũng không có ô nhập. Chủ nhà phải nhắn hỏi lại từng khách.

Ngoài ra API cho phép giữ phòng với tối đa 40 khách bất kể sức chứa loại phòng; form chỉ chặn phía
trình duyệt nên gọi thẳng API vẫn đặt được 10 người vào studio 2 người.

## Solution

Form đặt phòng có ô "Yêu cầu đặc biệt" (tuỳ chọn). Ghi chú được lưu, hiện trong bảng thao tác
booking trên lịch quản trị và trong tin Telegram báo booking mới. Backend từ chối giữ phòng khi số
khách vượt sức chứa (người lớn + trẻ em) của loại phòng.

## User Stories

1. As a guest, I want to write a special request when I hold a room, so that I do not have to message separately.
2. As an owner, I want the request in the Telegram alert for a new booking, so that I can prepare before the guest arrives.
3. As staff, I want to read the request in the booking panel on the admin calendar, so that check-in goes smoothly.
4. As an owner, I want holds above a room type's capacity rejected, so that a studio is never booked for ten people.

## Implementation Decisions

- `POST /bookings` stores `note` (≤1000, trimmed; blank becomes null). The public booking projection
  (`GET /bookings/:code`, org booking list) does not add `note`.
- The admin calendar booking projection and `BookingNotice` add `note`; the Telegram "Booking mới" message
  adds a `Ghi chú:` line when present.
- `POST /bookings` returns 422 `tối đa N khách cho loại phòng này` when `num_guests` exceeds
  `capacity_adults + capacity_children`. No schema change (`bookings.note` already exists).

## Testing Decisions

- HTTP seam with real PostgreSQL: note round-trips to the calendar and the recorded notification;
  blank note becomes null; over-capacity is 422 and at-capacity is 201.
- `formatNotification` unit test for the note line; frontend `bookingPanel` row test.

## Out of Scope

- Guest-editable requests after booking, staff replies, translation of requests.

## Further Notes

Supersedes the migration-era decision "accepted note but did not persist it" in the booking service.
