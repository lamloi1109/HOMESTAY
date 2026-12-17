import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { formatNotification } from '../src/notifier.js';
import { RecordingNotifier, seedFixture, setupTest } from './helpers.js';

test('a guest can leave a WeChat ID instead of a phone number, in their own language', async () => {
  const notifier = new RecordingNotifier();
  const ctx = await setupTest({ notifier, env: { HOMESTAY_RATE_LIMIT: 'off' } });
  try {
    const f = await seedFixture(ctx.pool);
    const send = (body: Record<string, unknown>) => request(ctx.app).post('/api/v1/inquiries').send({ guest_name: '陈伟', ...body });

    const wechatOnly = await send({ phone: '  ', wechat: ' chenwei_88 ', language: 'cn' }).expect(201);
    const row = (await ctx.pool.query('SELECT phone,zalo,wechat,language FROM inquiries WHERE id=$1', [wechatOnly.body.inquiry_id])).rows[0];
    assert.deepEqual(row, { phone: null, zalo: null, wechat: 'chenwei_88', language: 'cn' });
    await notifier.settle(1);
    assert.equal(notifier.events[0].type, 'inquiry_created');
    const text = formatNotification(notifier.events[0]);
    assert.match(text, /SĐT: —/);
    assert.match(text, /WeChat: chenwei_88/);
    assert.match(text, /Ngôn ngữ web khách dùng: Tiếng Trung \(giản thể\)/);

    // Phone only still works as before, and fills Zalo from the phone.
    const phoneOnly = await send({ phone: '0901234567' }).expect(201);
    assert.deepEqual((await ctx.pool.query('SELECT phone,zalo,wechat,language FROM inquiries WHERE id=$1', [phoneOnly.body.inquiry_id])).rows[0],
      { phone: '0901234567', zalo: '0901234567', wechat: null, language: null });

    // Neither contact, a short phone or an unknown language are refused.
    assert.equal((await send({})).status, 422);
    assert.equal((await send({ phone: '', wechat: '' })).status, 422);
    assert.equal((await send({ phone: '123', wechat: 'chenwei_88' })).status, 422);
    assert.equal((await send({ wechat: 'x', language: 'fr' })).status, 422);
    // The phone rule counts digits, so dashes and spaces don't pad a short number.
    assert.equal((await send({ phone: '1-2-3-4-5' })).status, 422);
    const spaced = await send({ phone: '+84 90 123 4567', wechat: '   ' }).expect(201);
    assert.deepEqual((await ctx.pool.query('SELECT phone,wechat FROM inquiries WHERE id=$1', [spaced.body.inquiry_id])).rows[0],
      { phone: '+84 90 123 4567', wechat: null });

    // The database itself refuses a row with no way to reach the guest.
    await assert.rejects(ctx.pool.query("INSERT INTO inquiries (org_id, guest_name, channel, stage) VALUES ($1, 'x', 'web_form', 'new')", [f.orgId]),
      /ck_inquiries_contact/);

    // Staff can find the inquiry by its WeChat ID.
    const found = await request(ctx.app).get('/api/v1/admin/inquiries').query({ search: 'chenwei' }).auth(f.staffToken, { type: 'bearer' }).expect(200);
    assert.deepEqual(found.body.map((item: { wechat: string }) => item.wechat), ['chenwei_88']);
  } finally { await ctx.close(); }
});
