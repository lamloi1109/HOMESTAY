import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type pg from 'pg';
import request from 'supertest';
import { makeUser, seedFixture, setupTest } from './helpers.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
type Ctx = Awaited<ReturnType<typeof setupTest>>;
type Fixture = Awaited<ReturnType<typeof seedFixture>>;

/** Another apartment with one room in the fixture's organization. */
async function addUnit(pool: pg.Pool, orgId: string, code: string) {
  const propertyId = randomUUID(); const roomTypeId = randomUUID(); const roomId = randomUUID();
  await pool.query(`INSERT INTO properties(id,org_id,name,slug,status,unit_code,operational_status,bedrooms,bathrooms,max_guests)
    VALUES($1,$2,$3,$4,'active',$3,'available',1,1,2)`, [propertyId, orgId, code, `prop-${propertyId}`]);
  await pool.query(`INSERT INTO room_types(id,property_id,name,base_price,capacity_adults,capacity_children)
    VALUES($1,$2,'Standard',500000,2,0)`, [roomTypeId, propertyId]);
  await pool.query("INSERT INTO rooms(id,room_type_id,code,status) VALUES($1,$2,$3,'active')", [roomId, roomTypeId, code]);
  return { propertyId, roomId };
}
const staffBooking = (ctx: Ctx, f: Fixture, body: Record<string, unknown>) =>
  request(ctx.app).post(`/api/v1/orgs/${f.orgId}/bookings`).auth(f.staffToken, { type: 'bearer' })
    .send({ room_id: f.roomId, guest_phone: '0900000000', num_guests: 1, ...body }).expect(201).then(res => res.body);
const act = (ctx: Ctx, f: Fixture, booking: { id: string; version: number }, action: string) =>
  request(ctx.app).post(`/api/v1/bookings/${booking.id}/${action}`).auth(f.staffToken, { type: 'bearer' })
    .send({ version: booking.version }).expect(200).then(res => res.body);
const lease = (ctx: Ctx, f: Fixture, body: Record<string, unknown>) => request(ctx.app).post('/api/v1/admin/leases')
  .auth(f.staffToken, { type: 'bearer' }).send({ monthly_rent: 30000000, ...body }).expect(201).then(res => res.body);
const today = (ctx: Ctx, f: Fixture, date?: string, token = f.staffToken) =>
  request(ctx.app).get(`/api/v1/orgs/${f.orgId}/today`).query(date ? { date } : {}).auth(token, { type: 'bearer' });
const names = (stays: Array<{ guest_name: string; kind: string }>) => stays.map(stay => `${stay.kind}:${stay.guest_name}`);

test('today lists who arrives and who leaves, from nightly stays and monthly leases', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const u2 = await addUnit(ctx.pool, f.orgId, 'T102');
    const u3 = await addUnit(ctx.pool, f.orgId, 'T103');
    const u4 = await addUnit(ctx.pool, f.orgId, 'T104');
    const leaving = await act(ctx, f, await staffBooking(ctx, f, { guest_name: 'Leaving guest', check_in: day(-2), check_out: day(0) }), 'check-in');
    const arriving = await staffBooking(ctx, f, { guest_name: 'Arriving guest', check_in: day(0), check_out: day(2), guest_nationality: 'Trung Quốc', channel: 'wechat' });
    const cancelled = await staffBooking(ctx, f, { room_id: u2.roomId, guest_name: 'Cancelled guest', check_in: day(0), check_out: day(1) });
    await act(ctx, f, cancelled, 'cancel');
    const hold = await request(ctx.app).post('/api/v1/bookings').send({ room_id: u2.roomId, check_in: day(0), check_out: day(3),
      guest_name: 'Expired hold', guest_email: 'g@example.com' }).expect(201);
    await ctx.pool.query("UPDATE bookings SET expires_at=now()-interval '1 minute' WHERE id=$1", [hold.body.id]);
    await lease(ctx, f, { property_id: u3.propertyId, guest_name: 'Monthly in', nationality: 'Hàn Quốc', start_date: day(0), end_date: day(30) });
    await lease(ctx, f, { property_id: u4.propertyId, guest_name: 'Monthly out', start_date: day(-30), end_date: day(0) });

    const board = (await today(ctx, f, day(0)).expect(200)).body;
    assert.equal(board.date, day(0));
    assert.deepEqual(names(board.arrivals), ['booking:Arriving guest', 'lease:Monthly in']);
    assert.deepEqual(names(board.departures), ['booking:Leaving guest', 'lease:Monthly out']);
    const shown = board.arrivals[0];
    assert.equal(shown.id, arriving.id);
    assert.equal(shown.code, arriving.code);
    assert.equal(shown.room_code, 'T101');
    assert.equal(shown.status, 'confirmed');
    assert.equal(shown.payment_status, null);
    assert.equal(shown.channel, 'wechat');
    assert.equal(shown.nationality, 'Trung Quốc');
    assert.equal(shown.foreign, true);
    assert.equal(board.departures[0].status, 'checked_in');
    assert.equal(board.departures[0].version, leaving.version);
    assert.equal(board.arrivals[1].unit_code, 'T103');

    const later = (await today(ctx, f, day(2)).expect(200)).body;
    assert.deepEqual(names(later.arrivals), []);
    // The guest due out two days ago is still checked in, so the board keeps them on departures as an overstay.
    assert.deepEqual(names(later.departures), ['booking:Arriving guest', 'booking:Leaving guest']);
    assert.deepEqual(later.departures.map((stay: { overstay: boolean }) => stay.overstay), [false, true]);

    // Without a date the board shows today in Vietnam time.
    assert.match((await today(ctx, f).expect(200)).body.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await today(ctx, f, '2026-13-40')).status, 422);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await today(ctx, f, day(0), outsider.token)).status, 403);
  } finally { await ctx.close(); }
});

