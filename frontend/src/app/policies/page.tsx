import type { Metadata } from "next";
import { PolicyContent } from "@/components/PolicyContent";
import { policiesComplete } from "@/lib/policyText";

// Trang còn mục chưa điền thì không cho Google lập chỉ mục, để kết quả tìm kiếm không hiện "đang cập nhật".
export const metadata: Metadata = {
  title: "Chính sách · Policies · 政策条款",
  description: "Gao Ji House 预订、付款、押金、取消、入住与个人信息相关条款。",
  alternates: { canonical: "/policies" },
  openGraph: { url: "/policies", title: "Chính sách · Policies · 政策条款" },
  robots: policiesComplete() ? { index: true, follow: true } : { index: false, follow: true },
};

export default function PoliciesPage() {
  return <PolicyContent />;
}
