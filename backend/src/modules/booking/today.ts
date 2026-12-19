import type { Pool } from 'pg';
import { HttpError } from '../../core.js';
import { vietnamDateOf, vietnamToday } from './service.js';

const VIETNAMESE = new Set(['viet nam', 'vietnam', 'vn', 'vnm', 'viet', 'vietnamese', 'nguoi viet', 'nguoi viet nam']);
/** true for a foreign guest, false for a Vietnamese one, null while staff have not written the nationality down. */
export function isForeign(nationality: string | null | undefined): boolean | null {
  const plain = (nationality ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!plain) return null;
  return !VIETNAMESE.has(plain);
}

type BookingRow = {
  id: string; code: string; version: number; status: string; holding: boolean; room_id: string; room_code: string;
  property_id: string; property_name: string; unit_code: string | null; guest_name: string; guest_phone: string | null;
  num_guests: number; check_in: string; check_out: string; total_amount: string; channel: string;
  payment_status: string | null; guest_nationality: string | null; residence_registered_at: string | null;
  /** The day the guest actually left: check_out, or earlier when they checked out early. */
  left_on: string; room_housekeeping: string;
};
type LeaseRow = {
  id: string; property_id: string; property_name: string; unit_code: string | null; guest_name: string; phone: string | null;
  nationality: string; start_date: string; end_date: string; residence_status: string;
};
type RoomRow = {
  id: string; code: string; status: string; property_id: string; property_name: string; unit_code: string | null;
  housekeeping: string; housekeeping_updated_at: string | null;
};

/** Vietnam day the guest was checked out; NULL for stays checked out before it was recorded. */
const leftOnRecorded = vietnamDateOf('b.checked_out_at');

const bookingStay = (date: string) => (row: BookingRow) => ({
  kind: 'booking' as const, id: row.id, code: row.code, version: row.version, status: row.status,
  room_id: row.room_id, room_code: row.room_code, property_id: row.property_id, property_name: row.property_name, unit_code: row.unit_code,
  guest_name: row.guest_name, guest_phone: row.guest_phone, num_guests: row.num_guests, check_in: row.check_in, check_out: row.check_out,
  total_amount: row.total_amount, channel: row.channel, payment_status: row.payment_status,
  nationality: row.guest_nationality, foreign: isForeign(row.guest_nationality),
  residence_registered: row.residence_registered_at !== null, residence_registered_at: row.residence_registered_at,
  room_housekeeping: row.room_housekeeping,
  /** Confirmed but not checked in although check-in day has passed. */
  no_show: row.status === 'confirmed' && row.check_in < date,
  /** Still checked in after the check-out day. */
  overstay: row.status === 'checked_in' && row.check_out < date,
});
const leaseStay = (row: LeaseRow) => ({
  kind: 'lease' as const, id: row.id, property_id: row.property_id, property_name: row.property_name, unit_code: row.unit_code,
  guest_name: row.guest_name, guest_phone: row.phone, check_in: row.start_date, check_out: row.end_date,
  nationality: row.nationality, foreign: isForeign(row.nationality),
  residence_registered: row.residence_status === 'registered', residence_status: row.residence_status,
});
type Stay = ReturnType<ReturnType<typeof bookingStay>> | ReturnType<typeof leaseStay>;
const place = (stay: Stay) => stay.kind === 'booking' ? stay.room_code : stay.unit_code ?? stay.property_name;
const byPlace = (a: Stay, b: Stay) => a.kind.localeCompare(b.kind) || place(a).localeCompare(place(b)) || a.guest_name.localeCompare(b.guest_name);

/**
 * What front desk needs on one day (Vietnam time): who arrives, who leaves, which rooms need cleaning
 * and which foreign guests still need their temporary residence registered.
 * Monthly leases arrive on start_date and leave on end_date, the contract's last day.
 */
