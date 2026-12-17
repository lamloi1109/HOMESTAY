/**
 * Lời trên form hỏi phòng và trang đặt phòng / thanh toán, theo 4 ngôn ngữ của web
 * (vi, en, cn = giản thể, tw = phồn thể). Giá trị gửi lên máy chủ (thời hạn thuê...) giữ tiếng Việt
 * để nhân viên đọc; chỉ chữ hiển thị đổi theo ngôn ngữ.
 */
export type GuestLanguage = "vi" | "en" | "cn" | "tw";

export const BUSINESS_WECHAT = "HZM81MS";

const inquiryVi = {
  eyebrow: "Gao Ji House · Dịch Vụ Khách Hàng",
  title: "Đặt Phòng / Hỏi Giá",
  sentTitle: "Đã Gửi Yêu Cầu",
  close: "Đóng",
  name: "Họ Và Tên *",
  namePlaceholder: "Nguyễn Văn A",
  phone: "Số Điện Thoại / Zalo",
  phonePlaceholder: "0901 234 567",
  wechat: "WeChat ID",
  wechatPlaceholder: "Ví dụ: chenwei_88",
  contactHint: "Điền số điện thoại hoặc WeChat (ít nhất một).",
  unit: "Căn Hộ Quan Tâm",
  unitAny: "Tư vấn chọn căn phù hợp",
  term: "Thời Hạn Thuê",
  terms: ["Thuê Theo Đêm (1-6 đêm)", "Thuê Theo Tuần (1-3 tuần)", "Thuê Ngắn Hạn (1 - 3 tháng)", "Thuê Dài Hạn (>= 6 tháng)"],
  checkin: "Ngày Dự Kiến Nhận Phòng",
  guests: "Số Lượng Khách",
  guestOptions: ["1 Khách", "2 Khách", "3 - 4 Khách", "5 - 6 Khách"],
  email: "Email (Không Bắt Buộc)",
  note: "Ghi Chú Hoặc Yêu Cầu Đặc Biệt",
  notePlaceholder: "Yêu cầu xuất hóa đơn VAT, đón sân bay, tầng cao view sông...",
  privacy: "Thông tin của bạn được bảo mật theo quy định bảo vệ dữ liệu cá nhân. Quản lý căn hộ sẽ liên hệ trong 2 giờ làm việc.",
  submit: "Gửi Yêu Cầu Tư Vấn",
  sending: "Đang Gửi...",
  chatZalo: "Nhắn Zalo Ngay",
  needName: "Vui lòng điền họ tên.",
  needContact: "Vui lòng điền số điện thoại hoặc WeChat để chúng tôi liên hệ lại.",
  shortPhone: "Số điện thoại cần ít nhất 8 chữ số.",
  needWechatOrPhone: "Số điện thoại chưa đúng. Kiểm tra lại, hoặc chỉ để WeChat.",
  tooMany: "Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút hoặc nhắn Zalo/WeChat.",
  failed: "Không gửi được yêu cầu, vui lòng thử lại hoặc nhắn Zalo/WeChat.",
  sentOk: "Tiếp nhận thành công!",
  sentBody: (via: string) => `Cảm ơn bạn. Quản lý Gao Ji House sẽ liên hệ qua ${via} trong vòng 2 giờ (trong giờ làm việc).`,
  via: { wechat: "WeChat", zalo: "Zalo", phone: "điện thoại" },
  code: "Mã Tra Cứu Yêu Cầu",
  closeWindow: "Đóng Cửa Sổ",
};
type InquiryText = typeof inquiryVi;

