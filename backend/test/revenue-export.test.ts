import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, seedFixture, setupTest } from './helpers.js';
import { csvCell, leaseRentInMonth } from '../src/modules/revenue.js';

type Ctx = Awaited<ReturnType<typeof setupTest>>;
type Fixture = Awaited<ReturnType<typeof seedFixture>>;

const paidStay = async (ctx: Ctx, f: Fixture, body: Record<string, unknown>, recordedAt: string) => {
  const created = await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/bookings`).auth(f.staffToken, { type: 'bearer' })
    .send({ room_id: f.roomId, guest_phone: '0900000000', num_guests: 1, paid: true, ...body }).expect(201);
  // Pretend the money was recorded at a given moment, to test month boundaries.
  await ctx.pool.query('UPDATE ledger_entries SET created_at=$2 WHERE booking_id=$1', [created.body.id, recordedAt]);
  return created.body;
};
const monthly = (ctx: Ctx, f: Fixture, month: string, token = f.ownerToken) =>
  request(ctx.app).get(`/api/v1/orgs/${f.orgId}/revenue/monthly`).query({ month }).auth(token, { type: 'bearer' });

test('monthly revenue splits money received for nightly stays from monthly rent due by contract', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    // 23:30 on 31 Jan in Vietnam is still January there, although it is 16:30 UTC.
    const jan = await paidStay(ctx, f, { guest_name: 'Chen Wei', check_in: '2030-01-30', check_out: '2030-02-01', total_amount: 1800000, channel: 'wechat' }, '2030-01-31T16:30:00Z');
    // 00:30 on 1 Feb in Vietnam is February, although it is 31 Jan UTC.
    await paidStay(ctx, f, { guest_name: 'Feb guest', check_in: '2030-02-03', check_out: '2030-02-04', total_amount: 600000 }, '2030-01-31T17:30:00Z');
    // Not paid: no money recorded, not in the report.
    await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/bookings`).auth(f.staffToken, { type: 'bearer' })
      .send({ room_id: f.roomId, guest_name: 'Unpaid', check_in: '2030-01-15', check_out: '2030-01-17' }).expect(201);
    const lease = (body: Record<string, unknown>) => request(ctx.app).post('/api/v1/admin/leases').auth(f.staffToken, { type: 'bearer' })
      .send({ property_id: f.propertyId, monthly_rent: 31000000, ...body }).expect(201);
    await lease({ guest_name: '=HYPERLINK("http://x")', start_date: '2029-12-01', end_date: '2030-01-10' });
    await lease({ guest_name: 'Outside', start_date: '2030-03-01', end_date: '2030-05-31' });

    const report = (await monthly(ctx, f, '2030-01').expect(200)).body;
    assert.equal(report.month, '2030-01');
    assert.equal(report.currency, 'VND');
    assert.equal(report.nightly.total, 1800000);
    assert.deepEqual(report.nightly.rows.map((row: Record<string, unknown>) => [row.booking_code, row.guest_name, row.room_code, row.nights, row.channel, row.provider, row.recorded_on, row.amount]),
      [[jan.code, 'Chen Wei', 'T101', 2, 'wechat', 'manual', '2030-01-31', 1800000]]);
    // 10 of 31 January days at 31.000.000 a month.
    assert.equal(report.monthly.total, 10000000);
    assert.deepEqual(report.monthly.rows.map((row: Record<string, unknown>) => [row.guest_name, row.days, row.monthly_rent, row.amount]),
      [['=HYPERLINK("http://x")', 10, 31000000, 10000000]]);
    assert.equal((await monthly(ctx, f, '2030-02').expect(200)).body.nightly.total, 600000);

    const csv = await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/revenue/monthly.csv`).query({ month: '2030-01' })
      .auth(f.ownerToken, { type: 'bearer' }).buffer(true).parse((res, done) => {
        const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => done(null, Buffer.concat(chunks)));
      }).expect(200);
    assert.match(String(csv.headers['content-type']), /^text\/csv; charset=utf-8/);
    assert.match(String(csv.headers['content-disposition']), /attachment; filename="doanh-thu-2030-01\.csv"/);
    const body = csv.body as Buffer;
    assert.deepEqual([...body.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const text = body.subarray(3).toString('utf8');
    assert.match(text, /^Loại,Trạng thái,Mã booking,Căn,Phòng,Khách,/);
    assert.match(text, new RegExp(`\r\nTheo đêm,Đã thu,${jan.code},[^,]+,T101,Chen Wei,2030-01-30,2030-02-01,2,WeChat,Nhân viên ghi,2030-01-31,,1800000\r\n`));
    assert.match(text, /Theo tháng,Tạm tính,,[^,]+,,"'=HYPERLINK\(""http:\/\/x""\)",2029-12-01,2030-01-10,10,,,,31000000,10000000\r\n/);
    // A cell that Excel would run as a formula is neutralised.
    assert.match(text, /"'=HYPERLINK\(""http:\/\/x""\)"/);
    assert.match(text, /Tổng thuê theo đêm \(đã thu\),+1800000/);
    assert.match(text, /Tổng thuê theo tháng \(tạm tính theo hợp đồng\),+10000000/);

    assert.equal((await monthly(ctx, f, '2030-01', f.staffToken)).status, 403);
    assert.equal((await monthly(ctx, f, '2030-13')).status, 422);
    assert.equal((await monthly(ctx, f, '2030-1')).status, 422);
    assert.equal((await monthly(ctx, f, '0000-01')).status, 422);
    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/revenue/monthly.csv`).query({ month: '2030-01' }).auth(f.staffToken, { type: 'bearer' })).status, 403);
    assert.equal((await request(ctx.app).get(`/api/v1/orgs/${f.orgId}/revenue/monthly`).query({ month: '2030-01' })).status, 401);
    // An owner of another org sees nothing here.
    const otherOrg = (await ctx.pool.query<{ id: string }>(`INSERT INTO organizations(id,name,slug) VALUES (gen_random_uuid(),'Khác','khac') RETURNING id`)).rows[0].id;
    const other = await makeUser(ctx.pool, 'other-owner@example.com', { orgId: otherOrg, role: 'owner' });
    assert.equal((await monthly(ctx, f, '2030-01', other.token)).status, 403);
    // A month with nothing recorded is empty, not an error.
    const empty = (await monthly(ctx, f, '2031-07').expect(200)).body;
    assert.deepEqual([empty.nightly.total, empty.nightly.rows, empty.monthly.total, empty.monthly.rows], [0, [], 0, []]);
  } finally { await ctx.close(); }
});

