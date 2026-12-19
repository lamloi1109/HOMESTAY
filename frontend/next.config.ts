import type { NextConfig } from "next";
import { noindexHeaders } from "./src/lib/privatePages.ts";

// Basic hardening for every page. A full script CSP is left out on purpose: the site embeds
// Google Maps and TikTok, and a wrong policy would blank those sections.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=15552000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }, ...noindexHeaders()];
  },
  async redirects() {
    const assetBaseUrl = process.env.NEXT_PUBLIC_ASSET_BASE_URL?.replace(/\/$/, "");
    if (!assetBaseUrl) return [];

    return [
      {
        source: "/assets/photos/:path*",
        destination: `${assetBaseUrl}/assets/photos/:path*`,
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