export const INQUIRY_TEXT: Record<GuestLanguage, InquiryText> = {
  vi: inquiryVi,
  en: {
    eyebrow: "Gao Ji House · Guest Services",
    title: "Book or Get a Quote",
    sentTitle: "Request Sent",
    close: "Close",
    name: "Full Name *",
    namePlaceholder: "Jane Smith",
    phone: "Phone / Zalo",
    phonePlaceholder: "+84 901 234 567",
    wechat: "WeChat ID",
    wechatPlaceholder: "e.g. chenwei_88",
    contactHint: "Leave a phone number or a WeChat ID (at least one).",
    unit: "Apartment",
    unitAny: "Help me choose",
    term: "Length of Stay",
    terms: ["Nightly (1-6 nights)", "Weekly (1-3 weeks)", "Short term (1-3 months)", "Long term (6 months or more)"],
    checkin: "Planned Check-in Date",
    guests: "Guests",
    guestOptions: ["1 guest", "2 guests", "3 - 4 guests", "5 - 6 guests"],
    email: "Email (Optional)",
    note: "Notes or Special Requests",
    notePlaceholder: "VAT invoice, airport pick-up, high floor with river view...",
    privacy: "Your details are kept private under Vietnam's personal data rules. Our manager will reply within 2 hours during working hours.",
    submit: "Send Request",
    sending: "Sending...",
    chatZalo: "Chat On Zalo",
    needName: "Please enter your name.",
    needContact: "Please leave a phone number or a WeChat ID so we can reply.",
    shortPhone: "The phone number needs at least 8 digits.",
    needWechatOrPhone: "That phone number doesn't look right. Check it, or leave only your WeChat ID.",
    tooMany: "Too many requests. Please try again in a few minutes, or message us on Zalo/WeChat.",
    failed: "We couldn't send your request. Please try again, or message us on Zalo/WeChat.",
    sentOk: "Request received!",
    sentBody: (via: string) => `Thank you. A Gao Ji House manager will contact you via ${via} within 2 hours during working hours.`,
    via: { wechat: "WeChat", zalo: "Zalo", phone: "phone" },
    code: "Request Reference",
    closeWindow: "Close",
  },
  cn: {
    eyebrow: "Gao Ji House · 客户服务",
    title: "预订 / 询价",
    sentTitle: "已提交",
    close: "关闭",
    name: "姓名 *",
    namePlaceholder: "张伟",
    phone: "电话 / Zalo",
    phonePlaceholder: "+86 138 0000 0000",
    wechat: "微信号",
    wechatPlaceholder: "例如：chenwei_88",
    contactHint: "请留下电话或微信号（至少一项）。",
    unit: "意向房源",
    unitAny: "请帮我推荐",
    term: "租期",
    terms: ["按晚（1-6 晚）", "按周（1-3 周）", "短租（1-3 个月）", "长租（6 个月及以上）"],
    checkin: "预计入住日期",
    guests: "入住人数",
    guestOptions: ["1 人", "2 人", "3 - 4 人", "5 - 6 人"],
    email: "邮箱（选填）",
    note: "备注或特殊需求",
    notePlaceholder: "开具发票、接机、高楼层河景……",
    privacy: "您的信息将按照越南个人数据保护规定保密。管家会在工作时间内 2 小时内联系您。",
    submit: "提交咨询",
    sending: "提交中……",
    chatZalo: "Zalo 联系",
    needName: "请填写姓名。",
    needContact: "请留下电话或微信号，方便我们联系您。",
    shortPhone: "电话号码至少 8 位数字。",
    needWechatOrPhone: "电话号码似乎有误，请检查，或只填写微信号。",
    tooMany: "提交次数过多，请几分钟后再试，或通过 Zalo / 微信联系我们。",
    failed: "提交失败，请重试，或通过 Zalo / 微信联系我们。",
    sentOk: "提交成功！",
    sentBody: (via: string) => `谢谢！Gao Ji House 管家将在工作时间内 2 小时内通过${via}联系您。`,
    via: { wechat: "微信", zalo: "Zalo", phone: "电话" },
    code: "咨询编号",
    closeWindow: "关闭",
  },
  tw: {
    eyebrow: "Gao Ji House · 客戶服務",
    title: "預訂 / 詢價",
    sentTitle: "已送出",
    close: "關閉",
    name: "姓名 *",
    namePlaceholder: "陳小明",
    phone: "電話 / Zalo",
    phonePlaceholder: "+886 912 345 678",
    wechat: "微信 ID",
    wechatPlaceholder: "例如：chenwei_88",
    contactHint: "請留下電話或微信 ID（至少一項）。",
    unit: "想詢問的房型",
    unitAny: "請幫我推薦",
    term: "租期",
    terms: ["按晚（1-6 晚）", "按週（1-3 週）", "短租（1-3 個月）", "長租（6 個月以上）"],
    checkin: "預計入住日期",
    guests: "入住人數",
    guestOptions: ["1 人", "2 人", "3 - 4 人", "5 - 6 人"],
    email: "電子郵件（選填）",
    note: "備註或特殊需求",
    notePlaceholder: "開立發票、接機、高樓層河景……",
    privacy: "您的資料將依越南個人資料保護規定保密。管家會在上班時間 2 小時內與您聯繫。",
    submit: "送出諮詢",
    sending: "送出中……",
    chatZalo: "Zalo 聯絡",
    needName: "請填寫姓名。",
    needContact: "請留下電話或微信 ID，方便我們聯繫您。",
    shortPhone: "電話號碼至少 8 位數字。",
    needWechatOrPhone: "電話號碼似乎有誤，請檢查，或只填寫微信 ID。",
    tooMany: "送出次數過多，請幾分鐘後再試，或透過 Zalo / 微信聯絡我們。",
    failed: "送出失敗，請重試，或透過 Zalo / 微信聯絡我們。",
    sentOk: "送出成功！",
    sentBody: (via: string) => `謝謝！Gao Ji House 管家將在上班時間 2 小時內透過${via}與您聯繫。`,
    via: { wechat: "微信", zalo: "Zalo", phone: "電話" },
    code: "諮詢編號",
    closeWindow: "關閉",
  },
};

