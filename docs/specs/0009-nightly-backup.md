# 0009 Sao lưu database mỗi đêm

## Vấn đề

Booking, tiền đã nhận, hợp đồng thuê tháng và giấy tờ tạm trú chỉ nằm trong một database. Database hỏng hoặc bị xoá nhầm là mất hết, và chưa ai từng thử khôi phục.

## Làm gì

- `backend/scripts/backup/backup.sh`: `pg_dump` định dạng custom, kèm file đếm số dòng từng bảng lấy trong cùng snapshot.
- `restore-check.sh`: khôi phục vào database trống rồi so số dòng. Từ chối database đã có bảng, và từ chối khi trùng `DATABASE_URL`.
- `upload.sh`: mã hoá AES-256 bằng gpg cả file sao lưu và file đếm dòng, rồi tải lên R2. Không có mật khẩu thì không tải.
- Workflow `Nightly backup`: 02:00 giờ Việt Nam, sao lưu, khôi phục thử, rồi mới mã hoá và tải lên. Chưa có secret thì bỏ qua, không báo lỗi.
- CI chạy `test-roundtrip.sh` ở mọi PR: sao lưu dữ liệu demo, khôi phục, kiểm tra số dòng, kiểm tra hai trường hợp bị từ chối, và mã hoá rồi giải mã ra đúng file.

## Mặc định đã chọn

- Giữ 30 ngày, bằng lifecycle rule của R2, không để script tự xoá.
- Bucket riêng cho sao lưu, tài khoản Postgres chỉ đọc.
- Báo lỗi bằng email mặc định của GitHub Actions (gửi cho người sửa lịch chạy gần nhất), chưa gửi Telegram.
- Lịch chỉ chạy sau khi merge vào `main`.

## Chưa làm

- Sao lưu theo từng giờ hoặc point-in-time recovery: cần gói database có hỗ trợ.
- Ảnh trên R2 không nằm trong bản sao lưu này.
