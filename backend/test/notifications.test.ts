import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { RecordingNotifier, seedFixture, setupTest } from './helpers.js';
import { formatNotification, TelegramNotifier } from '../src/notifier.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('inquiries, new holds and cancellations notify the owner with their details; expiry is silent', async () => {
  const notifier = new RecordingNotifier();
  const ctx = await setupTest({ notifier, env: { HOMESTAY_INTERNAL_TOKEN: 'secret' } });
  try {
    const f = await seedFixture(ctx.pool);
    await request(ctx.app).post('/api/v1/inquiries').send({ guest_name: ' Lan ', phone: '0901234567', zalo: '0907654321', property_id: f.propertyId, checkin_date: day(5), channel: 'zalo' }).expect(201);
    await notifier.settle(1);
    assert.deepEqual(notifier.events, [{ type: 'inquiry_created', guest_name: 'Lan', phone: '0901234567', zalo: '0907654321', wechat: null, language: null,
      unit_code: 'T101', property_name: 'Test Property', checkin_date: day(5), channel: 'zalo' }]);

    const made = await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(1), check_out: day(3), guest_name: 'Minh', guest_email: 'm@example.com', guest_phone: '0911111111' }).expect(201);
    await notifier.settle(2);
    assert.deepEqual(notifier.events[1], { type: 'booking_created', code: made.body.code, guest_name: 'Minh', guest_phone: '0911111111',
      room_code: 'T101', property_name: 'Test Property', check_in: day(1), check_out: day(3), total_amount: '1000000', currency: 'VND', note: null });

    await request(ctx.app).post(`/api/v1/bookings/${made.body.id}/cancel`).auth(f.ownerToken, { type: 'bearer' }).send({ version: 0 }).expect(200);
    await notifier.settle(3);
    assert.equal(notifier.events[2]!.type, 'booking_cancelled');
    assert.equal((notifier.events[2] as { code: string }).code, made.body.code);

    // A failed cancel (stale version) and an expiring hold send nothing.
    await request(ctx.app).post(`/api/v1/bookings/${made.body.id}/cancel`).auth(f.ownerToken, { type: 'bearer' }).send({ version: 0 }).expect(409);
    const stale = await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(4), check_out: day(5), guest_name: 'Ha', guest_email: 'h@example.com' }).expect(201);
    await notifier.settle(4);
    await ctx.pool.query("UPDATE bookings SET expires_at=now()-interval '1 minute' WHERE id=$1", [stale.body.id]);
    assert.deepEqual((await request(ctx.app).post('/api/v1/internal/expire-bookings').set('X-Internal-Token', 'secret')).body, { expired: 1 });
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(notifier.attempts, 4);
  } finally { await ctx.close(); }
});

test('a failing notifier never changes the HTTP result', async () => {
  const notifier = new RecordingNotifier(true);
  const ctx = await setupTest({ notifier });
  const error = console.error; const logged: unknown[] = [];
  console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    const f = await seedFixture(ctx.pool);
    const inquiry = await request(ctx.app).post('/api/v1/inquiries').send({ guest_name: 'Lan', phone: '0901234567' });
    assert.equal(inquiry.status, 201);
    assert.equal(inquiry.body.success, true);
    const made = await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(1), check_out: day(2), guest_name: 'Minh', guest_email: 'm@example.com' });
    assert.equal(made.status, 201);
    const cancelled = await request(ctx.app).post(`/api/v1/bookings/${made.body.id}/cancel`).auth(f.ownerToken, { type: 'bearer' }).send({ version: 0 });
    assert.equal(cancelled.status, 200);
    await notifier.settle(3);
    assert.equal(logged.length, 3);
    assert.equal((await ctx.pool.query('SELECT count(*)::int n FROM bookings')).rows[0].n, 1);
  } finally { console.error = error; await ctx.close(); }
});

test('Telegram messages are Vietnamese plain text without links, and the bot token stays out of errors', async () => {
  const calls: Array<{ url: string; body: { chat_id: string; text: string } }> = [];
  const ok = new TelegramNotifier('123:SECRET', '-100', (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response('{}', { status: 200 });
  }) as typeof fetch);
  const event = { type: 'booking_created' as const, code: 'BKABCDEFGH', guest_name: 'Minh', guest_phone: null, room_code: 'P1.27.10',
    property_name: 'Park 1', check_in: '2027-01-02', check_out: '2027-01-05', total_amount: '6300000', currency: 'VND', note: null };
  await ok.notify(event);
  assert.equal(calls[0]!.url, 'https://api.telegram.org/bot123:SECRET/sendMessage');
  assert.equal(calls[0]!.body.chat_id, '-100');
  assert.equal(calls[0]!.body.text, formatNotification(event));
  assert.match(calls[0]!.body.text, /Mã: BKABCDEFGH/);
  assert.match(calls[0]!.body.text, /02\/01\/2027 → 05\/01\/2027 \(3 đêm\)/);
  assert.match(calls[0]!.body.text, /6\.300\.000 VND/);
  assert.doesNotMatch(calls[0]!.body.text, /https?:/);
  const down = new TelegramNotifier('123:SECRET', '-100', (async () => new Response('no', { status: 502 })) as typeof fetch);
  await assert.rejects(down.notify(event), (error: Error) => !error.message.includes('SECRET') && error.message.includes('502'));
  const inquiryText = formatNotification({ type: 'inquiry_created', guest_name: 'Lan', phone: '0901', zalo: null, unit_code: null, property_name: null, checkin_date: null, channel: 'web_form' });
  assert.match(inquiryText, /Căn: Chưa chọn căn/);
  assert.match(inquiryText, /Kênh: Form web/);
});
