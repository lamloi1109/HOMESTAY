import type { MetadataRoute } from "next";
import { PRIVATE_PATHS } from "@/lib/privatePages";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Trang quản trị, trang tra cứu đặt phòng theo mã và trang booking của khách:
      // không có nội dung để index, và không nên để crawler dò mã booking của khách.
      disallow: [...PRIVATE_PATHS],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
