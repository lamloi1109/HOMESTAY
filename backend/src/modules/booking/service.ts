import { randomInt, randomUUID } from 'node:crypto';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { HttpError, transaction } from '../../core.js';
import type { BookingNotice } from '../../notifier.js';

export interface BookingInput {
  room_id: string;
  check_in: string;
  check_out: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string | null;
  num_guests: number;
  note: string | null;
}
export interface BookingRecord extends QueryResultRow {
  id: string;
  code: string;
  org_id: string;
  property_id: string;
  room_id: string;
  user_id: string | null;
  guest_name: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  num_guests: number;
  status: string;
  expires_at: Date | null;
  version: number;
  total_amount: string;
  currency: string;
}
const bookingFields = `id, code, org_id, property_id, room_id, user_id, guest_name, guest_email,
 check_in::text, check_out::text, num_guests, status, expires_at, version, total_amount::text, currency, channel`;
export function bookingResponse(booking: BookingRecord) {
  const { user_id: _userId, ...response } = booking;
  return response;
}

/** Atomically release exactly the bookings updated; never release a concurrently confirmed stay. */
async function expire(db: PoolClient, roomId?: string): Promise<number> {
  const updated = await db.query<{ id: string }>(`
    WITH stale AS (
      SELECT id FROM bookings WHERE status='pending' AND expires_at < clock_timestamp()
      ${roomId ? 'AND room_id=$1' : ''} FOR UPDATE ${roomId ? '' : 'SKIP LOCKED'}
    ) UPDATE bookings b SET status='expired', version=b.version+1, updated_at=now()
      FROM stale WHERE b.id=stale.id AND b.status='pending'
      AND b.expires_at < clock_timestamp() RETURNING b.id`, roomId ? [roomId] : []);
  if (updated.rows.length) await db.query('DELETE FROM booking_nights WHERE booking_id=ANY($1::uuid[])', [updated.rows.map(b => b.id)]);
  return updated.rows.length;
}

function bookingCode(): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  return 'BK' + Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

export interface StayLimits { maxBookingNights: number }
/** The stay rules shared by quotes and bookings: a forward range, not in the past, not too long. */
export function assertBookableStay(checkIn: string, checkOut: string, options: StayLimits): void {
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
  if (nights <= 0) throw new HttpError(422, 'check_out phải sau check_in');
  if (checkIn < new Date().toISOString().slice(0, 10)) throw new HttpError(422, 'không đặt ngày quá khứ');
  if (nights > options.maxBookingNights) throw new HttpError(422, `tối đa ${options.maxBookingNights} đêm/booking`);
}

export interface NightPrice { night: string; price: string }
/** Price of every night in [checkIn, checkOut): the highest-priority matching rule, else the base price. */
export async function quoteNights(db: Pool | PoolClient, roomTypeId: string, checkIn: string, checkOut: string): Promise<NightPrice[]> {
  // PostgreSQL NUMERIC handles all money and the weekday bitmask uses Monday=0.
  const quote = await db.query<NightPrice>(`
    SELECT d.night::date::text AS night, coalesce((
      SELECT pr.price FROM price_rules pr WHERE pr.room_type_id=rt.id
        AND (pr.date_start IS NULL OR pr.date_start <= d.night::date)
        AND (pr.date_end IS NULL OR pr.date_end >= d.night::date)
        AND (pr.weekday_mask IS NULL OR (pr.weekday_mask >> (extract(isodow FROM d.night)::int-1)) & 1 = 1)
      ORDER BY pr.priority DESC, pr.created_at DESC LIMIT 1
    ),rt.base_price)::text AS price
    FROM room_types rt CROSS JOIN generate_series($2::date::timestamp,($3::date-1)::timestamp,interval '1 day') d(night)
    WHERE rt.id=$1 ORDER BY d.night`, [roomTypeId, checkIn, checkOut]);
  return quote.rows;
}
const sumPrices = (nights: NightPrice[]) => nights.reduce((sum, night) => sum + BigInt(night.price), 0n).toString();

