import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, RecordingNotifier, seedFixture, setupTest } from './helpers.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('mark-paid records one manual payment and confirms the hold in one step', async () => {
  const notifier = new RecordingNotifier();
  const ctx = await setupTest({ notifier });
  try {
    const f = await seedFixture(ctx.pool);
    const hold = (offset: number) => request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(offset), check_out: day(offset + 2), guest_name: 'Guest', guest_email: 'g@example.com' }).expect(201);
    const pay = (id: string, version: number, token = f.staffToken) =>
      request(ctx.app).post(`/api/v1/bookings/${id}/mark-paid`).auth(token, { type: 'bearer' }).send({ version });
    const payments = async (id: string) => (await ctx.pool.query('SELECT provider,status,amount::text,currency FROM payments WHERE booking_id=$1', [id])).rows;

    const booking = (await hold(1)).body;
    await notifier.settle(1);
    assert.equal((await request(ctx.app).post(`/api/v1/bookings/${booking.id}/mark-paid`).send({ version: 0 })).status, 401);
    const outsider = await makeUser(ctx.pool, 'outsider@example.com');
    assert.equal((await pay(booking.id, 0, outsider.token)).status, 403);
    assert.equal((await pay('00000000-0000-4000-8000-000000000000', 0)).status, 404);
    assert.equal((await pay(booking.id, 3)).status, 409);
    assert.deepEqual(await payments(booking.id), []);

    const paid = await pay(booking.id, 0).expect(200);
    assert.equal(paid.body.status, 'confirmed');
    assert.equal(paid.body.expires_at, null);
    assert.equal(paid.body.version, 1);
    assert.deepEqual(await payments(booking.id), [{ provider: 'manual', status: 'success', amount: '1000000', currency: 'VND' }]);
    await notifier.settle(2);
    assert.equal(notifier.events[1]!.type, 'booking_paid');
    assert.equal((notifier.events[1] as { code: string }).code, booking.code);

    // Paying twice is a conflict, with the current version too, and leaves a single payment.
    assert.equal((await pay(booking.id, 1)).status, 409);
    assert.equal((await payments(booking.id)).length, 1);

    // An expired hold cannot be paid, and nothing is written.
    const late = (await hold(5)).body;
    await ctx.pool.query("UPDATE bookings SET expires_at=now()-interval '1 minute' WHERE id=$1", [late.id]);
    assert.equal((await pay(late.id, 0)).status, 409);
    assert.deepEqual(await payments(late.id), []);
    assert.equal((await request(ctx.app).get(`/api/v1/bookings/${late.code}`)).body.status, 'pending'); // not confirmed

    // A payment that already exists (e.g. recorded elsewhere) blocks mark-paid without confirming.
    const prepaid = (await hold(8)).body;
    await ctx.pool.query(`INSERT INTO payments(booking_id,provider,status,amount,currency) VALUES($1,'vnpay','pending',1000000,'VND')`, [prepaid.id]);
    assert.equal((await pay(prepaid.id, 0)).status, 409);
    assert.equal((await request(ctx.app).get(`/api/v1/bookings/${prepaid.code}`)).body.status, 'pending');

    // A failed online attempt does not count: staff can still record the money, which replaces that row.
    const retried = (await hold(12)).body;
    await ctx.pool.query(`INSERT INTO payments(booking_id,provider,status,amount,currency) VALUES($1,'momo','failed',1000000,'VND')`, [retried.id]);
    await pay(retried.id, 0).expect(200);
    assert.deepEqual(await payments(retried.id), [{ provider: 'manual', status: 'success', amount: '1000000', currency: 'VND' }]);
    assert.equal((await ctx.pool.query("SELECT count(*)::int AS n FROM ledger_entries WHERE booking_id=$1", [retried.id])).rows[0].n, 2);

    // The existing manual confirm also tells the owner the booking is paid/confirmed.
    const before = notifier.attempts;
    await request(ctx.app).post(`/api/v1/bookings/${prepaid.id}/confirm`).auth(f.staffToken, { type: 'bearer' }).send({ version: 0 }).expect(200);
    await notifier.settle(before + 1);
    assert.equal(notifier.events.at(-1)!.type, 'booking_paid');
  } finally { await ctx.close(); }
});
