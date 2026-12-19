import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Trang quản trị, tra cứu và booking của khách KHÔNG chặn ở đây: Google phải tải được trang
      // mới thấy header X-Robots-Tag: noindex (xem src/lib/privatePages.ts). Chặn ở robots.txt thì
      // link vẫn có thể lên kết quả tìm kiếm, chỉ là không có nội dung.
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