/** Giá trị thời hạn thuê gửi lên máy chủ (nhân viên đọc tiếng Việt), cùng thứ tự với `terms`. */
export const RENTAL_TERM_VALUES = ["Theo Đêm", "Theo Tuần", "1-3 Tháng", "Dài Hạn >= 6 Tháng"];
export const GUEST_COUNT_VALUES = ["1", "2", "4", "6"];

export interface InquiryContact { phone: string; wechat: string }
export type InquiryProblem = "needName" | "needContact" | "shortPhone" | null;

/** Số chữ số trong số điện thoại (bỏ khoảng trắng, dấu +, gạch ngang). Máy chủ đếm cùng cách. */
export const phoneDigits = (phone: string) => phone.replace(/\D/g, "");

/** Kiểm tra trước khi gửi: cần tên, và số điện thoại hoặc WeChat. Khớp luật của máy chủ. */
export function inquiryProblem(name: string, contact: InquiryContact): InquiryProblem {
  if (!name.trim()) return "needName";
  const phone = contact.phone.trim();
  if (!phone && !contact.wechat.trim()) return "needContact";
  if (phone && phoneDigits(phone).length < 8) return "shortPhone";
  return null;
}

/** Số Việt Nam (0xxxxxxxxx, 84xxxxxxxxx, +84…) mới dùng được Zalo. */
export const isVietnamPhone = (phone: string) => /^(0\d{9}|84\d{9})$/.test(phoneDigits(phone));

export type ReplyRoute = "wechat" | "zalo" | "phone";

/**
 * Kênh quản lý dùng để trả lời. Một luật chung cho màn hình "đã gửi" của khách và nút trả lời
 * trong admin, để lời hứa với khách khớp việc nhân viên làm.
 */
export function replyRoute(contact: { phone?: string | null; wechat?: string | null; language?: string | null }): ReplyRoute | null {
  const phone = (contact.phone ?? "").trim();
  const wechat = (contact.wechat ?? "").trim();
  const chinese = contact.language === "cn" || contact.language === "tw";
  if (wechat && (chinese || !phone)) return "wechat";
  if (phone) return isVietnamPhone(phone) ? "zalo" : "phone";
  return null;
}

/** Câu "liên hệ qua …" trên màn hình đã gửi. */
export function replyChannel(contact: InquiryContact, lang: GuestLanguage): string {
  const route = replyRoute({ ...contact, language: lang }) ?? "phone";
  const value = route === "wechat" ? contact.wechat.trim() : contact.phone.trim();
  const label = INQUIRY_TEXT[lang].via[route];
  return lang === "cn" || lang === "tw" ? `${label}（${value}）` : `${label} (${value})`;
}

