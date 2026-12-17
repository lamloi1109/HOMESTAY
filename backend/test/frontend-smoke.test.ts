import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { setupTest, seedFixture } from './helpers.js';

test('the actual frontend client browses and reserves through Express without accepting offline fallback data', async () => {
  const ctx = await setupTest();
  const server = ctx.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  process.env.NEXT_PUBLIC_API_URL = `http://127.0.0.1:${address.port}`;
  try {
    const f = await seedFixture(ctx.pool);
    const client = await import(new URL('../../frontend/src/lib/api.ts', import.meta.url).href);
    const properties = await client.fetchProperties();
    assert.equal(properties.length, 1);
    assert.equal(properties[0].id, f.propertyId);
    const detail = await client.fetchPropertyDetail(f.propertyId);
    assert.equal(detail.room_types[0].rooms[0].id, f.roomId);
    const check_in = new Date(Date.now()+86400000).toISOString().slice(0,10);
    const check_out = new Date(Date.now()+2*86400000).toISOString().slice(0,10);
    const rooms = await client.fetchAvailableRooms(f.roomTypeId, check_in, check_out);
    assert.equal(rooms[0].id, f.roomId);
    const booking = await client.createBooking({room_id:f.roomId,check_in,check_out,guest_name:'Frontend Guest',guest_email:'frontend@example.com',num_guests:2});
    assert.equal(booking.total_amount, '500000');
    assert.equal((await client.fetchBookingByCode(booking.code)).id, booking.id);
    // The booking page's payment block, built from the real pending booking the API returned.
    const vietqr = await import(new URL('../../frontend/src/lib/vietqr.ts', import.meta.url).href);
    const fetched = await client.fetchBookingByCode(booking.code);
    const qr = vietqr.paymentInfo(fetched, { bankBin: '970436', accountNo: '0123456789', accountName: 'GAOJI HOUSE' });
    assert.equal(qr.kind, 'qr');
    assert.equal(qr.imageUrl, `https://img.vietqr.io/image/970436-0123456789-compact2.png?amount=500000&addInfo=${booking.code}&accountName=GAOJI+HOUSE`);
    assert.deepEqual([qr.accountNo, qr.accountName, qr.amount, qr.note], ['0123456789', 'GAOJI HOUSE', 500000, booking.code]);
    assert.deepEqual(vietqr.paymentInfo(fetched, {}), { kind: 'contact', amount: 500000, note: booking.code });
    assert.equal(vietqr.paymentInfo({ ...fetched, status: 'confirmed' }, { bankBin: '970436', accountNo: '1', accountName: 'A' }), null);
    assert.deepEqual(await client.fetchAvailableRooms(f.roomTypeId,check_in,check_out), []);
    const inquiry = await client.createInquiry({guest_name:'Visitor',phone:'0123456789',property_id:f.propertyId});
    assert.equal(inquiry.success, true);
    await assert.rejects(client.createBooking({room_id:f.roomId,check_in,check_out,guest_name:'Conflict',guest_email:'conflict@example.com',num_guests:2}), {status:409});
  } finally {
    delete process.env.NEXT_PUBLIC_API_URL;
    await new Promise<void>((resolve,reject) => { server.close(error => error ? reject(error) : resolve()); });
    await ctx.close();
  }
});

test('the admin calendar module lays out a real calendar response and offers the right booking actions', async () => {
  const ctx = await setupTest();
  const server = ctx.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const f = await seedFixture(ctx.pool);
    const calendar = await import(new URL('../../frontend/src/app/admin/_lib/calendar.ts', import.meta.url).href);
    const today = calendar.vietnamToday();
    const made = await fetch(`${base}/api/v1/bookings`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: f.roomId, check_in: calendar.addDays(today, 2), check_out: calendar.addDays(today, 4), guest_name: 'Panel Guest', guest_email: 'panel@example.com', guest_phone: '0911222333', num_guests: 2 }) });
    assert.equal(made.status, 201);
    const auth = { Authorization: `Bearer ${f.ownerToken}` };
    const load = async () => (await fetch(`${base}/api/v1/orgs/${f.orgId}/calendar?from=${today}&to=${calendar.addDays(today, 14)}`, { headers: auth })).json();
    let data = await load();
    const [group] = calendar.groupRooms(data.rooms);
    assert.equal(group.property.name, 'Test Property');
    const [bar] = calendar.bookingBars(data.bookings, f.roomId, today);
    assert.deepEqual([bar.column, bar.span], [3, 2]);
    let panel = calendar.bookingPanel(bar.booking, data.rooms[0], today);
    const rows = Object.fromEntries(panel.rows.map((row: { label: string; value: string }) => [row.label, row.value]));
    assert.equal(rows['Khách'], 'Panel Guest');
    assert.equal(rows['Điện thoại'], '0911222333');
    assert.equal(rows['Tổng tiền'], '1.000.000 đ');
    assert.ok(rows['Giữ chỗ đến']);
    assert.equal(rows['Thanh toán'], 'Chưa nhận tiền');
    assert.deepEqual(panel.actions.map((a: { action: string }) => a.action), ['mark-paid', 'cancel']);

    // Running the panel's action with the booking's version moves it on; check-in then waits for the arrival date.
    const paid = await fetch(`${base}/api/v1/bookings/${bar.booking.id}/mark-paid`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ version: bar.booking.version }) });
    assert.equal(paid.status, 200);
    data = await load();
    panel = calendar.bookingPanel(data.bookings[0], data.rooms[0], today);
    // Paid now, so it can no longer be cancelled from the panel.
    assert.deepEqual(panel.actions.map((a: { action: string; disabledReason?: string }) => [a.action, Boolean(a.disabledReason)]), [['check-in', true]]);
  } finally {
    await new Promise<void>((resolve,reject) => { server.close(error => error ? reject(error) : resolve()); });
    await ctx.close();
  }
});
