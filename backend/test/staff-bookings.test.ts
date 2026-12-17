import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, RecordingNotifier, seedFixture, setupTest } from './helpers.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
type Ctx = Awaited<ReturnType<typeof setupTest>>;
type Fixture = Awaited<ReturnType<typeof seedFixture>>;

const staffBooking = (ctx: Ctx, f: Fixture, body: Record<string, unknown>, token = f.staffToken) =>
  request(ctx.app).post(`/api/v1/orgs/${f.orgId}/bookings`).auth(token, { type: 'bearer' })
    .send({ room_id: f.roomId, guest_name: 'Chen Wei', guest_phone: '+86 138 0000 0000', num_guests: 2, ...body });
const publicHold = (ctx: Ctx, f: Fixture, from: number, to: number) => request(ctx.app).post('/api/v1/bookings')
  .send({ room_id: f.roomId, check_in: day(from), check_out: day(to), guest_name: 'Web guest', guest_email: 'g@example.com' });
const block = (ctx: Ctx, f: Fixture, body: Record<string, unknown>, token = f.staffToken) =>
  request(ctx.app).post(`/api/v1/orgs/${f.orgId}/room-blocks`).auth(token, { type: 'bearer' }).send({ room_id: f.roomId, ...body });
const lease = (ctx: Ctx, f: Fixture, start: number, end: number) => request(ctx.app).post('/api/v1/admin/leases')
  .auth(f.staffToken, { type: 'bearer' })
  .send({ property_id: f.propertyId, guest_name: 'Monthly tenant', start_date: day(start), end_date: day(end), monthly_rent: 30000000 });
const unavailable = async (ctx: Ctx, f: Fixture, from: number, to: number) =>
  (await request(ctx.app).get(`/api/v1/rooms/${f.roomId}/availability`).query({ from: day(from), to: day(to) }).expect(200)).body.unavailable_nights;
const ledger = async (ctx: Ctx, bookingId: string) => (await ctx.pool.query(
  'SELECT account,debit::text,credit::text FROM ledger_entries WHERE booking_id=$1 ORDER BY account', [bookingId])).rows;

test('staff enter a booking from chat: confirmed at once, priced by the rate table, kept on the calendar', async () => {
  const notifier = new RecordingNotifier();
  const ctx = await setupTest({ notifier });
  try {
    const f = await seedFixture(ctx.pool);
    const created = await staffBooking(ctx, f, { check_in: day(3), check_out: day(5), note: 'Đón sân bay 22h', guest_email: '' }).expect(201);
    assert.equal(created.body.status, 'confirmed');
    assert.equal(created.body.expires_at, null);
    assert.equal(created.body.total_amount, '1000000'); // 2 nights × 500.000 base price
    assert.equal(created.body.guest_email, '');
    assert.match(created.body.code, /^BK[0-9A-Z]{8}$/);
    assert.equal(created.body.channel, 'phone'); // staff default; web bookings keep 'web'
    assert.deepEqual(await unavailable(ctx, f, 0, 10), [day(3), day(4)]);
    // Paid with no amount typed is refused: the money recorded must be what staff entered.
    assert.equal((await staffBooking(ctx, f, { check_in: day(6), check_out: day(7), paid: true })).status, 422);

    const calendar = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0), to: day(10) })
      .auth(f.staffToken, { type: 'bearer' }).expect(200);
    const shown = calendar.body.bookings.find((b: { id: string }) => b.id === created.body.id);
    assert.equal(shown.note, 'Đón sân bay 22h');
    assert.equal(shown.payment_status, null);
    assert.equal(shown.channel, 'phone');
    const zalo = await staffBooking(ctx, f, { check_in: day(6), check_out: day(7), channel: 'zalo' }).expect(201);
    assert.equal(zalo.body.channel, 'zalo');
    assert.equal((await staffBooking(ctx, f, { check_in: day(8), check_out: day(9), channel: 'tiktok' })).status, 422);
    // Staff typed it in themselves, so no Telegram alert is sent about it.
    assert.equal(notifier.events.length, 0);
    // Not paid yet: no money recorded.
    assert.deepEqual(await ledger(ctx, created.body.id), []);
  } finally { await ctx.close(); }
});

