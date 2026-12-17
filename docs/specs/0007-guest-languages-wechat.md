# 0007: Form hỏi phòng và trang thanh toán theo ngôn ngữ của khách, thêm WeChat

## Vấn đề

Web mặc định tiếng Trung giản thể và có nút đổi 4 thứ tiếng (vi, en, cn, tw). Nhưng form hỏi phòng, trang đặt phòng / thanh toán và trang tra cứu chỉ có tiếng Việt. Khách Trung Quốc thường chỉ có WeChat, còn form lại bắt buộc số điện thoại.

## Giải pháp

- Form hỏi phòng, trang đặt phòng, khối thanh toán, đồng hồ giữ phòng và trang tra cứu đọc ngôn ngữ khách đã chọn trên web (vi, en, cn, tw).
- Form có ô **WeChat ID**. Khách điền số điện thoại hoặc WeChat, ít nhất một ô. Máy chủ kiểm tra cùng luật đó.
- Mỗi yêu cầu lưu ngôn ngữ khách đã dùng. Admin và tin Telegram hiện WeChat và ngôn ngữ trang web khách dùng để nhân viên trả lời đúng tiếng.
- Trang thanh toán thêm một dòng cho khách không có tài khoản ngân hàng Việt Nam: nhắn WeChat của Gao Ji House (HZM81MS, đã có ở chân trang) kèm mã đặt phòng.

## Chọn mặc định (chưa hỏi chủ nhà)

- Thời hạn thuê vẫn gửi lên bằng chữ tiếng Việt như trước, để nhân viên đọc. Chỉ chữ hiển thị đổi theo ngôn ngữ.
- Lời dịch do Claude viết. Nên nhờ người nói tiếng Trung đọc lại trước khi chạy thật.
- Màn hình "đã gửi" ghi quản lý sẽ liên hệ qua WeChat nếu khách viết tiếng Trung và có WeChat, hoặc nếu khách chỉ để WeChat. Các trường hợp khác ghi Zalo nếu là số Việt Nam, còn số nước ngoài thì ghi điện thoại. Nút trả lời trong admin theo cùng luật: chép WeChat ID, mở Zalo, hoặc gọi số quốc tế.
- Không làm thanh toán qua WeChat Pay hay Alipay. Khách không có ngân hàng Việt Nam được hướng dẫn qua WeChat.

## Kiểm thử

- Chỉ có WeChat: lưu được, phone trống, có ngôn ngữ; tin Telegram có WeChat và ngôn ngữ.
- Chỉ có số điện thoại: như cũ, Zalo lấy theo số điện thoại.
- Không có cả hai, số điện thoại quá ngắn, hoặc ngôn ngữ lạ: 422.
- Nhân viên tìm được yêu cầu theo WeChat ID.
- Bộ chữ của 4 ngôn ngữ có đủ các dòng như nhau.
