"use client";

import Link from "next/link";
import {
  BadgeCheck,
  CalendarDays,
  CircleSlash,
  Clock3,
  DoorOpen,
  Users,
} from "lucide-react";
import type { Booking, BookingStatus } from "@/lib/api";
import { formatDate, formatVnd } from "@/lib/format";
import { useLanguage } from "@/context/LanguageContext";
import { BOOKING_TEXT } from "@/lib/guestText";
import { HoldCountdown } from "@/components/HoldCountdown";
import { PaymentBlock } from "@/components/PaymentBlock";

const STATUS_VIEW: Record<
  BookingStatus,
  { className: string; icon: React.ElementType }
> = {
  pending: {
    className: "bg-star/15 text-terra-deep",
    icon: Clock3,
  },
  confirmed: {
    className: "bg-sage/20 text-ink",
    icon: BadgeCheck,
  },
  checked_in: {
    className: "bg-lake/20 text-ink",
    icon: DoorOpen,
  },
  checked_out: {
    className: "bg-line text-muted",
    icon: DoorOpen,
  },
  cancelled: {
    className: "bg-line text-muted",
    icon: CircleSlash,
  },
  expired: {
    className: "bg-line text-muted",
    icon: CircleSlash,
  },
};

/** Trang đặt phòng của khách, theo ngôn ngữ khách chọn trên web. */
export function BookingDetails({ booking, propertyName }: { booking: Booking; propertyName: string }) {
  const { lang } = useLanguage();
  const t = BOOKING_TEXT[lang] ?? BOOKING_TEXT.vi;
  const view = STATUS_VIEW[booking.status];
  const StatusIcon = view.icon;

  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <p className="text-sm text-muted">{t.code}</p>
      <p className="mt-1 font-mono text-3xl font-bold tracking-widest text-terra">
        {booking.code}
      </p>

      <div className="mt-5 rounded-3xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${view.className}`}
          >
            <StatusIcon className="h-4 w-4" aria-hidden />
            {t.status[booking.status]}
          </span>
          {booking.status === "pending" && booking.expires_at ? (
            <HoldCountdown expiresAt={booking.expires_at} />
          ) : null}
        </div>

        <dl className="mt-5 space-y-3 text-sm">
          {propertyName ? (
            <div className="flex justify-between gap-4">
              <dt className="text-muted">{t.place}</dt>
              <dd className="text-right font-medium">{propertyName}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-4">
            <dt className="flex items-center gap-1.5 text-muted">
              <CalendarDays className="h-4 w-4" aria-hidden /> {t.dates}
            </dt>
            <dd className="font-medium">
              {formatDate(booking.check_in)} – {formatDate(booking.check_out)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="flex items-center gap-1.5 text-muted">
              <Users className="h-4 w-4" aria-hidden /> {t.guests}
            </dt>
            <dd className="font-medium">{booking.num_guests}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t.booker}</dt>
            <dd className="font-medium">{booking.guest_name}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-line pt-3 text-base">
            <dt className="font-semibold">{t.total}</dt>
            <dd className="font-bold text-terra">
              {formatVnd(booking.total_amount)}
            </dd>
          </div>
        </dl>
      </div>

      <PaymentBlock booking={booking} />
      {booking.status === "pending" ? (
        <p className="mt-4 text-sm text-muted">
          {t.holding}
          <span className="font-medium text-ink">{booking.guest_email}</span>
          {t.holdingAfter}
        </p>
      ) : null}
      {booking.status === "expired" ? (
        <p className="mt-4 text-sm text-muted">
          {t.expiredBefore}
          <Link
            href={`/properties/${booking.property_id}`}
            className="font-medium text-terra hover:text-terra-deep"
          >
            {t.expiredLink}
          </Link>
          {t.expiredAfter}
        </p>
      ) : null}

      <p className="mt-6">
        <Link
          href="/properties"
          className="text-sm font-medium text-terra hover:text-terra-deep"
        >
          {t.more}
        </Link>
      </p>
    </main>
  );
}

export function BookingOffline() {
  const { lang } = useLanguage();
  return (
    <main className="mx-auto max-w-2xl px-5 py-16">
      <p className="text-muted">{(BOOKING_TEXT[lang] ?? BOOKING_TEXT.vi).offline}</p>
    </main>
  );
}
