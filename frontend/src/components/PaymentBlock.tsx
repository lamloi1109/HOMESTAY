import { Landmark, MessageCircle } from "lucide-react";
import { formatVnd } from "@/lib/format";
import {
  CONTACT_PHONE,
  CONTACT_ZALO_URL,
  paymentInfo,
  vietQrConfigFromEnv,
  type PayableBooking,
} from "@/lib/vietqr";

/** Mã VietQR + thông tin chuyển khoản cho booking đang giữ phòng. */
export function PaymentBlock({ booking }: { booking: PayableBooking }) {
  const info = paymentInfo(booking, vietQrConfigFromEnv());
  if (!info) return null;

  const rows = [
    ...(info.kind === "qr"
      ? [
          { label: "Số tài khoản", value: info.accountNo, mono: true },
          { label: "Chủ tài khoản", value: info.accountName, mono: false },
        ]
      : []),
    { label: "Số tiền", value: formatVnd(info.amount), mono: false },
    { label: "Nội dung chuyển khoản", value: info.note, mono: true },
  ];

  return (
    <section
      aria-labelledby="payment-heading"
      className="mt-5 rounded-3xl border border-line bg-surface p-6"
    >
      <h2
        id="payment-heading"
        className="flex items-center gap-2 text-base font-semibold"
      >
        <Landmark className="h-5 w-5 text-terra" aria-hidden />
        Chuyển khoản để xác nhận đặt phòng
      </h2>

      <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start">
        {info.kind === "qr" ? (
          // Ảnh từ vietqr.io; thông tin dạng chữ bên cạnh vẫn đủ để chuyển khoản nếu ảnh lỗi.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={info.imageUrl}
            alt={`Mã VietQR chuyển ${formatVnd(info.amount)}, nội dung ${info.note}`}
            width={220}
            height={220}
            className="mx-auto h-[220px] w-[220px] shrink-0 rounded-2xl border border-line bg-white object-contain sm:mx-0"
          />
        ) : null}

        <div className="min-w-0 flex-1">
          <dl className="space-y-3 text-sm">
            {rows.map((row) => (
              <div key={row.label} className="flex justify-between gap-4">
                <dt className="text-muted">{row.label}</dt>
                <dd
                  className={`select-all text-right font-medium ${row.mono ? "font-mono tracking-wide" : ""}`}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
          {info.kind === "qr" ? (
            <p className="mt-4 text-sm text-muted">
              Quét mã bằng ứng dụng ngân hàng, giữ nguyên số tiền và nội dung là mã
              đặt phòng. Chủ nhà xác nhận ngay khi thấy tiền về.
            </p>
          ) : (
            <p className="mt-4 text-sm text-muted">
              Liên hệ chủ nhà qua{" "}
              <a
                href={CONTACT_ZALO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-terra hover:text-terra-deep"
              >
                <MessageCircle className="h-4 w-4" aria-hidden />
                Zalo
              </a>{" "}
              hoặc gọi{" "}
              <a
                href={`tel:${CONTACT_PHONE.replace(/\s+/g, "")}`}
                className="font-medium text-terra hover:text-terra-deep"
              >
                {CONTACT_PHONE}
              </a>{" "}
              kèm mã đặt phòng để nhận thông tin chuyển khoản.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