export async function todayBoard(pool: Pool, orgId: string, requested?: string) {
  const date = requested ?? (await pool.query<{ date: string }>(`SELECT (${vietnamToday})::text AS date`)).rows[0]!.date;
  const bookings = (await pool.query<BookingRow>(`
    SELECT b.id, b.code, b.version, b.status::text, b.room_id, r.code AS room_code, b.property_id, p.name AS property_name, p.unit_code,
      b.guest_name, b.guest_phone, b.num_guests, b.check_in::text, b.check_out::text, b.total_amount::text, b.channel,
      b.guest_nationality, b.residence_registered_at, r.housekeeping AS room_housekeeping,
      CASE WHEN b.status='checked_out' THEN coalesce((${leftOnRecorded})::text,
          (SELECT (max(bn.night)+1)::text FROM booking_nights bn WHERE bn.booking_id=b.id), b.check_in::text)
        ELSE b.check_out::text END AS left_on,
      (b.status IN ('pending','confirmed','checked_in') AND (b.status <> 'pending' OR b.expires_at >= clock_timestamp())) AS holding,
      (SELECT pm.status::text FROM payments pm WHERE pm.booking_id=b.id) AS payment_status
    FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=b.property_id
    WHERE b.org_id=$1 AND (b.check_in=$2::date OR b.check_out=$2::date OR b.status='checked_in'
      OR (b.check_in <= $2::date AND b.check_out > $2::date AND b.status IN ('confirmed','checked_out'))
      OR (b.status='checked_out' AND ${leftOnRecorded} = $2::date))`, [orgId, date])).rows;
  const leases = (await pool.query<LeaseRow>(`
    SELECT l.id, l.property_id, p.name AS property_name, p.unit_code, l.guest_name, l.phone, l.nationality,
      l.start_date::text, l.end_date::text, l.residence_status::text
    FROM leases l JOIN properties p ON p.id=l.property_id
    WHERE l.org_id=$1 AND l.start_date <= $2::date AND l.end_date >= $2::date`, [orgId, date])).rows;
  const rooms = (await pool.query<RoomRow>(`
    SELECT r.id, r.code, r.status::text, p.id AS property_id, p.name AS property_name, p.unit_code, r.housekeeping, r.housekeeping_updated_at
    FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id JOIN properties p ON p.id=rt.property_id
    WHERE p.org_id=$1 ORDER BY p.name, r.code`, [orgId])).rows;
  const endingSoon = (await pool.query<LeaseRow & { document_status: string }>(`
    SELECT l.id, l.property_id, p.name AS property_name, p.unit_code, l.guest_name, l.phone, l.nationality,
      l.start_date::text, l.end_date::text, l.residence_status::text, l.document_status::text
    FROM leases l JOIN properties p ON p.id=l.property_id
    WHERE l.org_id=$1 AND l.end_date > $2::date AND l.end_date <= $2::date + 30 ORDER BY l.end_date, p.name`, [orgId, date])).rows;
  const blocked = new Set((await pool.query<{ room_id: string }>(`
    SELECT rb.room_id FROM room_blocks rb WHERE rb.org_id=$1 AND rb.start_date <= $2::date AND rb.end_date > $2::date`,
  [orgId, date])).rows.map(row => row.room_id));

  const stay = bookingStay(date);
  // Arrivals also keep a confirmed guest who has not shown up since an earlier day, until staff act on it.
  const arrivals: Stay[] = [
    ...bookings.filter(row => (row.check_in === date && row.holding) || (row.status === 'confirmed' && row.check_in < date && row.check_out > date)).map(stay),
    ...leases.filter(row => row.start_date === date).map(leaseStay),
  ].sort(byPlace);
  // A guest who left early shows on the day they left; one still in after check-out day stays here until checked out.
  const departures: Stay[] = [
    ...bookings.filter(row => (row.status === 'checked_out' ? row.left_on === date : row.check_out === date && ['confirmed', 'checked_in'].includes(row.status))
      || (row.status === 'checked_in' && row.check_out < date)).map(stay),
    ...leases.filter(row => row.end_date === date).map(leaseStay),
  ].sort(byPlace);
  // Guests in the house, arriving today or who left today. Unknown nationality stays on the list until written down,
  // and a guest who left today without being registered is still listed, so the obligation does not vanish with them.
  const slept = bookings.filter(row => row.status === 'checked_in'
    || (row.status === 'confirmed' && row.check_in === date)
    || (row.status === 'checked_out' && row.left_on === date));
  const residencePending: Stay[] = [
    ...slept.map(stay).filter(item => item.foreign !== false && !item.residence_registered),
    ...leases.map(leaseStay).filter(item => item.foreign === true && !item.residence_registered),
  ].sort((a, b) => a.check_in.localeCompare(b.check_in) || a.guest_name.localeCompare(b.guest_name));

  const checkedIn = new Map(bookings.filter(row => row.status === 'checked_in').map(row => [row.room_id, row.guest_name]));
  const leased = new Map(leases.map(row => [row.property_id, row.guest_name]));
  return {
    org_id: orgId, date, arrivals, departures, residence_pending: residencePending,
    leases_ending: endingSoon.map(row => ({ ...leaseStay(row), document_status: row.document_status })),
    rooms: rooms.map(room => ({
      id: room.id, code: room.code, status: room.status, property_id: room.property_id, property_name: room.property_name,
      unit_code: room.unit_code, housekeeping: room.housekeeping, housekeeping_updated_at: room.housekeeping_updated_at,
      occupant: checkedIn.has(room.id) ? { kind: 'booking', guest_name: checkedIn.get(room.id)! }
        : leased.has(room.property_id) ? { kind: 'lease', guest_name: leased.get(room.property_id)! }
        : blocked.has(room.id) ? { kind: 'block', guest_name: null } : null,
    })),
  };
}

export const HOUSEKEEPING = ['clean', 'dirty'] as const;
export async function roomOrg(pool: Pool, roomId: string): Promise<string> {
  const row = (await pool.query<{ org_id: string }>(`SELECT p.org_id FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id
    JOIN properties p ON p.id=rt.property_id WHERE r.id=$1`, [roomId])).rows[0];
  if (!row) throw new HttpError(404, 'Không tìm thấy phòng');
  return row.org_id;
}
export async function setHousekeeping(pool: Pool, roomId: string, value: typeof HOUSEKEEPING[number]) {
  return (await pool.query(`UPDATE rooms SET housekeeping=$2, housekeeping_updated_at=now(), updated_at=now() WHERE id=$1
    RETURNING id, code, housekeeping, housekeeping_updated_at`, [roomId, value])).rows[0];
}
/** Nationality and residence registration of a nightly guest, written by front desk. */
export async function updateBookingGuest(pool: Pool, id: string, input: { guest_nationality?: string | null; residence_registered?: boolean }) {
  const nationality = input.guest_nationality === undefined ? undefined : input.guest_nationality?.trim() || null;
  return (await pool.query(`UPDATE bookings SET
      guest_nationality=CASE WHEN $2 THEN $3 ELSE guest_nationality END,
      residence_registered_at=CASE WHEN $4::boolean IS NULL THEN residence_registered_at
        WHEN $4 THEN coalesce(residence_registered_at, now()) ELSE NULL END,
      updated_at=now()
    WHERE id=$1 RETURNING id, code, guest_nationality, residence_registered_at`,
  [id, nationality !== undefined, nationality ?? null, input.residence_registered ?? null])).rows[0];
}
