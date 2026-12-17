# 0008 Trang chính sách 4 thứ tiếng (khung)

## Vấn đề

Khách nước ngoài hỏi về giữ phòng, cọc, hủy và hoàn tiền, nhưng web chưa có trang nào ghi các điều này. Nội quy căn hộ và biểu phí đã có ở mục Câu hỏi thường gặp trên trang chủ.

## Làm gì

- Trang `/policies` với 6 mục: đặt phòng và giữ phòng, thanh toán, đặt cọc, hủy phòng, nhận và trả phòng, thông tin cá nhân.
- Tiêu đề mục và câu chữ chung có đủ tiếng Việt, Anh, Trung giản thể, Trung phồn thể, theo ngôn ngữ khách chọn trên web.
- **Không có điều khoản nào được viết sẵn.** Mục nào chưa điền thì khách thấy dòng "đang cập nhật, hỏi quản lý qua Zalo hoặc WeChat".
- Mục nhận và trả phòng dẫn về nội quy ở `/#faq`, để không có hai bản nội quy lệch nhau.
- Footer có link "Chính sách".
- Khi còn mục chưa điền: trang có `noindex` và không có trong sitemap. Điền đủ 6 mục ở cả 4 thứ tiếng thì hai việc này tự bật.

## Chủ nhà cần điền

Sửa `frontend/src/lib/policyText.ts`, phần `body` của từng mục, mỗi phần tử là một đoạn văn:

1. **Đặt phòng và giữ phòng:** giữ phòng bao lâu, hết hạn thì sao.
2. **Thanh toán:** chuyển khoản VietQR, khách không có ngân hàng Việt Nam thì trả cách nào, có xuất hóa đơn không.
3. **Đặt cọc:** có cọc không, cọc bao nhiêu, khi nào trả lại, trừ cọc trong trường hợp nào.
4. **Hủy phòng:** có được hủy không, có hoàn tiền không và hoàn bao nhiêu. Lưu ý hiện admin chưa có chức năng hoàn tiền, booking đã nhận tiền không hủy được (xem spec 0004).
5. **Nhận và trả phòng:** giờ nhận, trả, giấy tờ, đăng ký tạm trú.
6. **Thông tin cá nhân:** thu những gì (tên, điện thoại, WeChat, email, giấy tờ tạm trú), dùng làm gì, giữ bao lâu, ai được xem.

Nên nhờ người am hiểu luật xem lại mục 4 và 6 trước khi đăng.
