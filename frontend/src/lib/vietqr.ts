/**
 * Thông tin chuyển khoản VietQR cho booking đang giữ phòng.
 * Module thuần (không import "@/..."), để test bằng node --test và smoke test backend dùng chung.
 */

export interface VietQrConfig {
  bankBin?: string;
  accountNo?: string;
  accountName?: string;
}

export interface PayableBooking {
  code: string;
  status: string;
  expires_at: string | null;
  total_amount: string;
}

/** Số liên hệ chủ nhà đang dùng trên site (header, footer, Zalo). */
export const CONTACT_PHONE = "0889 237 833";
export const CONTACT_ZALO_URL = "https://zalo.me/0889237833";

export type PaymentInfo =
  | {
      kind: "qr";
      imageUrl: string;
      bankBin: string;
      accountNo: string;
      accountName: string;
      amount: number;
      note: string;
    }
  | { kind: "contact"; amount: number; note: string };

/** Đọc env theo tên đầy đủ để Next.js thay giá trị lúc build. */
export function vietQrConfigFromEnv(): VietQrConfig {
  return {
    bankBin: process.env.NEXT_PUBLIC_VIETQR_BANK_BIN,
    accountNo: process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NO,
    accountName: process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NAME,
  };
}

/** Quick link ảnh của vietqr.io: số tiền và nội dung chuyển khoản điền sẵn. */
export function vietQrImageUrl(
  config: Required<VietQrConfig>,
  amount: number,
  note: string,
): string {
  const query = new URLSearchParams({
    amount: String(amount),
    addInfo: note,
    accountName: config.accountName,
  });
  return `https://img.vietqr.io/image/${encodeURIComponent(config.bankBin)}-${encodeURIComponent(
    config.accountNo,
  )}-compact2.png?${query.toString()}`;
}

/**
 * Khối thanh toán chỉ hiện khi booking còn đang giữ phòng và chưa hết hạn.
 * Thiếu bất kỳ biến môi trường nào thì trả về hướng dẫn liên hệ thay cho mã QR.
 */
export function paymentInfo(
  booking: PayableBooking,
  config: VietQrConfig,
  now: number = Date.now(),
): PaymentInfo | null {
  if (booking.status !== "pending" || !booking.expires_at) return null;
  if (new Date(booking.expires_at).getTime() <= now) return null;
  const amount = Number(booking.total_amount);
  const note = booking.code;
  const bankBin = config.bankBin?.trim();
  const accountNo = config.accountNo?.trim();
  const accountName = config.accountName?.trim();
  if (!bankBin || !accountNo || !accountName) return { kind: "contact", amount, note };
  return {
    kind: "qr",
    imageUrl: vietQrImageUrl({ bankBin, accountNo, accountName }, amount, note),
    bankBin,
    accountNo,
    accountName,
    amount,
    note,
  };
}
