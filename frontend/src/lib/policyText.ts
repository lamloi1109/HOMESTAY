import type { LanguageCode } from "@/context/LanguageContext";

/**
 * Nội dung trang /policies. Chủ nhà điền phần `body` của từng mục, đủ 4 thứ tiếng.
 * Mục nào còn `null` thì khách thấy dòng "đang cập nhật", và trang không được Google lập chỉ mục
 * cho tới khi mọi mục đều có nội dung. Đừng điền điều khoản chưa được chủ nhà chốt.
 */
export type PolicyLanguage = LanguageCode;
export const POLICY_LANGUAGES: PolicyLanguage[] = ["vi", "en", "cn", "tw"];

export interface PolicySection {
  id: string;
  title: Record<PolicyLanguage, string>;
  /** Mỗi phần tử là một đoạn văn. `null` = chưa điền. */
  body: Record<PolicyLanguage, string[] | null>;
}

const empty = (): Record<PolicyLanguage, null> => ({ vi: null, en: null, cn: null, tw: null });

export const POLICY_SECTIONS: PolicySection[] = [
  {
    id: "booking",
    title: { vi: "Đặt phòng và giữ phòng", en: "Booking and Room Holds", cn: "预订与保留房间", tw: "訂房與保留房間" },
    body: empty(),
  },
  {
    id: "payment",
    title: { vi: "Thanh toán", en: "Payment", cn: "付款方式", tw: "付款方式" },
    body: empty(),
  },
  {
    id: "deposit",
    title: { vi: "Đặt cọc", en: "Deposits", cn: "押金", tw: "押金" },
    body: empty(),
  },
  {
    id: "cancellation",
    title: { vi: "Hủy phòng", en: "Cancellations", cn: "取消预订", tw: "取消訂房" },
    body: empty(),
  },
  {
    id: "checkin",
    title: { vi: "Nhận và trả phòng", en: "Check-in and Check-out", cn: "入住与退房", tw: "入住與退房" },
    body: empty(),
  },
  {
    id: "privacy",
    title: { vi: "Thông tin cá nhân của khách", en: "Your Personal Information", cn: "个人信息", tw: "個人資料" },
    body: empty(),
  },
];

export const POLICY_TEXT: Record<PolicyLanguage, {
  title: string;
  intro: string;
  contents: string;
  pending: string;
  contact: string;
  houseRules: string;
  footerLink: string;
}> = {
  vi: {
    title: "Chính sách",
    intro: "Các điều khoản áp dụng khi bạn đặt phòng tại Gao Ji House.",
    contents: "Mục lục",
    pending: "Nội dung mục này đang được cập nhật. Bạn có thể hỏi trực tiếp quản lý qua Zalo hoặc WeChat.",
    contact: "Có câu hỏi? Nhắn Zalo 088 923 7833 hoặc WeChat HZM81MS.",
    houseRules: "Nội quy căn hộ và biểu phí nằm ở mục Câu hỏi thường gặp trên trang chủ.",
    footerLink: "Chính sách",
  },
  en: {
    title: "Policies",
    intro: "The terms that apply when you book with Gao Ji House.",
    contents: "Contents",
    pending: "This section is being updated. In the meantime, ask us directly on Zalo or WeChat.",
    contact: "Questions? Message us on Zalo at 088 923 7833 or on WeChat at HZM81MS.",
    houseRules: "House rules and charges are in the FAQ on the home page.",
    footerLink: "Policies",
  },
  cn: {
    title: "政策条款",
    intro: "在 Gao Ji House 预订时适用的条款。",
    contents: "目录",
    pending: "本节内容正在更新中，如有疑问，可通过 Zalo 或微信直接咨询管家。",
    contact: "如有疑问，请通过 Zalo（088 923 7833）或微信（HZM81MS）联系我们。",
    houseRules: "公寓规定与赔偿费用请见首页的常见问题。",
    footerLink: "政策条款",
  },
  tw: {
    title: "政策條款",
    intro: "在 Gao Ji House 訂房時適用的條款。",
    contents: "目錄",
    pending: "本節內容正在更新中，如有疑問，可透過 Zalo 或微信直接詢問管家。",
    contact: "如有疑問，請透過 Zalo（088 923 7833）或微信（HZM81MS）與我們聯絡。",
    houseRules: "公寓規定與賠償費用請見首頁的常見問題。",
    footerLink: "政策條款",
  },
};

/** Chỉ đúng khi mọi mục đã có nội dung ở cả 4 thứ tiếng. Dùng để bật lập chỉ mục và sitemap. */
export function policiesComplete(sections: PolicySection[] = POLICY_SECTIONS): boolean {
  return sections.every((section) =>
    POLICY_LANGUAGES.every((lang) => {
      const body = section.body[lang];
      return Array.isArray(body) && body.length > 0 && body.every((p) => p.trim().length > 0);
    }),
  );
}