export const TAKEN_BY_BOOKING = 'phòng đã có người giữ trong khoảng ngày này';
export const TAKEN_BY_LEASE = 'căn đang có hợp đồng thuê tháng trong khoảng ngày này';
export const TAKEN_BY_BLOCK = 'phòng đang bị khoá trong khoảng ngày này';
/** Nights a monthly lease holds: from start_date through end_date, the last day being still the tenant's night. */
const leaseOverlaps = (from: string, to: string) => `l.start_date < ${to}::date AND l.end_date >= ${from}::date`;
const leaseOnRoom = (room: string) => `l.property_id=(SELECT rt.property_id FROM rooms lr JOIN room_types rt ON rt.id=lr.room_type_id WHERE lr.id=${room})`;
const blockOverlaps = (from: string, to: string) => `rb.start_date < ${to}::date AND rb.end_date > ${from}::date`;

/**
 * Why a room cannot be sold for the nights [from, to), or null when it is free:
 * a booking holding a night, a monthly lease on its unit, or a staff block.
 * Call it on the connection that locked the room row, after expiring stale holds.
 */
export async function roomConflict(db: PoolClient, roomId: string, from: string, to: string): Promise<string | null> {
  if ((await db.query('SELECT 1 FROM booking_nights WHERE room_id=$1 AND night >= $2::date AND night < $3::date LIMIT 1', [roomId, from, to])).rows.length) return TAKEN_BY_BOOKING;
  if ((await db.query(`SELECT 1 FROM leases l WHERE ${leaseOnRoom('$1')} AND ${leaseOverlaps('$2', '$3')} LIMIT 1`, [roomId, from, to])).rows.length) return TAKEN_BY_LEASE;
  if ((await db.query(`SELECT 1 FROM room_blocks rb WHERE rb.room_id=$1 AND ${blockOverlaps('$2', '$3')} LIMIT 1`, [roomId, from, to])).rows.length) return TAKEN_BY_BLOCK;
  return null;
}