test('a staff booking marked paid records the payment and the revenue in one step', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const paid = await staffBooking(ctx, f, { check_in: day(2), check_out: day(4), total_amount: 1800000, paid: true }).expect(201);
    assert.equal(paid.body.total_amount, '1800000'); // the price agreed in chat wins
    assert.deepEqual((await ctx.pool.query('SELECT provider,status,amount::text FROM payments WHERE booking_id=$1', [paid.body.id])).rows,
      [{ provider: 'manual', status: 'success', amount: '1800000' }]);
    assert.deepEqual(await ledger(ctx, paid.body.id), [
      { account: 'cash', debit: '1800000', credit: '0' },
      { account: 'room_revenue', debit: '0', credit: '1800000' },
    ]);
    const revenue = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/revenue`).auth(f.ownerToken, { type: 'bearer' }).expect(200);
    assert.equal(revenue.body.room_revenue, 1800000);
    // Recorded money is not cancelled away: the revenue would stay while the room is resold.
    const refused = await request(ctx.app).post(`/api/v1/bookings/${paid.body.id}/cancel`).auth(f.staffToken, { type: 'bearer' }).send({ version: paid.body.version });
    assert.equal(refused.status, 409);
    assert.match(refused.body.detail, /đã nhận tiền/);
    assert.deepEqual(await unavailable(ctx, f, 0, 10), [day(2), day(3)]);
  } finally { await ctx.close(); }
});

test('staff bookings check who may write, which rooms and which dates', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const body = { room_id: f.roomId, check_in: day(1), check_out: day(2), guest_name: 'X' };
    assert.equal((await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/bookings`).send(body)).status, 401);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await staffBooking(ctx, f, { check_in: day(1), check_out: day(2) }, outsider.token)).status, 403);
    // A room of another organization is not this org's to book.
    const otherOrg = randomUUID();
    await ctx.pool.query("INSERT INTO organizations(id,name,slug) VALUES($1,'Other','other')", [otherOrg]);
    const otherProperty = randomUUID(); const otherType = randomUUID(); const otherRoom = randomUUID();
    await ctx.pool.query(`INSERT INTO properties(id,org_id,name,slug,status) VALUES($1,$2,'Other','other-p','active')`, [otherProperty, otherOrg]);
    await ctx.pool.query(`INSERT INTO room_types(id,property_id,name,base_price,capacity_adults,capacity_children) VALUES($1,$2,'S',1,2,0)`, [otherType, otherProperty]);
    await ctx.pool.query("INSERT INTO rooms(id,room_type_id,code,status) VALUES($1,$2,'O1','active')", [otherRoom, otherType]);
    assert.equal((await staffBooking(ctx, f, { room_id: otherRoom, check_in: day(1), check_out: day(2) })).status, 422);
    assert.equal((await staffBooking(ctx, f, { check_in: day(2), check_out: day(2) })).status, 422);
    assert.equal((await staffBooking(ctx, f, { check_in: day(1), check_out: day(2), num_guests: 3 })).status, 422);
    assert.equal((await staffBooking(ctx, f, { check_in: day(1), check_out: day(2), total_amount: -1 })).status, 422);
    // A stay that already started can still be recorded, so the history and revenue are complete.
    assert.equal((await staffBooking(ctx, f, { check_in: day(-2), check_out: day(1) })).status, 201);
    // The nights are taken now, by staff or web alike.
    assert.equal((await staffBooking(ctx, f, { check_in: day(0), check_out: day(2) })).status, 409);
    assert.equal((await publicHold(ctx, f, 0, 2)).status, 409);
  } finally { await ctx.close(); }
});

test('blocked nights cannot be sold until the block is removed', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    assert.equal((await block(ctx, f, { start_date: day(5), end_date: day(5) })).status, 422);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await block(ctx, f, { start_date: day(5), end_date: day(7) }, outsider.token)).status, 403);
    const created = await block(ctx, f, { start_date: day(5), end_date: day(7), reason: 'Sửa máy lạnh' }).expect(201);
    assert.equal(created.body.reason, 'Sửa máy lạnh');
    assert.ok(created.body.created_by_user_id);
    assert.deepEqual(await unavailable(ctx, f, 0, 10), [day(5), day(6)]);
    assert.equal((await publicHold(ctx, f, 6, 8)).status, 409);
    assert.equal((await staffBooking(ctx, f, { check_in: day(4), check_out: day(6) })).status, 409);
    assert.equal((await publicHold(ctx, f, 7, 8)).status, 201); // the room opens again on end_date
    // A block cannot cover nights already sold.
    assert.equal((await block(ctx, f, { start_date: day(7), end_date: day(9) })).status, 409);
    const rooms = await request(ctx.app).get(`/api/v1/room-types/${f.roomTypeId}/available-rooms`).query({ check_in: day(5), check_out: day(6) }).expect(200);
    assert.deepEqual(rooms.body, []);

    const calendar = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0), to: day(10) })
      .auth(f.staffToken, { type: 'bearer' }).expect(200);
    assert.deepEqual(calendar.body.blocks.map((b: { id: string; room_id: string; start_date: string; end_date: string }) =>
      [b.id, b.room_id, b.start_date, b.end_date]), [[created.body.id, f.roomId, day(5), day(7)]]);

    assert.equal((await request(ctx.app).delete(`/api/v1/room-blocks/${created.body.id}`).auth(outsider.token, { type: 'bearer' })).status, 403);
    await request(ctx.app).delete(`/api/v1/room-blocks/${created.body.id}`).auth(f.staffToken, { type: 'bearer' }).expect(204);
    assert.equal((await request(ctx.app).delete(`/api/v1/room-blocks/${created.body.id}`).auth(f.staffToken, { type: 'bearer' })).status, 404);
    assert.equal((await publicHold(ctx, f, 5, 7)).status, 201);
  } finally { await ctx.close(); }
});