const bookingVi = {
  code: "Mã đặt phòng",
  offline: "Chưa kết nối được máy chủ. Vui lòng tải lại trang sau ít phút.",
  status: {
    pending: "Đang giữ phòng", confirmed: "Đã xác nhận", checked_in: "Đã nhận phòng",
    checked_out: "Đã trả phòng", cancelled: "Đã hủy", expired: "Hết hạn giữ phòng",
  },
  place: "Chỗ ở",
  dates: "Nhận – trả phòng",
  guests: "Số khách",
  booker: "Khách đặt",
  total: "Tổng tiền",
  holding: "Phòng đang được giữ cho bạn. Sau khi chủ nhà xác nhận đã nhận tiền, trang này sẽ chuyển sang \"Đã xác nhận\". Chủ nhà sẽ liên hệ qua email ",
  holdingAfter: ".",
  expiredBefore: "Thời gian giữ phòng đã hết. Bạn có thể ",
  expiredLink: "đặt lại phòng này",
  expiredAfter: " nếu vẫn còn trống.",
  more: "← Tiếp tục khám phá chỗ ở",
  holdLeft: "Giữ phòng còn",
  payTitle: "Chuyển khoản để xác nhận đặt phòng",
  accountNo: "Số tài khoản",
  accountName: "Chủ tài khoản",
  amount: "Số tiền",
  transferNote: "Nội dung chuyển khoản",
  qrAlt: (amount: string, note: string) => `Mã VietQR chuyển ${amount}, nội dung ${note}`,
  qrHelp: "Quét mã bằng ứng dụng ngân hàng Việt Nam, giữ nguyên số tiền và nội dung là mã đặt phòng. Chủ nhà xác nhận ngay khi thấy tiền về.",
  contactBefore: "Liên hệ chủ nhà qua ",
  contactOr: " hoặc gọi ",
  contactAfter: " kèm mã đặt phòng để nhận thông tin chuyển khoản.",
  noVnBank: (wechat: string) => `Không có tài khoản ngân hàng Việt Nam? Nhắn WeChat ${wechat} kèm mã đặt phòng để được hướng dẫn thanh toán.`,
  lookupTitle: "Tra cứu đặt phòng",
  lookupHelp: "Nhập mã đặt phòng trong email xác nhận (dạng ",
  lookupAfter: ").",
  lookupButton: "Tra cứu",
  lookupLabel: "Mã đặt phòng",
};
type BookingText = typeof bookingVi;