/** Write one manual payment and its double entry: cash in, room revenue earned. */
async function recordPayment(db: PoolClient, booking: BookingRecord): Promise<void> {
  // A failed online attempt may already hold the booking's one payment row: it becomes the manual payment.
  // A pending or refunded row is left alone (mark-paid refuses those bookings before getting here).
  const payment = (await db.query<{ id: string }>(`INSERT INTO payments(booking_id,provider,status,amount,currency)
    VALUES($1,'manual','success',$2,$3)
    ON CONFLICT (booking_id) DO UPDATE SET provider='manual', status='success', amount=EXCLUDED.amount,
      currency=EXCLUDED.currency, updated_at=now() WHERE payments.status = 'failed'
    RETURNING id`, [booking.id, booking.total_amount, booking.currency])).rows[0];
  if (!payment) throw new HttpError(409, 'booking đã có thanh toán');
  // A free stay has nothing to post: ledger rows must carry a non-zero debit or credit.
  if (BigInt(booking.total_amount) === 0n) return;
  const group = randomUUID();
  const memo = `Thanh toán booking ${booking.code}`;
  for (const [account, debit, credit] of [['cash', booking.total_amount, '0'], ['room_revenue', '0', booking.total_amount]] as const) {
    await db.query(`INSERT INTO ledger_entries(txn_group_id,org_id,account,booking_id,payment_id,debit,credit,memo)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [group, booking.org_id, account, booking.id, payment.id, debit, credit, memo]);
  }
}

/** What a stay costs before any room is held; the same numbers createBooking will charge. */
/** A unit is bookable from the public site only when it is active and belongs to the public organization. */
const publicPropertyWhere = (alias: string, slugParam: string) =>
  `${alias}.status='active' AND ${alias}.org_id=(SELECT id FROM organizations WHERE slug=${slugParam})`;

export async function quoteStay(pool: Pool, roomTypeId: string, checkIn: string, checkOut: string, options: StayLimits & { publicOrgSlug: string }) {
  assertBookableStay(checkIn, checkOut, options);
  if (!(await pool.query(`SELECT rt.id FROM room_types rt JOIN properties p ON p.id=rt.property_id
    WHERE rt.id=$1 AND ${publicPropertyWhere('p', '$2')}`, [roomTypeId, options.publicOrgSlug])).rows.length) throw new HttpError(404, 'Room type không tồn tại');
  const nights = await quoteNights(pool, roomTypeId, checkIn, checkOut);
  return { room_type_id: roomTypeId, check_in: checkIn, check_out: checkOut, nights, total_amount: sumPrices(nights), currency: 'VND' };
}

export async function createBooking(pool: Pool, input: BookingInput, userId: string | null, options: { bookingHoldMinutes: number; publicOrgSlug: string } & StayLimits): Promise<BookingRecord> {
  assertBookableStay(input.check_in, input.check_out, options);
  try {
    return await transaction(pool, async db => {
      // All pricing, overlap checks and writes use this connection while the room row is locked.
      const roomResult = await db.query<{ id: string; status: string; room_type_id: string; capacity: number }>(`SELECT r.id,r.status,r.room_type_id,
        rt.capacity_adults+rt.capacity_children AS capacity FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id
        JOIN properties p ON p.id=rt.property_id WHERE r.id=$1 AND ${publicPropertyWhere('p', '$2')} FOR UPDATE OF r`, [input.room_id, options.publicOrgSlug]);
      const room = roomResult.rows[0];
      if (!room) throw new HttpError(422, 'phòng không tồn tại');
      if (room.status !== 'active') throw new HttpError(422, 'phòng đang bảo trì');
      if (input.num_guests > room.capacity) throw new HttpError(422, `tối đa ${room.capacity} khách cho loại phòng này`);
      await expire(db, room.id);
      const taken = await roomConflict(db, room.id, input.check_in, input.check_out);
      if (taken) throw new HttpError(409, taken);
      const context = (await db.query<{ property_id: string; org_id: string }>('SELECT rt.property_id,p.org_id FROM room_types rt JOIN properties p ON p.id=rt.property_id WHERE rt.id=$1', [room.room_type_id])).rows[0]!;
      const nights = await quoteNights(db, room.room_type_id, input.check_in, input.check_out);
      const total = sumPrices(nights);
      const booking = (await db.query<BookingRecord>(`
        INSERT INTO bookings (id,code,org_id,property_id,room_id,user_id,guest_name,guest_email,guest_phone,num_guests,
          check_in,check_out,status,expires_at,version,total_amount,currency,note)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',clock_timestamp()+($13 * interval '1 minute'),0,$14,'VND',$15)
        RETURNING ${bookingFields}`, [randomUUID(), bookingCode(), context.org_id, context.property_id, room.id, userId,
          input.guest_name, input.guest_email, input.guest_phone, input.num_guests, input.check_in, input.check_out, options.bookingHoldMinutes, total,
          input.note?.trim() || null])).rows[0]!;
      // The guest's special request is kept for staff only; public booking responses omit it.
      for (const night of nights) {
        await db.query('INSERT INTO booking_nights (id,booking_id,room_id,night,price) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), booking.id, room.id, night.night, night.price]);
      }
      return booking;
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new HttpError(409, 'phòng đã có người giữ trong khoảng ngày này');
    }
    throw error;
  }
}

export interface StaffBookingInput extends Omit<BookingInput, 'guest_email'> {
  guest_email: string;
  /** The price agreed with the guest; null charges the rate table. */
  total_amount: string | null;
  /** Staff already received the money: record the payment with the booking. */
  paid: boolean;
  /** Where the guest booked: phone, Zalo, WeChat, a booking site, walk-in… */
  channel: BookingChannel;
  /** Null until staff know it; a foreign guest's stay must be registered with the police. */
  guest_nationality?: string | null;
}
export const BOOKING_CHANNELS = ['web', 'phone', 'zalo', 'wechat', 'booking', 'agoda', 'airbnb', 'walk_in', 'other'] as const;
export type BookingChannel = typeof BOOKING_CHANNELS[number];
/**
 * A stay agreed outside the website (Zalo, WeChat, phone), typed in by staff. It is confirmed at once
 * and never expires; dates already started are allowed so the record and the revenue stay complete.
 */
export async function createStaffBooking(pool: Pool, orgId: string, input: StaffBookingInput, options: StayLimits): Promise<BookingRecord> {
  const nightsCount = Math.round((Date.parse(input.check_out) - Date.parse(input.check_in)) / 86400000);
  if (nightsCount <= 0) throw new HttpError(422, 'check_out phải sau check_in');
  if (nightsCount > options.maxBookingNights) throw new HttpError(422, `tối đa ${options.maxBookingNights} đêm/booking; ở dài hơn thì lập hợp đồng thuê tháng`);
  try {
    return await transaction(pool, async db => {
      const room = (await db.query<{ id: string; status: string; room_type_id: string; property_id: string; capacity: number }>(`
        SELECT r.id,r.status,r.room_type_id,rt.property_id,rt.capacity_adults+rt.capacity_children AS capacity
        FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id JOIN properties p ON p.id=rt.property_id
        WHERE r.id=$1 AND p.org_id=$2 FOR UPDATE OF r`, [input.room_id, orgId])).rows[0];
      if (!room) throw new HttpError(422, 'phòng không thuộc tổ chức này');
      if (room.status !== 'active') throw new HttpError(422, 'phòng đang bảo trì');
      if (input.num_guests > room.capacity) throw new HttpError(422, `tối đa ${room.capacity} khách cho loại phòng này`);
      await expire(db, room.id);
      const taken = await roomConflict(db, room.id, input.check_in, input.check_out);
      if (taken) throw new HttpError(409, taken);
      const nights = await quoteNights(db, room.room_type_id, input.check_in, input.check_out);
      const booking = (await db.query<BookingRecord>(`
        INSERT INTO bookings (id,code,org_id,property_id,room_id,user_id,guest_name,guest_email,guest_phone,num_guests,
          check_in,check_out,status,expires_at,version,total_amount,currency,note,channel,guest_nationality)
        VALUES ($1,$2,$3,$4,$5,NULL,$6,$7,$8,$9,$10,$11,'confirmed',NULL,0,$12,'VND',$13,$14,$15)
        RETURNING ${bookingFields}`, [randomUUID(), bookingCode(), orgId, room.property_id, room.id,
          input.guest_name.trim(), input.guest_email.trim(), input.guest_phone?.trim() || null, input.num_guests,
          input.check_in, input.check_out, input.total_amount ?? sumPrices(nights), input.note?.trim() || null, input.channel, input.guest_nationality?.trim() || null])).rows[0]!;
      for (const night of nights) {
        await db.query('INSERT INTO booking_nights (id,booking_id,room_id,night,price) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), booking.id, room.id, night.night, night.price]);
      }
      if (input.paid) await recordPayment(db, booking);
      return booking;
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new HttpError(409, TAKEN_BY_BOOKING);
    }
    throw error;
  }
}

export const MAX_BLOCK_NIGHTS = 366;
/** Close a room for [start, end): only free nights can be blocked, so a sold stay is never silently hidden. */
export async function createRoomBlock(pool: Pool, orgId: string, userId: string, input: { room_id: string; start_date: string; end_date: string; reason: string | null }) {
  const nights = Math.round((Date.parse(input.end_date) - Date.parse(input.start_date)) / 86400000);
  if (nights <= 0) throw new HttpError(422, 'Ngày mở lại phải sau ngày bắt đầu khoá');
  if (nights > MAX_BLOCK_NIGHTS) throw new HttpError(422, `Khoá tối đa ${MAX_BLOCK_NIGHTS} đêm mỗi lần`);
  return transaction(pool, async db => {
    const room = (await db.query<{ id: string }>(`SELECT r.id FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id
      JOIN properties p ON p.id=rt.property_id WHERE r.id=$1 AND p.org_id=$2 FOR UPDATE OF r`, [input.room_id, orgId])).rows[0];
    if (!room) throw new HttpError(422, 'phòng không thuộc tổ chức này');
    await expire(db, room.id);
    const taken = await roomConflict(db, room.id, input.start_date, input.end_date);
    // Overlapping blocks are harmless; booked or leased nights must be moved or cancelled first.
    if (taken && taken !== TAKEN_BY_BLOCK) throw new HttpError(409, taken);
    return (await db.query(`INSERT INTO room_blocks(org_id,room_id,start_date,end_date,reason,created_by_user_id)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id,org_id,room_id,start_date::text,end_date::text,reason,created_by_user_id,created_at`,
    [orgId, room.id, input.start_date, input.end_date, input.reason?.trim() || null, userId])).rows[0];
  });
}
export async function getRoomBlock(pool: Pool, id: string): Promise<{ id: string; org_id: string }> {
  const block = (await pool.query<{ id: string; org_id: string }>('SELECT id,org_id FROM room_blocks WHERE id=$1', [id])).rows[0];
  if (!block) throw new HttpError(404, 'Không tìm thấy ngày khoá');
  return block;
}
export async function deleteRoomBlock(pool: Pool, id: string): Promise<void> {
  if (!(await pool.query('DELETE FROM room_blocks WHERE id=$1', [id])).rowCount) throw new HttpError(404, 'Không tìm thấy ngày khoá');
}

/**
 * Lock every room of a unit and refuse a lease over nights already sold or blocked.
 * Lease nights run from start_date through end_date; other leases are not compared here.
 */
export async function assertLeaseNightsFree(db: PoolClient, propertyId: string, start: string, end: string): Promise<void> {
  if (end < start) throw new HttpError(422, 'Ngày kết thúc hợp đồng phải từ ngày bắt đầu trở đi');
  const rooms = (await db.query<{ id: string }>(`SELECT r.id FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id
    WHERE rt.property_id=$1 ORDER BY r.id FOR UPDATE OF r`, [propertyId])).rows;
  const dayAfterEnd = new Date(Date.parse(`${end}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  for (const room of rooms) {
    await expire(db, room.id);
    const booked = (await db.query<{ code: string; check_in: string; check_out: string }>(`SELECT b.code, to_char(b.check_in,'DD/MM/YYYY') AS check_in, to_char(b.check_out,'DD/MM/YYYY') AS check_out
      FROM booking_nights bn JOIN bookings b ON b.id=bn.booking_id
      WHERE bn.room_id=$1 AND bn.night >= $2::date AND bn.night < $3::date ORDER BY bn.night LIMIT 1`, [room.id, start, dayAfterEnd])).rows[0];
    if (booked) throw new HttpError(409, `Căn đã có booking ${booked.code} (${booked.check_in} → ${booked.check_out}) trong khoảng ngày của hợp đồng`);
    const blocked = (await db.query<{ start_date: string }>(`SELECT to_char(rb.start_date,'DD/MM/YYYY') AS start_date FROM room_blocks rb
      WHERE rb.room_id=$1 AND ${blockOverlaps('$2', '$3')} ORDER BY rb.start_date LIMIT 1`, [room.id, start, dayAfterEnd])).rows[0];
    if (blocked) throw new HttpError(409, `Căn đang bị khoá từ ${blocked.start_date}, trùng khoảng ngày của hợp đồng`);
  }
}

export async function getBooking(pool: Pool, id: string): Promise<BookingRecord> {
  const booking = (await pool.query<BookingRecord>(`SELECT ${bookingFields} FROM bookings WHERE id=$1`, [id])).rows[0];
  if (!booking) throw new HttpError(404, 'Không tìm thấy booking');
  return booking;
}
export async function getBookingByCode(pool: Pool, code: string): Promise<BookingRecord> {
  const booking = (await pool.query<BookingRecord>(`SELECT ${bookingFields} FROM bookings WHERE code=$1`, [code.toUpperCase()])).rows[0];
  if (!booking) throw new HttpError(404, 'Không tìm thấy booking');
  return booking;
}
export type BookingAction = 'confirm' | 'cancel' | 'check_in' | 'check_out';
const STALE = 'booking đã bị thay đổi bởi thao tác khác (version/status không khớp)';
const PAID_CANCEL = 'booking đã nhận tiền nên chưa hủy được ở đây; hoàn tiền chưa có trong hệ thống';
/** Today's date where the homestay operates; check-in eligibility is judged in Vietnam time. */
export const vietnamDateOf = (timestamp: string) => `((${timestamp}) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
export const vietnamToday = vietnamDateOf('clock_timestamp()');
const transitions: Record<BookingAction, { to: string; from: string[]; guard?: string; set?: string }> = {
  confirm: { to: 'confirmed', from: ['pending'], guard: 'AND expires_at >= clock_timestamp()' },
  // Money already recorded stays in the revenue report, so a paid stay is not cancelled here (refunds are not built yet).
  cancel: { to: 'cancelled', from: ['pending', 'confirmed'], guard: `AND NOT EXISTS (SELECT 1 FROM payments pm WHERE pm.booking_id=bookings.id AND pm.status='success')` },
  check_in: { to: 'checked_in', from: ['confirmed'], guard: `AND check_in <= ${vietnamToday}` },
  // The day the guest really left decides where the Today board lists them, also after an overstay.
  check_out: { to: 'checked_out', from: ['checked_in'], set: ',checked_out_at=clock_timestamp()' },
};
export async function transitionBooking(pool: Pool, id: string, expectedVersion: number, action: BookingAction): Promise<BookingRecord> {
  return transaction(pool, async db => {
    const rule = transitions[action];
    const result = await db.query<BookingRecord>(`
      UPDATE bookings SET status=$3,version=version+1,expires_at=NULL,updated_at=now()${rule.set ?? ''}
      WHERE id=$1 AND version=$2 AND status=ANY($4::booking_status[])
      ${rule.guard ?? ''} RETURNING ${bookingFields}`,
    [id, expectedVersion, rule.to, rule.from]);
    if (!result.rows[0]) {
      if (action === 'cancel') {
        const paid = await db.query(`SELECT 1 FROM bookings b JOIN payments pm ON pm.booking_id=b.id AND pm.status='success'
          WHERE b.id=$1 AND b.version=$2 AND b.status IN ('pending','confirmed')`, [id, expectedVersion]);
        if (paid.rows.length) throw new HttpError(409, PAID_CANCEL);
      }
      if (action === 'check_in') {
        const early = await db.query(`SELECT 1 FROM bookings WHERE id=$1 AND version=$2 AND status='confirmed' AND check_in > ${vietnamToday}`, [id, expectedVersion]);
        if (early.rows.length) throw new HttpError(409, 'chưa tới ngày nhận phòng');
      }
      throw new HttpError(409, STALE);
    }
    if (action === 'cancel') await db.query('DELETE FROM booking_nights WHERE booking_id=$1', [id]);
    // Leaving early frees tonight and later nights so the room can be sold again.
    if (action === 'check_out') {
      await db.query(`DELETE FROM booking_nights WHERE booking_id=$1 AND night >= ${vietnamToday}`, [id]);
      // The guest has gone, so the room needs cleaning before the next one arrives.
      await db.query(`UPDATE rooms SET housekeeping='dirty', housekeeping_updated_at=now() WHERE id=$1`, [result.rows[0].room_id]);
    }
    return result.rows[0];
  });
}
/**
 * Staff received the money: record one manual payment and its revenue, all or nothing.
 * A web hold is confirmed by it; a stay already confirmed, under way or finished keeps its status.
 * This is the only step that records money, so the admin offers it instead of a bare "confirm".
 */
export async function markBookingPaid(pool: Pool, id: string, expectedVersion: number): Promise<BookingRecord> {
  try {
    return await transaction(pool, async db => {
      const result = await db.query<BookingRecord>(`
        UPDATE bookings SET status=CASE WHEN status='pending' THEN 'confirmed'::booking_status ELSE status END,
          version=version+1,expires_at=NULL,updated_at=now()
        WHERE id=$1 AND version=$2 AND status IN ('pending','confirmed','checked_in','checked_out')
        AND (status <> 'pending' OR expires_at >= clock_timestamp())
        AND NOT EXISTS (SELECT 1 FROM payments WHERE booking_id=$1 AND status <> 'failed') RETURNING ${bookingFields}`, [id, expectedVersion]);
      const booking = result.rows[0];
      if (!booking) throw new HttpError(409, 'booking đã hủy, đã hết hạn giữ chỗ, đã có thanh toán hoặc version không khớp');
      await recordPayment(db, booking);
      return booking;
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new HttpError(409, 'booking đã có thanh toán');
    }
    throw error;
  }
}
export async function expireBookings(pool: Pool): Promise<number> {
  return transaction(pool, db => expire(db));
}
export async function listBookings(pool: Pool, orgId: string, status?: string): Promise<BookingRecord[]> {
  return (await pool.query<BookingRecord>(`SELECT ${bookingFields} FROM bookings WHERE org_id=$1 ${status ? 'AND status=$2' : ''} ORDER BY created_at DESC LIMIT 200`, status ? [orgId, status] : [orgId])).rows;
}
const holdingBooking = `b.status IN ('pending','confirmed','checked_in') AND (b.status != 'pending' OR b.expires_at >= clock_timestamp())`;
/** Nights in [from, to) the room cannot be sold: held by a booking, a monthly lease on its unit, or a block. */
export async function unavailableNights(pool: Pool, roomId: string, from: string, to: string): Promise<string[]> {
  const series = (start: string, end: string) => `generate_series((${start})::timestamp, (${end})::timestamp, interval '1 day') d(night)`;
  const result = await pool.query<{ night: string }>(`
    SELECT bn.night::text AS night FROM booking_nights bn JOIN bookings b ON b.id=bn.booking_id
      WHERE bn.room_id=$1 AND bn.night >= $2::date AND bn.night < $3::date AND ${holdingBooking}
    UNION SELECT d.night::date::text FROM leases l,
      ${series('greatest(l.start_date,$2::date)', 'least(l.end_date,$3::date-1)')}
      WHERE ${leaseOnRoom('$1')} AND ${leaseOverlaps('$2', '$3')}
    UNION SELECT d.night::date::text FROM room_blocks rb,
      ${series('greatest(rb.start_date,$2::date)', 'least(rb.end_date,$3::date)-1')}
      WHERE rb.room_id=$1 AND ${blockOverlaps('$2', '$3')}
    ORDER BY 1`, [roomId, from, to]);
  return result.rows.map(row => row.night);
}
export async function availableRooms(pool: Pool, roomTypeId: string, from: string, to: string) {
  if (!(await pool.query('SELECT id FROM room_types WHERE id=$1', [roomTypeId])).rows.length) throw new HttpError(404, 'Room type không tồn tại');
  if (from >= to) return [];
  return (await pool.query(`SELECT r.id,r.room_type_id,r.code,r.status FROM rooms r WHERE r.room_type_id=$1 AND r.status='active'
    AND NOT EXISTS (SELECT 1 FROM booking_nights bn JOIN bookings b ON b.id=bn.booking_id WHERE bn.room_id=r.id AND bn.night >= $2::date AND bn.night < $3::date AND ${holdingBooking})
    AND NOT EXISTS (SELECT 1 FROM leases l WHERE ${leaseOnRoom('r.id')} AND ${leaseOverlaps('$2', '$3')})
    AND NOT EXISTS (SELECT 1 FROM room_blocks rb WHERE rb.room_id=r.id AND ${blockOverlaps('$2', '$3')})
    ORDER BY r.code`, [roomTypeId, from, to])).rows;
}

/** Details the owner needs in a booking notification (room code, property, phone). */
export async function loadBookingNotice(pool: Pool, id: string): Promise<BookingNotice | null> {
  return (await pool.query<BookingNotice>(`SELECT b.code, b.guest_name, b.guest_phone, r.code AS room_code,
    p.name AS property_name, b.check_in::text, b.check_out::text, b.total_amount::text, b.currency, b.note
    FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=b.property_id WHERE b.id=$1`, [id])).rows[0] ?? null;
}

export const MAX_CALENDAR_DAYS = 62;
/** Rooms of an org and the stays that hold any night in [from, to): what the admin calendar draws. */
export async function bookingCalendar(pool: Pool, orgId: string, from: string, to: string) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
  if (days < 1 || days > MAX_CALENDAR_DAYS) {
    throw new HttpError(422, `Khoảng ngày phải từ 1 đến ${MAX_CALENDAR_DAYS} ngày (to sau from)`);
  }
  const rooms = await pool.query(`
    SELECT r.id, r.code, r.status,
      json_build_object('id', rt.id, 'name', rt.name) AS room_type,
      json_build_object('id', p.id, 'name', p.name) AS property
    FROM rooms r JOIN room_types rt ON rt.id=r.room_type_id JOIN properties p ON p.id=rt.property_id
    WHERE p.org_id=$1 ORDER BY p.name, p.id, r.code`, [orgId]);
  const bookings = await pool.query(`
    SELECT id, code, org_id, property_id, room_id, guest_name, guest_email, guest_phone,
      check_in::text, check_out::text, num_guests, status, expires_at, version, total_amount::text, currency, note, channel,
      (SELECT pm.status::text FROM payments pm WHERE pm.booking_id=b.id) AS payment_status
    FROM bookings b
    WHERE b.org_id=$1 AND b.check_in < $3::date AND b.check_out > $2::date
      -- A finished stay stays on the calendar until its money is recorded, so it cannot be forgotten.
      AND (${holdingBooking} OR (b.status='checked_out' AND NOT EXISTS (SELECT 1 FROM payments pm WHERE pm.booking_id=b.id AND pm.status='success')))
    ORDER BY b.check_in, b.code`, [orgId, from, to]);
  // Monthly leases hold their unit's rooms through end_date; blocks close one room until end_date.
  const leases = await pool.query(`
    SELECT l.id, l.property_id, l.guest_name, l.nationality, l.phone, l.start_date::text, l.end_date::text,
      l.monthly_rent::text, l.residence_status
    FROM leases l WHERE l.org_id=$1 AND ${leaseOverlaps('$2', '$3')} ORDER BY l.start_date, l.id`, [orgId, from, to]);
  const blocks = await pool.query(`
    SELECT rb.id, rb.room_id, rb.start_date::text, rb.end_date::text, rb.reason
    FROM room_blocks rb WHERE rb.org_id=$1 AND ${blockOverlaps('$2', '$3')} ORDER BY rb.start_date, rb.id`, [orgId, from, to]);
  return { org_id: orgId, from, to, rooms: rooms.rows, bookings: bookings.rows, leases: leases.rows, blocks: blocks.rows };
}
