import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, setupTest, seedFixture } from './helpers.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const book = (app: unknown, roomId: string, from: number, to: number) => request(app as never).post('/api/v1/bookings')
  .send({ room_id: roomId, check_in: day(from), check_out: day(to), guest_name: 'Guest', guest_email: 'g@example.com' });

test('an owner manages seasonal price rules that change what new bookings cost', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const owner = (r: request.Test) => r.auth(f.ownerToken, { type: 'bearer' });
    const created = await owner(request(ctx.app).post(`/api/v1/room-types/${f.roomTypeId}/price-rules`))
      .send({ name: 'Tết', date_start: day(5), date_end: day(6), price: 800000, priority: 10 });
    assert.equal(created.status, 201);
    assert.deepEqual({ ...created.body, id: undefined }, {
      id: undefined, room_type_id: f.roomTypeId, name: 'Tết', date_start: day(5), date_end: day(6), weekday_mask: null, price: '800000', priority: 10,
    });
    assert.equal((await book(ctx.app, f.roomId, 4, 7)).body.total_amount, '2100000');

    const listed = await owner(request(ctx.app).get(`/api/v1/orgs/${f.orgId}/pricing`));
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body, [{
      id: f.roomTypeId, name: 'Standard', base_price: '500000', property: { id: f.propertyId, name: 'Test Property' },
      price_rules: [created.body],
    }]);

    const updated = await owner(request(ctx.app).put(`/api/v1/price-rules/${created.body.id}`))
      .send({ name: 'Tết (cả tuần)', date_start: day(8), date_end: day(14), weekday_mask: 127, price: 900000, priority: 20 });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.price, '900000');
    assert.equal(updated.body.weekday_mask, 127);
    assert.equal((await book(ctx.app, f.roomId, 8, 10)).body.total_amount, '1800000');

    assert.equal((await owner(request(ctx.app).delete(`/api/v1/price-rules/${created.body.id}`))).status, 204);
    assert.deepEqual((await owner(request(ctx.app).get(`/api/v1/orgs/${f.orgId}/pricing`))).body[0].price_rules, []);
    assert.equal((await book(ctx.app, f.roomId, 11, 12)).body.total_amount, '500000');
    assert.equal((await owner(request(ctx.app).delete(`/api/v1/price-rules/${created.body.id}`))).status, 404);
  } finally { await ctx.close(); }
});

test('price rules reject impossible ranges, weekdays and prices', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const valid = { name: 'Cuối tuần', weekday_mask: 0b1100000, price: 650000 };
    for (const change of [{ name: '' }, { date_start: day(3), date_end: day(2) }, { weekday_mask: 0 }, { weekday_mask: 128 }, { price: 0 }, { price: 1.5 }, { date_start: '2030-02-30' }]) {
      const result = await request(ctx.app).post(`/api/v1/room-types/${f.roomTypeId}/price-rules`).auth(f.ownerToken, { type: 'bearer' }).send({ ...valid, ...change });
      assert.equal(result.status, 422, JSON.stringify(change));
    }
    const weekend = await request(ctx.app).post(`/api/v1/room-types/${f.roomTypeId}/price-rules`).auth(f.ownerToken, { type: 'bearer' }).send(valid);
    assert.equal(weekend.status, 201);
    assert.equal(weekend.body.priority, 0);
    assert.equal(weekend.body.date_start, null);
  } finally { await ctx.close(); }
});

test('staff can read prices but only property writers in the same org can change them', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const otherOrg = (await ctx.pool.query<{ id: string }>("INSERT INTO organizations(name,slug) VALUES('Other','other-org') RETURNING id")).rows[0]!.id;
    const other = { ownerToken: (await makeUser(ctx.pool, 'other-owner@example.com', { orgId: otherOrg, role: 'owner' })).token };
    const body = { name: 'Lễ', date_start: day(3), date_end: day(3), price: 700000 };
    const rule = (await request(ctx.app).post(`/api/v1/room-types/${f.roomTypeId}/price-rules`).auth(f.ownerToken, { type: 'bearer' }).send(body)).body;

    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/pricing`)).status, 401);
    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/pricing`).auth(f.staffToken, { type: 'bearer' })).status, 200);
    for (const attempt of [
      request(ctx.app).post(`/api/v1/room-types/${f.roomTypeId}/price-rules`).send(body),
      request(ctx.app).put(`/api/v1/price-rules/${rule.id}`).send(body),
      request(ctx.app).delete(`/api/v1/price-rules/${rule.id}`),
    ]) {
      assert.equal((await attempt.auth(f.staffToken, { type: 'bearer' })).status, 403);
    }
    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/pricing`).auth(other.ownerToken, { type: 'bearer' })).status, 403);
    assert.equal((await request(ctx.app).put(`/api/v1/price-rules/${rule.id}`).auth(other.ownerToken, { type: 'bearer' }).send(body)).status, 403);
    const stranger = await makeUser(ctx.pool, 'stranger@example.com');
    assert.equal((await request(ctx.app).post(`/api/v1/room-types/${f.roomTypeId}/price-rules`).auth(stranger.token, { type: 'bearer' }).send(body)).status, 403);
    assert.equal((await request(ctx.app).post('/api/v1/room-types/00000000-0000-0000-0000-000000000000/price-rules').auth(f.ownerToken, { type: 'bearer' }).send(body)).status, 404);
    assert.equal((await request(ctx.app).put('/api/v1/price-rules/00000000-0000-0000-0000-000000000000').auth(f.ownerToken, { type: 'bearer' }).send(body)).status, 404);
  } finally { await ctx.close(); }
});