test('a lease adds up to its contract however its months fall', () => {
  const months = (from: string, count: number) => Array.from({ length: count }, (_, i) => {
    const index = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1 + i;
    return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;
  });
  // A year from 15 Jan: thirteen calendar months, exactly twelve rents.
  const year = { start_date: '2030-01-15', end_date: '2031-01-14', monthly_rent: 31000000 };
  const parts = months('2030-01', 13).map(month => leaseRentInMonth(year, month));
  assert.ok(Math.abs(parts.reduce((sum, part) => sum + part.amount, 0) - 12 * 31000000) <= 13);
  assert.deepEqual(parts[0], { days: 17, amount: 17000000 });
  // February: 14 days of the 15 Jan period (31 days) and 14 of the 15 Feb period (28 days).
  assert.deepEqual(parts[1], { days: 28, amount: Math.round(31000000 * 14 / 31 + 31000000 * 14 / 28) });
  // A lease starting on the 31st keeps its periods on month ends.
  const endOfMonth = { start_date: '2030-01-31', end_date: '2030-04-29', monthly_rent: 9000000 };
  const total = months('2030-01', 4).reduce((sum, month) => sum + leaseRentInMonth(endOfMonth, month).amount, 0);
  assert.ok(Math.abs(total - 3 * 9000000) <= 4);
  // A whole calendar month, a leap-year February and a one-day lease.
  assert.deepEqual(leaseRentInMonth({ start_date: '2030-01-01', end_date: '2030-12-31', monthly_rent: 5000000 }, '2030-06'), { days: 30, amount: 5000000 });
  assert.deepEqual(leaseRentInMonth({ start_date: '2032-02-01', end_date: '2032-02-29', monthly_rent: 2900000 }, '2032-02'), { days: 29, amount: 2900000 });
  assert.deepEqual(leaseRentInMonth({ start_date: '2030-03-10', end_date: '2030-03-10', monthly_rent: 3100000 }, '2030-03'), { days: 1, amount: 100000 });
  assert.deepEqual(leaseRentInMonth(year, '2031-02'), { days: 0, amount: 0 });
});

test('csv cells that a spreadsheet would run are neutralised, numbers stay numbers', () => {
  for (const value of ['=1+1', '+84900', '-2', '@SUM(A1)', '\tx', '\rx', ' =x', '＝1']) assert.ok(csvCell(value).startsWith(`"'`) || csvCell(value).startsWith("'"), value);
  assert.equal(csvCell(-50000), '-50000');
  assert.equal(csvCell(1800000), '1800000');
  assert.equal(csvCell('Chen, Wei'), '"Chen, Wei"');
  assert.equal(csvCell(null), '');
});