test('a monthly lease holds its unit through its end date, and cannot be signed over sold nights', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const signed = await lease(ctx, f, 10, 20).expect(201);
    // The lease's last day is still the tenant's night; the next morning the unit is free.
    assert.deepEqual(await unavailable(ctx, f, 19, 23), [day(19), day(20)]);
    assert.equal((await publicHold(ctx, f, 20, 22)).status, 409);
    assert.equal((await staffBooking(ctx, f, { check_in: day(8), check_out: day(11) })).status, 409);
    assert.equal((await publicHold(ctx, f, 21, 22)).status, 201);
    assert.equal((await block(ctx, f, { start_date: day(15), end_date: day(16) })).status, 409);
    // With a second unit of the same type, the search lists neither while the lease holds the property.
    await ctx.pool.query("INSERT INTO rooms(id,room_type_id,code,status) VALUES($1,$2,'T102','active')", [randomUUID(), f.roomTypeId]);
    const during = await request(ctx.app).get(`/api/v1/room-types/${f.roomTypeId}/available-rooms`).query({ check_in: day(12), check_out: day(14) });
    assert.equal(during.status, 200);
    assert.deepEqual(during.body, []);
    const after = await request(ctx.app).get(`/api/v1/room-types/${f.roomTypeId}/available-rooms`).query({ check_in: day(25), check_out: day(26) });
    assert.equal(after.body.length, 2);

    // Extending the lease into a sold night is refused; other edits still work.
    const extend = (end: number) => request(ctx.app).patch(`/api/v1/admin/leases/${signed.body.id}`)
      .auth(f.staffToken, { type: 'bearer' }).send({ end_date: day(end) });
    assert.equal((await extend(21)).status, 409);
    assert.equal((await extend(19)).body.end_date, day(19));
    assert.equal((await request(ctx.app).patch(`/api/v1/admin/leases/${signed.body.id}`).auth(f.staffToken, { type: 'bearer' })
      .send({ note: 'gia hạn' })).status, 200);
    // A new lease over a sold night, or one that ends before it starts, is refused.
    const overSold = await lease(ctx, f, 21, 40);
    assert.equal(overSold.status, 409);
    assert.match(overSold.body.detail, /booking BK[0-9A-Z]{8} \(\d\d\/\d\d\/\d{4} → /); // names the stay to look for
    assert.equal((await lease(ctx, f, 40, 39)).status, 422);

    const calendar = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0), to: day(30) })
      .auth(f.staffToken, { type: 'bearer' }).expect(200);
    assert.deepEqual(calendar.body.leases.map((l: { id: string; property_id: string; start_date: string; end_date: string }) =>
      [l.id, l.property_id, l.start_date, l.end_date]), [[signed.body.id, f.propertyId, day(10), day(19)]]);
  } finally { await ctx.close(); }
});

test('"Đã nhận tiền" also records money for a booking that was confirmed without payment', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const booked = (await staffBooking(ctx, f, { check_in: day(1), check_out: day(2) }).expect(201)).body;
    const pay = (version: number) => request(ctx.app).post(`/api/v1/bookings/${booked.id}/mark-paid`).auth(f.staffToken, { type: 'bearer' }).send({ version });
    const paid = await pay(booked.version).expect(200);
    assert.equal(paid.body.status, 'confirmed');
    assert.equal(paid.body.version, booked.version + 1);
    assert.deepEqual(await ledger(ctx, booked.id), [
      { account: 'cash', debit: '500000', credit: '0' },
      { account: 'room_revenue', debit: '0', credit: '500000' },
    ]);
    assert.equal((await pay(paid.body.version)).status, 409); // paid once only
    // A cancelled booking takes no payment.
    const other = (await staffBooking(ctx, f, { check_in: day(4), check_out: day(5) }).expect(201)).body;
    const cancelled = await request(ctx.app).post(`/api/v1/bookings/${other.id}/cancel`).auth(f.staffToken, { type: 'bearer' }).send({ version: other.version }).expect(200);
    assert.equal((await request(ctx.app).post(`/api/v1/bookings/${other.id}/mark-paid`).auth(f.staffToken, { type: 'bearer' }).send({ version: cancelled.body.version })).status, 409);
  } finally { await ctx.close(); }
});
