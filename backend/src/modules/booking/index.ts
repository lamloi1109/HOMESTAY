import type { Express } from 'express';
import { z } from 'zod';
import { asyncRoute, dateOnly as date, optionalUser, requirePermission, requireUser, uuid, validate, type AppContext } from '../../core.js';
import { availableRooms, BOOKING_CHANNELS, bookingCalendar, bookingResponse, createBooking, createRoomBlock, createStaffBooking, deleteRoomBlock, expireBookings, getBooking, getBookingByCode, getRoomBlock, listBookings, loadBookingNotice, markBookingPaid, quoteStay, transitionBooking, unavailableNights } from './service.js';
import { publish, type NotificationEvent } from '../../notifier.js';
import { HOUSEKEEPING, roomOrg, setHousekeeping, todayBoard, updateBookingGuest } from './today.js';
import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '../../core.js';
import { emailAddress } from '../../email.js';

const createSchema = z.object({
  room_id: uuid,
  check_in: date,
  check_out: date,
  guest_name: z.string().min(1).max(255),
  guest_email: emailAddress,
  guest_phone: z.string().max(32).nullable().default(null),
  num_guests: z.number().int().min(1).max(40).default(1),
  note: z.string().max(1000).nullable().default(null),
});
const transitionSchema = z.object({ version: z.number().int().min(0) });
// Staff type in what the guest told them in chat: email and phone are optional, the price may be the agreed one.
const staffCreateSchema = z.object({
  room_id: uuid,
  check_in: date,
  check_out: date,
  guest_name: z.string().trim().min(1).max(255),
  guest_email: z.union([emailAddress, z.literal('')]).default(''),
  guest_phone: z.string().max(32).nullable().default(null),
  num_guests: z.number().int().min(1).max(40).default(1),
  note: z.string().max(1000).nullable().default(null),
  total_amount: z.number().int().min(0).max(999_999_999_999).nullable().default(null).transform(value => value === null ? null : String(value)),
  paid: z.boolean().default(false),
  channel: z.enum(BOOKING_CHANNELS).default('phone'),
  guest_nationality: z.string().max(120).nullable().default(null),
}).refine(body => !body.paid || body.total_amount !== null, {
  // Money marked as received must be the amount staff typed, never a quote the server filled in.
  message: 'nhập số tiền đã nhận', path: ['total_amount'],
});
const guestSchema = z.object({
  guest_nationality: z.string().max(120).nullable().optional(),
  residence_registered: z.boolean().optional(),
});
const blockSchema = z.object({
  room_id: uuid,
  start_date: date,
  end_date: date,
  reason: z.string().max(500).nullable().default(null),
});
const bookingStatus = z.enum(['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'expired']);

export function registerBookings(app: Express, ctx: AppContext): void {
  const announce = (type: Exclude<NotificationEvent['type'], 'inquiry_created'>, bookingId: string) =>
    publish(ctx.notifier, async () => {
      const notice = await loadBookingNotice(ctx.pool, bookingId);
      return notice && { type, ...notice };
    });
  app.post('/api/v1/bookings', asyncRoute(async (req, res) => {
    const input = validate(createSchema, req.body);
    const user = await optionalUser(ctx, req);
    const booking = await createBooking(ctx.pool, input, user?.id ?? null, ctx.config);
    announce('booking_created', booking.id);
    res.status(201).json(bookingResponse(booking));
  }));
  app.get('/api/v1/bookings/:code', asyncRoute(async (req, res) => {
    res.json(bookingResponse(await getBookingByCode(ctx.pool, validate(z.string(), req.params.code))));
  }));
  const routes = { confirm: 'confirm', cancel: 'cancel', 'check-in': 'check_in', 'check-out': 'check_out' } as const;
  for (const [path, action] of Object.entries(routes)) {
    app.post(`/api/v1/bookings/:booking_id/${path}`, asyncRoute(async (req, res) => {
      const user = await requireUser(ctx, req);
      const id = validate(uuid, req.params.booking_id);
      const body = validate(transitionSchema, req.body);
      const booking = await getBooking(ctx.pool, id);
      // Only cancel lets the guest act on their own booking; every other step is staff work.
      if (action !== 'cancel' || booking.user_id !== user.id) {
        await requirePermission(ctx, user, booking.org_id, 'booking:write');
      }
      const updated = await transitionBooking(ctx.pool, id, body.version, action);
      if (action === 'cancel') announce('booking_cancelled', id);
      if (action === 'confirm') announce('booking_paid', id);
      res.json(bookingResponse(updated));
    }));
  }
  app.post('/api/v1/bookings/:booking_id/mark-paid', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const id = validate(uuid, req.params.booking_id);
    const body = validate(transitionSchema, req.body);
    const booking = await getBooking(ctx.pool, id);
    await requirePermission(ctx, user, booking.org_id, 'booking:write');
    const updated = await markBookingPaid(ctx.pool, id, body.version);
    announce('booking_paid', id);
    res.json(bookingResponse(updated));
  }));
  // Bookings agreed in chat or by phone, entered by staff. No Telegram alert: staff wrote it themselves.
  app.post('/api/v1/orgs/:org_id/bookings', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    await requirePermission(ctx, user, orgId, 'booking:write');
    const booking = await createStaffBooking(ctx.pool, orgId, validate(staffCreateSchema, req.body), ctx.config);
    res.status(201).json(bookingResponse(booking));
  }));
  app.post('/api/v1/orgs/:org_id/room-blocks', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    await requirePermission(ctx, user, orgId, 'booking:write');
    res.status(201).json(await createRoomBlock(ctx.pool, orgId, user.id, validate(blockSchema, req.body)));
  }));
  app.delete('/api/v1/room-blocks/:block_id', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const block = await getRoomBlock(ctx.pool, validate(uuid, req.params.block_id));
    await requirePermission(ctx, user, block.org_id, 'booking:write');
    await deleteRoomBlock(ctx.pool, block.id);
    res.status(204).end();
  }));
  app.get('/api/v1/orgs/:org_id/bookings', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    const status = validate(bookingStatus.optional(), req.query.status);
    await requirePermission(ctx, user, orgId, 'booking:read');
    res.json((await listBookings(ctx.pool, orgId, status)).map(bookingResponse));
  }));
  app.get('/api/v1/orgs/:org_id/calendar', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    const from = validate(date, req.query.from);
    const to = validate(date, req.query.to);
    await requirePermission(ctx, user, orgId, 'booking:read');
    res.json(await bookingCalendar(ctx.pool, orgId, from, to));
  }));
  // Front desk's morning view: arrivals, departures, rooms to clean, residence registrations still owed.
  app.get('/api/v1/orgs/:org_id/today', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    const day = validate(date.optional(), req.query.date);
    await requirePermission(ctx, user, orgId, 'booking:read');
    res.json(await todayBoard(ctx.pool, orgId, day));
  }));
  app.patch('/api/v1/rooms/:room_id/housekeeping', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const roomId = validate(uuid, req.params.room_id);
    const body = validate(z.object({ housekeeping: z.enum(HOUSEKEEPING) }), req.body);
    await requirePermission(ctx, user, await roomOrg(ctx.pool, roomId), 'booking:write');
    res.json(await setHousekeeping(ctx.pool, roomId, body.housekeeping));
  }));
  app.patch('/api/v1/bookings/:booking_id/guest', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const booking = await getBooking(ctx.pool, validate(uuid, req.params.booking_id));
    const body = validate(guestSchema, req.body);
    await requirePermission(ctx, user, booking.org_id, 'booking:write');
    res.json(await updateBookingGuest(ctx.pool, booking.id, body));
  }));
  app.get('/api/v1/rooms/:room_id/availability', asyncRoute(async (req, res) => {
    const roomId = validate(uuid, req.params.room_id);
    const from = validate(date, req.query.from);
    const to = validate(date, req.query.to);
    res.json({ room_id: roomId, date_from: from, date_to: to, unavailable_nights: await unavailableNights(ctx.pool, roomId, from, to) });
  }));
  app.get('/api/v1/room-types/:room_type_id/available-rooms', asyncRoute(async (req, res) => {
    const roomTypeId = validate(uuid, req.params.room_type_id);
    const from = validate(date, req.query.check_in);
    const to = validate(date, req.query.check_out);
    res.json(await availableRooms(ctx.pool, roomTypeId, from, to));
  }));
  app.get('/api/v1/room-types/:room_type_id/quote', asyncRoute(async (req, res) => {
    const roomTypeId = validate(uuid, req.params.room_type_id);
    const from = validate(date, req.query.check_in);
    const to = validate(date, req.query.check_out);
    res.json(await quoteStay(ctx.pool, roomTypeId, from, to, ctx.config));
  }));
  app.post('/api/v1/internal/expire-bookings', asyncRoute(async (req, res) => {
    const expected = ctx.config.internalToken;
    // Unconfigured deployments expose nothing; a wrong token is a 401 so misconfiguration is visible.
    if (!expected) throw new HttpError(404, 'Not Found');
    const given = Buffer.from(req.header('x-internal-token') ?? '');
    const secret = Buffer.from(expected);
    if (given.length !== secret.length || !timingSafeEqual(given, secret)) throw new HttpError(401, 'Internal token không hợp lệ');
    res.json({ expired: await expireBookings(ctx.pool) });
  }));
}
