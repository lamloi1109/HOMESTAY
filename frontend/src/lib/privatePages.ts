/**
 * Trang riêng tư không cho máy tìm kiếm lưu: trang quản trị, trang tra cứu và trang booking của khách
 * (có tên khách, ngày ở, số tiền). robots.txt chỉ xin crawler đừng ghé; header X-Robots-Tag mới bảo
 * Google đừng đưa trang lên kết quả, kể cả khi có ai dán link ở chỗ công khai.
 */
export const PRIVATE_PATHS = ["/admin", "/lookup", "/bookings/"] as const;

/** Dạng `source` của Next.js cho từng đường dẫn; `:path*` khớp cả chính đường dẫn đó. */
export const NOINDEX_SOURCES = ["/admin/:path*", "/lookup", "/bookings/:path*"] as const;

export const NOINDEX_HEADER = { key: "X-Robots-Tag", value: "noindex, nofollow" } as const;

export function noindexHeaders() {
  return NOINDEX_SOURCES.map((source) => ({ source, headers: [NOINDEX_HEADER] }));
}
