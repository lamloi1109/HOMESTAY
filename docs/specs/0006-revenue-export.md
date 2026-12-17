# 0006 — Xuất doanh thu theo tháng ra CSV

## Vấn đề

Chủ nhà cần số doanh thu từng tháng để đối chiếu và gửi kế toán. Hiện chỉ có `GET /orgs/:org_id/revenue` trả một con số tổng từ đầu, không chia theo tháng, không tách thuê đêm với thuê tháng, không xuất được ra file.

## Giải pháp

Màn **Doanh thu** trong admin (chỉ hiện với tài khoản có quyền `revenue:read`): chọn tháng, xem hai tổng và tải file CSV mở được bằng Excel.

- **Thuê theo đêm (đã thu)**: mỗi bút toán `room_revenue` của sổ cái ghi trong tháng (theo giờ Việt Nam), kèm mã booking, phòng, khách, ngày ở, số đêm, nguồn đặt, cách thu và ngày ghi. Đây là tiền đã ghi nhận khi nhân viên bấm "Đã nhận tiền" (và các khoản ghi bù của migration 002). Thanh toán online hiện chưa ghi vào sổ cái, nên chưa có trong báo cáo. Số tiền là có trừ nợ (credit − debit), để sau này hoàn tiền tự trừ ra.
- **Thuê theo tháng (tạm tính)**: hệ thống chưa ghi tiền thuê tháng đã thu, nên phần này **tính theo hợp đồng**: mỗi hợp đồng có ngày nằm trong tháng, số ngày ở trong tháng, giá thuê tháng và số tiền tạm tính theo **tháng hợp đồng**: mỗi tháng hợp đồng (ví dụ 15/1 – 14/2) đúng bằng một tháng tiền thuê, chia đều cho các ngày của chính tháng hợp đồng đó; tháng lịch lấy phần ngày rơi vào nó, làm tròn tới đồng. Nhờ vậy cộng các tháng lại luôn khớp hợp đồng, kể cả hợp đồng không bắt đầu ngày 1. File ghi rõ đây là số tạm tính, không phải tiền đã thu.

## Chọn mặc định (chưa hỏi chủ nhà)

- Tháng tính theo ngày ghi sổ (ngày nhận tiền), không theo ngày khách ở. Kế toán tiền mặt đối chiếu theo ngày nhận tiền.
- Tháng hợp đồng cuối bị cắt ngắn (hợp đồng kết thúc giữa kỳ) tính theo tỷ lệ ngày của kỳ đó.
- Màn hình không cộng chung hai số: một bên là tiền đã thu, một bên là số tạm tính.
- CSV là **một bảng phẳng** (lọc, pivot được), cột "Trạng thái" ghi Đã thu / Tạm tính, sau đó là dòng tổng và ghi chú. UTF-8 có BOM, dấu phẩy, dòng CRLF, ngày dạng `YYYY-MM-DD` (Excel/Sheets đọc là ngày ở mọi cài đặt vùng). Ô chữ bắt đầu bằng `=`, `+`, `-`, `@`, khoảng trắng hoặc các dấu full-width tương ứng được thêm `'` để bảng tính không chạy như công thức; dấu `'` này hiện ra khi mở file.
- Rủi ro đã biết: Excel trên máy cài vùng Việt Nam có thể dùng `;` làm dấu phân cách, khi đó mở bằng Data → From Text/CSV. Nếu chủ nhà gặp lỗi này thì làm tiếp bản .xlsx.

## API

- `GET /api/v1/orgs/:org_id/revenue/monthly?month=YYYY-MM` — quyền `revenue:read`. Trả JSON `{org_id, month, currency, nightly: {total, rows}, monthly: {total, rows}}`.
- `GET /api/v1/orgs/:org_id/revenue/monthly.csv?month=YYYY-MM` — cùng dữ liệu, `text/csv`, tên file `doanh-thu-YYYY-MM.csv`.

## Ngoài phạm vi

- Ghi nhận tiền thuê tháng đã thu (cần thêm bảng thanh toán hợp đồng).
- Hoàn tiền, chi phí, thuế.
- Xuất Excel (.xlsx).

## Kiểm thử

- Bút toán trong tháng vào đúng tháng theo giờ Việt Nam (23:30 ngày cuối tháng giờ VN là tháng đó, dù UTC còn ngày khác).
- Booking chưa thu tiền không có trong file.
- Hợp đồng nằm một phần trong tháng được chia theo ngày; hợp đồng ngoài tháng không có.
- Hợp đồng một năm bắt đầu ngày 15 cộng 13 tháng lịch ra đúng 12 tháng tiền; hợp đồng bắt đầu ngày 31; tháng 2 năm nhuận; hợp đồng một ngày.
- CSV có BOM, tiêu đề, dòng tổng; ô có thể chạy như công thức bị chặn, số vẫn là số.
- Nhân viên (cả route CSV) và chủ org khác bị 403, không đăng nhập 401; tháng sai định dạng (kể cả `0000-01`) 422; tháng trống trả về rỗng.