test('checking a guest out marks the room for cleaning, and staff mark it clean', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const u2 = await addUnit(ctx.pool, f.orgId, 'T102');
    const u3 = await addUnit(ctx.pool, f.orgId, 'T103');
    await lease(ctx, f, { property_id: u2.propertyId, guest_name: 'Tenant', start_date: day(-10), end_date: day(20) });
    await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/room-blocks`).auth(f.staffToken, { type: 'bearer' })
      .send({ room_id: u3.roomId, start_date: day(0), end_date: day(2), reason: 'Sửa máy lạnh' }).expect(201);
    const stay = await act(ctx, f, await staffBooking(ctx, f, { guest_name: 'Night guest', check_in: day(-1), check_out: day(1) }), 'check-in');

    const room = async (code: string) => (await today(ctx, f, day(0)).expect(200)).body.rooms
      .find((item: { code: string }) => item.code === code);
    assert.deepEqual((await room('T101')).occupant, { kind: 'booking', guest_name: 'Night guest' });
    assert.deepEqual((await room('T102')).occupant, { kind: 'lease', guest_name: 'Tenant' });
    assert.deepEqual((await room('T103')).occupant, { kind: 'block', guest_name: null });
    assert.equal((await room('T101')).housekeeping, 'clean');

    await act(ctx, f, stay, 'check-out');
    const dirty = await room('T101');
    assert.equal(dirty.housekeeping, 'dirty');
    assert.equal(dirty.occupant, null);
    assert.ok(dirty.housekeeping_updated_at);

    const mark = (value: unknown, token = f.staffToken) => request(ctx.app).patch(`/api/v1/rooms/${f.roomId}/housekeeping`)
      .auth(token, { type: 'bearer' }).send({ housekeeping: value });
    assert.equal((await mark('clean').expect(200)).body.housekeeping, 'clean');
    assert.equal((await room('T101')).housekeeping, 'clean');
    assert.equal((await mark('sparkling')).status, 422);

    // Someone who can only read the board cannot change it.
    await ctx.pool.query(`INSERT INTO roles(code,name,description,permissions) VALUES('viewer','Viewer','read only','["booking:read"]')`);
    const viewer = await makeUser(ctx.pool, 'viewer@example.com', { orgId: f.orgId, role: 'viewer' });
    await today(ctx, f, day(0), viewer.token).expect(200);
    assert.equal((await mark('dirty', viewer.token)).status, 403);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await mark('dirty', outsider.token)).status, 403);
    assert.equal((await request(ctx.app).patch(`/api/v1/rooms/${randomUUID()}/housekeeping`).auth(f.staffToken, { type: 'bearer' })
      .send({ housekeeping: 'dirty' })).status, 404);
  } finally { await ctx.close(); }
});

test('foreign guests stay on the residence list until staff register them', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const units = await Promise.all(['T102', 'T103', 'T104', 'T105', 'T106', 'T107'].map(code => addUnit(ctx.pool, f.orgId, code)));
    const foreign = await staffBooking(ctx, f, { guest_name: 'Chen Wei', check_in: day(0), check_out: day(2), guest_nationality: 'Trung Quốc' });
    await staffBooking(ctx, f, { room_id: units[0]!.roomId, guest_name: 'Lan', check_in: day(0), check_out: day(2), guest_nationality: ' vietnam ' });
    const unknown = await staffBooking(ctx, f, { room_id: units[1]!.roomId, guest_name: 'Unknown', check_in: day(0), check_out: day(2) });
    const inHouse = await act(ctx, f, await staffBooking(ctx, f, { room_id: units[2]!.roomId, guest_name: 'Kim', check_in: day(-1), check_out: day(1), guest_nationality: 'Hàn Quốc' }), 'check-in');
    await staffBooking(ctx, f, { room_id: units[3]!.roomId, guest_name: 'Gone', check_in: day(-2), check_out: day(0), guest_nationality: 'Nhật Bản' });
    await lease(ctx, f, { property_id: units[4]!.propertyId, guest_name: 'Tenant abroad', nationality: 'Hàn Quốc', start_date: day(-5), end_date: day(60) });
    await lease(ctx, f, { property_id: units[5]!.propertyId, guest_name: 'Tenant done', nationality: 'Đài Loan', residence_status: 'registered', start_date: day(-5), end_date: day(60) });

    const pending = async () => names((await today(ctx, f, day(0)).expect(200)).body.residence_pending);
    // Earliest arrival first; a guest whose nationality is not written down yet is listed until it is.
    assert.deepEqual(await pending(), ['lease:Tenant abroad', 'booking:Kim', 'booking:Chen Wei', 'booking:Unknown']);
    const arrivals = (await today(ctx, f, day(0)).expect(200)).body.arrivals;
    assert.equal(arrivals.find((stay: { guest_name: string }) => stay.guest_name === 'Lan').foreign, false);
    assert.equal(arrivals.find((stay: { guest_name: string }) => stay.guest_name === 'Unknown').foreign, null);

    const guest = (id: string, body: Record<string, unknown>, token = f.staffToken) =>
      request(ctx.app).patch(`/api/v1/bookings/${id}/guest`).auth(token, { type: 'bearer' }).send(body);
    const registered = (await guest(foreign.id, { residence_registered: true }).expect(200)).body;
    assert.ok(registered.residence_registered_at);
    assert.equal(registered.guest_nationality, 'Trung Quốc');
    assert.deepEqual(await pending(), ['lease:Tenant abroad', 'booking:Kim', 'booking:Unknown']);
    // Writing down a Vietnamese nationality takes the guest off the list.
    assert.equal((await guest(unknown.id, { guest_nationality: 'Việt Nam' }).expect(200)).body.guest_nationality, 'Việt Nam');
    assert.deepEqual(await pending(), ['lease:Tenant abroad', 'booking:Kim']);
    await guest(unknown.id, { guest_nationality: 'Nhật Bản' }).expect(200);
    assert.deepEqual(await pending(), ['lease:Tenant abroad', 'booking:Kim', 'booking:Unknown']);
    await guest(unknown.id, { residence_registered: true }).expect(200);
    await request(ctx.app).patch(`/api/v1/admin/leases/${(await ctx.pool.query("SELECT id FROM leases WHERE guest_name='Tenant abroad'")).rows[0].id}`)
      .auth(f.staffToken, { type: 'bearer' }).send({ residence_status: 'registered' }).expect(200);
    // A guest who checks out today without being registered stays on the list.
    await act(ctx, f, inHouse, 'check-out');
    assert.deepEqual(await pending(), ['booking:Kim']);
    await guest(inHouse.id, { residence_registered: true }).expect(200);
    assert.deepEqual(await pending(), []);
    // Taking the mark back is allowed; a blank nationality means "not known yet".
    assert.equal((await guest(unknown.id, { residence_registered: false, guest_nationality: '  ' }).expect(200)).body.residence_registered_at, null);
    assert.equal((await ctx.pool.query('SELECT guest_nationality FROM bookings WHERE id=$1', [unknown.id])).rows[0].guest_nationality, null);

    assert.equal((await guest(foreign.id, { guest_nationality: 'x'.repeat(121) })).status, 422);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await guest(foreign.id, { residence_registered: false }, outsider.token)).status, 403);
  } finally { await ctx.close(); }
});

test('no-shows, early check-outs, dirty rooms for arrivals and leases ending soon are on the board', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const u2 = await addUnit(ctx.pool, f.orgId, 'T102');
    const u3 = await addUnit(ctx.pool, f.orgId, 'T103');
    // Due yesterday, never checked in: still on arrivals so staff chase or cancel it.
    await staffBooking(ctx, f, { guest_name: 'No show', check_in: day(-1), check_out: day(2) });
    // Booked until day 3, left today: a departure today, not on day 3.
    const early = await act(ctx, f, await staffBooking(ctx, f, { room_id: u2.roomId, guest_name: 'Early', check_in: day(-1), check_out: day(3), guest_nationality: 'Việt Nam' }), 'check-in');
    await act(ctx, f, early, 'check-out');
    const vnToday = (await ctx.pool.query("SELECT ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::text AS d")).rows[0].d;
    if (vnToday === day(0)) {
      assert.deepEqual(names((await today(ctx, f, day(0)).expect(200)).body.departures), ['booking:Early']);
      assert.deepEqual(names((await today(ctx, f, day(3)).expect(200)).body.departures), []);
    }
    const board = (await today(ctx, f, day(0)).expect(200)).body;
    const noShow = board.arrivals.find((stay: { guest_name: string }) => stay.guest_name === 'No show');
    assert.equal(noShow.no_show, true);
    // A web hold arriving today is listed; it is not on the residence list until it is confirmed.
    await request(ctx.app).post('/api/v1/bookings').send({ room_id: u3.roomId, check_in: day(0), check_out: day(1),
      guest_name: 'Web hold', guest_email: 'w@example.com' }).expect(201);
    await ctx.pool.query("UPDATE rooms SET housekeeping='dirty' WHERE id=$1", [u3.roomId]);
    const withHold = (await today(ctx, f, day(0)).expect(200)).body;
    const hold = withHold.arrivals.find((stay: { guest_name: string }) => stay.guest_name === 'Web hold');
    assert.equal(hold.status, 'pending');
    assert.equal(hold.room_housekeeping, 'dirty');
    assert.ok(!names(withHold.residence_pending).includes('booking:Web hold'));

    await request(ctx.app).post('/api/v1/admin/leases').auth(f.staffToken, { type: 'bearer' }).send({ property_id: u3.propertyId,
      guest_name: 'Ending', start_date: day(5), end_date: day(20), monthly_rent: 30000000, document_status: 'missing' }).expect(201);
    const ending = (await today(ctx, f, day(0)).expect(200)).body.leases_ending;
    assert.deepEqual(ending.map((item: { guest_name: string; document_status: string }) => [item.guest_name, item.document_status]), [['Ending', 'missing']]);
    assert.deepEqual((await today(ctx, f, day(-15)).expect(200)).body.leases_ending, []);
  } finally { await ctx.close(); }
});

test('a guest who checks out after their check-out day is a departure on the day they actually leave', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const vnToday = (await ctx.pool.query("SELECT ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::text AS d")).rows[0].d;
    const offset = (Date.parse(vnToday) - Date.parse(day(0))) / 86400000;
    const vnDay = (n: number) => day(offset + n);
    // Due out yesterday, stayed on, checked out today. The foreign guest was never registered.
    const late = await act(ctx, f, await staffBooking(ctx, f, { guest_name: 'Late', check_in: vnDay(-3), check_out: vnDay(-1),
      guest_nationality: 'Hàn Quốc' }), 'check-in');
    const before = (await today(ctx, f, vnDay(0)).expect(200)).body;
    assert.deepEqual(names(before.departures), ['booking:Late']);
    assert.equal(before.departures[0].overstay, true);

    await act(ctx, f, late, 'check-out');
    const board = (await today(ctx, f, vnDay(0)).expect(200)).body;
    assert.deepEqual(names(board.departures), ['booking:Late']);
    assert.equal(board.departures[0].status, 'checked_out');
    assert.equal(board.departures[0].overstay, false);
    // Leaving does not end the residence obligation for that day.
    assert.deepEqual(names(board.residence_pending), ['booking:Late']);
    // It is not listed again on the original check-out day, nor the day after.
    assert.deepEqual(names((await today(ctx, f, vnDay(-1)).expect(200)).body.departures), []);
    assert.deepEqual(names((await today(ctx, f, vnDay(1)).expect(200)).body.departures), []);
  } finally { await ctx.close(); }
});
