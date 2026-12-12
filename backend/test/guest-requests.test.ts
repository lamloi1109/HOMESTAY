import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { RecordingNotifier, seedFixture, setupTest } from './helpers.js';
import { formatNotification } from '../src/notifier.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('a guest request is kept and reaches the owner alert and the admin calendar, not the public booking', async () => {
  const notifier = new RecordingNotifier();
  const ctx = await setupTest({ notifier });
  try {
    const f = await seedFixture(ctx.pool);
    const made = await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(1), check_out: day(2),
      guest_name: 'Wei', guest_email: 'wei@example.com', note: '  Nhận phòng sớm lúc 10h, cần nôi em bé  ' }).expect(201);
    assert.equal('note' in made.body, false);
    await notifier.settle(1);
    assert.equal((notifier.events[0] as { note: string | null }).note, 'Nhận phòng sớm lúc 10h, cần nôi em bé');
    const calendar = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0), to: day(7) }).auth(f.staffToken, { type: 'bearer' });
    assert.equal(calendar.body.bookings[0].note, 'Nhận phòng sớm lúc 10h, cần nôi em bé');
    assert.equal('note' in (await request(ctx.app).get(`/api/v1/bookings/${made.body.code}`)).body, false);

    await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(3), check_out: day(4),
      guest_name: 'Lan', guest_email: 'lan@example.com', note: '   ' }).expect(201);
    const later = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/calendar`).query({ from: day(0), to: day(7) }).auth(f.staffToken, { type: 'bearer' });
    assert.equal(later.body.bookings[1].note, null);
  } finally { await ctx.close(); }
});

test('a hold for more guests than the room type sleeps is refused', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool); // Standard: 2 adults, 0 children
    const body = { room_id: f.roomId, check_in: day(1), check_out: day(2), guest_name: 'Group', guest_email: 'g@example.com' };
    const tooMany = await request(ctx.app).post('/api/v1/bookings').send({ ...body, num_guests: 3 });
    assert.equal(tooMany.status, 422);
    assert.equal(tooMany.body.detail, 'tối đa 2 khách cho loại phòng này');
    assert.equal((await request(ctx.app).post('/api/v1/bookings').send({ ...body, num_guests: 2 })).status, 201);
  } finally { await ctx.close(); }
});

test('the new-booking alert shows the request on its own line only when there is one', () => {
  const base = { type: 'booking_created' as const, code: 'BKAAAA2222', guest_name: 'Wei', guest_phone: null, room_code: 'T101',
    property_name: 'Gao Ji', check_in: '2027-01-01', check_out: '2027-01-03', total_amount: '1000000', currency: 'VND' };
  assert.match(formatNotification({ ...base, note: 'Đón sân bay' }), /\nGhi chú: Đón sân bay$/);
  assert.doesNotMatch(formatNotification({ ...base, note: null }), /Ghi chú/);
  assert.doesNotMatch(formatNotification({ ...base, type: 'booking_cancelled', note: 'Đón sân bay' }), /Ghi chú/);
});
