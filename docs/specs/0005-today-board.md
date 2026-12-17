# 0005 — Bảng "Hôm nay" cho nhân viên

## Vấn đề

Màn "Tình trạng căn hộ" chỉ đọc cột `operational_status` (nhân viên tự gõ) và hợp đồng tháng. Sáng ra nhân viên không có một chỗ trả lời ba câu: hôm nay ai đến, ai đi; phòng nào cần dọn; khách nước ngoài nào chưa khai báo tạm trú. Giờ booking đêm đã nhập hết vào admin (spec 0004), nên trả lời được từ dữ liệu thật.

## Giải pháp

Màn đầu tiên của admin đổi thành **Hôm nay**. Mặc định là ngày hôm nay theo giờ Việt Nam, có nút xem ngày mai.

- **Khách đến**: booking có `check_in` = ngày đó và đang giữ phòng (chờ trả tiền còn hạn, đã xác nhận, đã nhận phòng); booking đã xác nhận mà quá ngày nhận phòng chưa thấy khách (cờ "Chưa đến"); hợp đồng tháng có `start_date` = ngày đó.
- **Khách đi**: booking có `check_out` = ngày đó và đã xác nhận hoặc đang ở; booking trả phòng sớm hiện vào đúng ngày khách đi; khách đang ở quá ngày trả phòng (cờ "Quá hạn trả phòng"); hợp đồng tháng có `end_date` = ngày đó (ngày cuối hợp đồng, ngày cần kiểm phòng và trả cọc).
- **Hợp đồng tháng sắp hết**: hết hạn trong 30 ngày tới, kèm cờ còn thiếu giấy tờ (thay phần này của màn cũ).
- **Phòng**: mọi phòng của org, mỗi phòng có cờ dọn phòng `clean` / `dirty` và ai đang ở (booking đang ở, hợp đồng còn hạn, hoặc đang khoá).
- **Cần khai báo tạm trú**: khách đang ở, khách đã xác nhận đến trong ngày, và khách trả phòng trong ngày mà chưa khai báo, nếu quốc tịch không phải Việt Nam **hoặc chưa ghi quốc tịch** (để nhân viên không bỏ sót khách đặt qua web). Khách đến sớm nhất lên đầu. Hợp đồng: quốc tịch không phải Việt Nam và `residence_status` khác `registered`.

Nhân viên sửa được ngay trên bảng: đánh dấu phòng cần dọn / đã dọn, ghi quốc tịch cho booking, đánh dấu đã khai báo tạm trú, bấm nhận phòng / trả phòng. Nhận / trả phòng chỉ hiện khi đang xem hôm nay; trả phòng phải bấm hai lần. Khách đến mà phòng chưa dọn có cờ "Phòng chưa dọn". Có nút xem hôm qua, ngày mai và tải lại.

Trả phòng (check-out) tự chuyển phòng sang **cần dọn**.

## Chọn mặc định (chưa hỏi chủ nhà)

- Cờ dọn phòng gắn với **phòng** (bảng `rooms`), vì booking giữ phòng. Một căn hộ có hợp đồng tháng thì mọi phòng của căn đó coi như đang ở.
- Booking web không hỏi quốc tịch, nên quốc tịch booking để trống cho tới khi nhân viên ghi. Trống nghĩa là "chưa biết", bảng nhắc ghi quốc tịch cho khách đến trong ngày.
- "Việt Nam" nhận các cách viết: Việt Nam, Viet Nam, Vietnam, VN, VNM, Việt, Vietnamese, Người Việt (không phân biệt hoa thường, dấu, dấu cách thừa). Ô quốc tịch gợi ý sẵn các nước hay gặp nhưng vẫn gõ tự do.
- Hợp đồng tháng: ngày đi là `end_date`, không phải ngày hôm sau.
- Khai báo tạm trú của hợp đồng vẫn dùng `residence_status` sẵn có (sửa qua API hợp đồng).

## API

- `GET /api/v1/orgs/:org_id/today?date=YYYY-MM-DD` — quyền `booking:read`. `date` bỏ trống là hôm nay giờ Việt Nam.
- `PATCH /api/v1/rooms/:room_id/housekeeping` `{ housekeeping: "clean" | "dirty" }` — quyền `booking:write` trong org của phòng.
- `PATCH /api/v1/bookings/:booking_id/guest` `{ guest_nationality?: string | null, residence_registered?: boolean }` — quyền `booking:write`.
- Booking nhân viên nhập (`POST /orgs/:org_id/bookings`) nhận thêm `guest_nationality` (tuỳ chọn).

## Dữ liệu (migration 003)

- `rooms.housekeeping VARCHAR(16) NOT NULL DEFAULT 'clean'` (check `clean`/`dirty`), `rooms.housekeeping_updated_at TIMESTAMPTZ`.
- `bookings.guest_nationality VARCHAR(120)` (null = chưa biết), `bookings.residence_registered_at TIMESTAMPTZ`.

Không dùng enum Postgres để sau này thêm trạng thái không phải đổi kiểu.

## Ngoài phạm vi

- Lịch sử ai dọn, giờ dọn chi tiết, giao việc cho từng người.
- Tự động khai báo tạm trú với công an (không có API công khai; nhân viên vẫn khai trên cổng dịch vụ công).
- Tự đánh dấu cần dọn khi hợp đồng tháng hết hạn.
- Ghi lại ai đánh dấu đã khai báo tạm trú (chưa có nhật ký thao tác cho bảng này).
- Ẩn cờ "Chưa nhận tiền" với booking qua sàn đã thu hộ (chưa biết sàn nào thu hộ).
- Nút thêm khách vãng lai riêng trên bảng (đã có nút "Thêm Booking" ở đầu trang).

## Kiểm thử

- Đến/đi đúng ngày, bỏ booking đã huỷ, hết hạn giữ chỗ, ngày khác; hợp đồng đến/đi đúng `start_date`/`end_date`.
- Trả phòng chuyển phòng sang cần dọn; nhân viên đánh dấu đã dọn.
- Khách nước ngoài chưa khai báo hiện trong danh sách; đánh dấu đã khai thì biến mất; khách Việt và khách chưa ghi quốc tịch không hiện.
- Quyền: người ngoài org bị 403/404; tài khoản chỉ đọc không sửa được cờ.
- Ngày sai định dạng trả 422.
