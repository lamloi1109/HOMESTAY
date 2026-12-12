import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { setupTest, seedFixture } from './helpers.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('a quote lists each night with the price rule that applies and matches the booking total', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    await ctx.pool.query(`INSERT INTO price_rules (room_type_id,name,date_start,date_end,price,priority) VALUES ($1,'holiday',$2,$2,765432,10)`, [f.roomTypeId, day(2)]);
    const quote = await request(ctx.app).get(`/api/v1/room-types/${f.roomTypeId}/quote`).query({ check_in: day(1), check_out: day(4) });
    assert.equal(quote.status, 200);
    assert.deepEqual(quote.body, {
      room_type_id: f.roomTypeId,
      check_in: day(1),
      check_out: day(4),
      nights: [{ night: day(1), price: '500000' }, { night: day(2), price: '765432' }, { night: day(3), price: '500000' }],
      total_amount: '1765432',
      currency: 'VND',
    });
    const booking = await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(1), check_out: day(4), guest_name: 'Guest', guest_email: 'g@example.com' });
    assert.equal(booking.body.total_amount, quote.body.total_amount);
  } finally { await ctx.close(); }
});

test('a quote rejects the same stays a booking rejects', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const quote = (query: Record<string, string>) => request(ctx.app).get(`/api/v1/room-types/${f.roomTypeId}/quote`).query(query);
    for (const query of [{ check_in: day(2), check_out: day(2) }, { check_in: day(-1), check_out: day(1) }, { check_in: day(1), check_out: day(40) }, { check_in: 'bad', check_out: day(2) }]) {
      assert.equal((await quote(query)).status, 422, JSON.stringify(query));
    }
    const missing = await request(ctx.app).get('/api/v1/room-types/00000000-0000-0000-0000-000000000000/quote').query({ check_in: day(1), check_out: day(2) });
    assert.equal(missing.status, 404);
  } finally { await ctx.close(); }
});
