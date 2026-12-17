import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, seedFixture, setupTest } from './helpers.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('the org calendar returns rooms and the stays overlapping the range, by status', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const secondRoom = randomUUID();
    await ctx.pool.query("INSERT INTO rooms(id,room_type_id,code,status) VALUES($1,$2,'T102','active')", [secondRoom, f.roomTypeId]);
    const hold = async (room: string, from: number, to: number) => (await request(ctx.app).post('/api/v1/bookings')
      .send({ room_id: room, check_in: day(from), check_out: day(to), guest_name: `G${from}`, guest_email: 'g@example.com', guest_phone: '0900' }).expect(201)).body;
    const act = (id: string, action: string, version: number) =>
      request(ctx.app).post(`/api/v1/bookings/${id}/${action}`).auth(f.staffToken, { type: 'bearer' }).send({ version }).expect(200);

    const endsAtFrom = await hold(f.roomId, 1, 3);      // checks out on the first day of the range: excluded
    const pending = await hold(f.roomId, 3, 5);         // inside: pending, unexpired
    const confirmed = await hold(secondRoom, 4, 9);     // runs past the end: included
    await act(confirmed.id, 'confirm', 0);
    const startsAtTo = await hold(f.roomId, 10, 12);    // checks in on `to`: excluded
    const cancelled = await hold(f.roomId, 6, 7);
    await act(cancelled.id, 'cancel', 0);
    const expired = await hold(f.roomId, 7, 8);
    await ctx.pool.query("UPDATE bookings SET expires_at=now()-interval '1 minute' WHERE id=$1", [expired.id]);
    const checkedIn = await hold(f.roomId, 8, 9);
    await act(checkedIn.id, 'confirm', 0);
    await ctx.pool.query("UPDATE bookings SET status='checked_in' WHERE id=$1", [checkedIn.id]);
    const checkedOut = await hold(secondRoom, 9, 10);
    await act(checkedOut.id, 'confirm', 0);
    await ctx.pool.query("UPDATE bookings SET status='checked_out' WHERE id=$1", [checkedOut.id]);
    // A finished stay whose money was recorded leaves the calendar; one still unpaid stays so it is not forgotten.
    const paidOut = await hold(f.roomId, 5, 6);
    await act(paidOut.id, 'mark-paid', 0);
    await ctx.pool.query("UPDATE bookings SET status='checked_out' WHERE id=$1", [paidOut.id]);

    const response = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(3), to: day(10) })
      .auth(f.staffToken, { type: 'bearer' }).expect(200);
    assert.deepEqual(response.body.rooms.map((r: { code: string }) => r.code), ['T101', 'T102']);
    assert.deepEqual(response.body.rooms[0].room_type, { id: f.roomTypeId, name: 'Standard' });
    assert.deepEqual(response.body.rooms[0].property, { id: f.propertyId, name: 'Test Property' });
    assert.deepEqual(response.body.bookings.map((b: { id: string }) => b.id).sort(), [pending.id, confirmed.id, checkedIn.id, checkedOut.id].sort());
    const shown = response.body.bookings.find((b: { id: string }) => b.id === pending.id);
    assert.equal(shown.guest_phone, '0900');
    assert.equal(shown.status, 'pending');
    assert.equal(shown.version, 0);
    assert.ok(![endsAtFrom.id, startsAtTo.id, cancelled.id, expired.id, paidOut.id].some(id => response.body.bookings.some((b: { id: string }) => b.id === id)));
  } finally { await ctx.close(); }
});

test('the calendar range is limited to 62 days and needs booking:read in the org', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const get = (from: string, to: string, token = f.staffToken) =>
      request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from, to }).auth(token, { type: 'bearer' });
    assert.equal((await get(day(0), day(62))).status, 200);
    assert.equal((await get(day(-30), day(-16))).status, 200); // the past is allowed
    assert.equal((await get(day(0), day(63))).status, 422);
    assert.equal((await get(day(5), day(5))).status, 422);
    assert.equal((await get(day(5), day(1))).status, 422);
    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0) }).auth(f.staffToken, { type: 'bearer' })).status, 422);
    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0), to: day(1) })).status, 401);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await get(day(0), day(14), outsider.token)).status, 403);
    const guest = await makeUser(ctx.pool, 'member@example.com', { orgId: f.orgId, role: 'guest_member' });
    assert.equal((await get(day(0), day(14), guest.token)).status, 403);
  } finally { await ctx.close(); }
});
