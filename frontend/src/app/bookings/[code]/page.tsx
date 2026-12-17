import { notFound } from "next/navigation";
import { ApiError, fetchBookingByCode, fetchPropertyDetail } from "@/lib/api";
import { BookingDetails, BookingOffline } from "@/components/BookingDetails";

export const dynamic = "force-dynamic";

export default async function BookingPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  let booking;
  try {
    booking = await fetchBookingByCode(code);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    return <BookingOffline />;
  }

  let propertyName = "";
  try {
    propertyName = (await fetchPropertyDetail(booking.property_id)).name;
  } catch {
    // tên property chỉ để hiển thị — thiếu cũng không chặn trang
  }

  return <BookingDetails booking={booking} propertyName={propertyName} />;
}
