import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, seedFixture, setupTest } from './helpers.js';
import { vietnamDateOf, vietnamToday } from '../src/modules/booking/service.js';

const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

test('check-in and check-out move a confirmed stay through arrival and departure', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const today = (await ctx.pool.query<{ d: string }>(`SELECT ${vietnamToday}::text d`)).rows[0]!.d;
    const made = await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: shift(today, 1), check_out: shift(today, 4), guest_name: 'Guest', guest_email: 'g@example.com' }).expect(201);
    const id = made.body.id;
    const post = (action: string, version: number, token = f.staffToken) =>
      request(ctx.app).post(`/api/v1/bookings/${id}/${action}`).auth(token, { type: 'bearer' }).send({ version });

    // pending cannot check in or out
    assert.equal((await post('check-in', 0)).status, 409);
    assert.equal((await post('check-out', 0)).status, 409);
    await post('confirm', 0).expect(200);

    // Arrival is tomorrow in Vietnam time: too early, with a specific message.
    const early = await post('check-in', 1);
    assert.equal(early.status, 409);
    assert.equal(early.body.detail, 'chưa tới ngày nhận phòng');

    // Move the stay so it starts today (Vietnam): check-in now allowed. Stale version and permissions first.
    await ctx.pool.query('UPDATE bookings SET check_in=$2, check_out=$3 WHERE id=$1', [id, today, shift(today, 3)]);
    await ctx.pool.query('DELETE FROM booking_nights WHERE booking_id=$1', [id]);
    await ctx.pool.query(`INSERT INTO booking_nights(id,booking_id,room_id,night,price)
      SELECT gen_random_uuid(),$1,$2,n::date,500000 FROM generate_series($3::date,$3::date+2,'1 day') n`, [id, f.roomId, today]);
    assert.equal((await post('check-in', 0)).status, 409);
    assert.equal((await request(ctx.app).post(`/api/v1/bookings/${id}/check-in`).send({ version: 1 })).status, 401);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await post('check-in', 1, outsider.token)).status, 403);
    assert.equal((await request(ctx.app).post('/api/v1/bookings/00000000-0000-4000-8000-000000000000/check-in').auth(f.staffToken, { type: 'bearer' }).send({ version: 0 })).status, 404);
    const checkedIn = await post('check-in', 1).expect(200);
    assert.equal(checkedIn.body.status, 'checked_in');
    assert.equal(checkedIn.body.version, 2);
    assert.equal((await post('check-in', 2)).status, 409);
    assert.equal((await post('cancel', 2)).status, 409);

    // Nights stay occupied while checked in.
    const nights = await request(ctx.app).get(`/api/v1/rooms/${f.roomId}/availability`).query({ from: today, to: shift(today, 3) });
    assert.deepEqual(nights.body.unavailable_nights, [today, shift(today, 1), shift(today, 2)]);

    assert.equal((await post('check-out', 1)).status, 409);
    const out = await post('check-out', 2).expect(200);
    assert.equal(out.body.status, 'checked_out');
    assert.equal(out.body.version, 3);
    assert.equal((await post('check-out', 3)).status, 409);
    // Leaving early releases tonight and later nights so the room can be booked again.
    await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: shift(today, 1), check_out: shift(today, 3), guest_name: 'Next', guest_email: 'n@example.com' }).expect(201);
  } finally { await ctx.close(); }
});

test('the check-in date is judged in Vietnam time, not UTC', async () => {
  const ctx = await setupTest();
  try {
    const at = async (instant: string) => (await ctx.pool.query<{ d: string }>(`SELECT ${vietnamDateOf('$1::timestamptz')}::text d`, [instant])).rows[0]!.d;
    // 16:59 UTC is 23:59 in Vietnam (same day); 17:00 UTC is already the next day there.
    assert.equal(await at('2026-12-12T16:59:59Z'), '2026-12-12');
    assert.equal(await at('2026-12-12T17:00:00Z'), '2026-12-13');
    assert.equal(await at('2026-12-31T23:30:00+07:00'), '2026-12-31');
  } finally { await ctx.close(); }
});