export const BOOKING_TEXT: Record<GuestLanguage, BookingText> = {
  vi: bookingVi,
  en: {
    code: "Booking code",
    offline: "We can't reach the server right now. Please reload the page in a few minutes.",
    status: {
      pending: "Room on hold", confirmed: "Confirmed", checked_in: "Checked in",
      checked_out: "Checked out", cancelled: "Cancelled", expired: "Hold expired",
    },
    place: "Property",
    dates: "Check-in – check-out",
    guests: "Guests",
    booker: "Booked by",
    total: "Total",
    holding: "The room is on hold for you. Once the host confirms your payment, this page changes to \"Confirmed\". The host will contact you by email at ",
    holdingAfter: ".",
    expiredBefore: "The hold has expired. You can ",
    expiredLink: "book this room again",
    expiredAfter: " if it is still available.",
    more: "← Keep browsing stays",
    holdLeft: "Hold ends in",
    payTitle: "Pay by bank transfer to confirm",
    accountNo: "Account number",
    accountName: "Account holder",
    amount: "Amount",
    transferNote: "Payment reference",
    qrAlt: (amount: string, note: string) => `VietQR code to transfer ${amount}, reference ${note}`,
    qrHelp: "Scan with a Vietnamese banking app and keep the amount and the reference (your booking code) as they are. The host confirms as soon as the money arrives.",
    contactBefore: "Contact the host on ",
    contactOr: " or call ",
    contactAfter: " with your booking code to get the transfer details.",
    noVnBank: (wechat: string) => `No Vietnamese bank account? Message us on WeChat ${wechat} with your booking code and we will help you pay.`,
    lookupTitle: "Find your booking",
    lookupHelp: "Enter the booking code from your confirmation email (like ",
    lookupAfter: ").",
    lookupButton: "Look up",
    lookupLabel: "Booking code",
  },
  cn: {
    code: "预订编号",
    offline: "暂时无法连接服务器，请几分钟后刷新页面。",
    status: {
      pending: "房间保留中", confirmed: "已确认", checked_in: "已入住",
      checked_out: "已退房", cancelled: "已取消", expired: "保留已到期",
    },
    place: "房源",
    dates: "入住 – 退房",
    guests: "入住人数",
    booker: "预订人",
    total: "总价",
    holding: "房间正在为您保留。管家确认收款后，本页状态将变为“已确认”。如有问题，管家会发邮件至 ",
    holdingAfter: "。",
    expiredBefore: "保留时间已过。如果房间仍可预订，您可以",
    expiredLink: "重新预订",
    expiredAfter: "。",
    more: "← 继续浏览房源",
    holdLeft: "剩余保留时间",
    payTitle: "银行转账以确认预订",
    accountNo: "账号",
    accountName: "户名",
    amount: "金额",
    transferNote: "转账备注",
    qrAlt: (amount: string, note: string) => `VietQR 二维码，转账 ${amount}，备注 ${note}`,
    qrHelp: "请使用越南银行 App 扫码，金额和备注（预订编号）请勿修改。管家看到到账后会立即确认。",
    contactBefore: "请通过 ",
    contactOr: " 或致电 ",
    contactAfter: " 联系管家，并提供预订编号以获取转账信息。",
    noVnBank: (wechat: string) => `没有越南银行账户？请添加微信 ${wechat} 并发送预订编号，我们会协助您付款。`,
    lookupTitle: "查询预订",
    lookupHelp: "请输入确认邮件中的预订编号（格式如 ",
    lookupAfter: "）。",
    lookupButton: "查询",
    lookupLabel: "预订编号",
  },
  tw: {
    code: "訂房編號",
    offline: "暫時無法連線伺服器，請幾分鐘後重新整理頁面。",
    status: {
      pending: "房間保留中", confirmed: "已確認", checked_in: "已入住",
      checked_out: "已退房", cancelled: "已取消", expired: "保留已到期",
    },
    place: "住宿",
    dates: "入住 – 退房",
    guests: "入住人數",
    booker: "預訂人",
    total: "總價",
    holding: "房間正在為您保留。管家確認收款後，本頁狀態將變為「已確認」。如有問題，管家會寄信至 ",
    holdingAfter: "。",
    expiredBefore: "保留時間已過。如果房間仍可預訂，您可以",
    expiredLink: "重新預訂",
    expiredAfter: "。",
    more: "← 繼續瀏覽房源",
    holdLeft: "剩餘保留時間",
    payTitle: "銀行轉帳以確認預訂",
    accountNo: "帳號",
    accountName: "戶名",
    amount: "金額",
    transferNote: "轉帳備註",
    qrAlt: (amount: string, note: string) => `VietQR QR Code，轉帳 ${amount}，備註 ${note}`,
    qrHelp: "請使用越南銀行 App 掃描 QR Code，金額和備註（訂房編號）請勿修改。管家看到入帳後會立即確認。",
    contactBefore: "請透過 ",
    contactOr: " 或致電 ",
    contactAfter: " 聯繫管家，並提供訂房編號以取得轉帳資訊。",
    noVnBank: (wechat: string) => `沒有越南銀行帳戶？請加微信 ${wechat} 並傳送訂房編號，我們會協助您付款。`,
    lookupTitle: "查詢訂房",
    lookupHelp: "請輸入確認信中的訂房編號（格式如 ",
    lookupAfter: "）。",
    lookupButton: "查詢",
    lookupLabel: "訂房編號",
  },
};
