import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, setupTest } from './helpers.js';
import { seed } from '../src/db/seed.js';
import { GAOJI_UNITS_SEED, SERVICE_SEED } from '../src/db/seed-data.js';
import { grantOwner } from '../src/modules/auth/service.js';

const count = async (pool: import('pg').Pool, sql: string) => (await pool.query(sql)).rows[0].n as number;

test('catalog seed gives a fresh database the public org and its apartments, with no accounts or guests', async () => {
  const ctx = await setupTest();
  try {
    await seed(ctx.pool, false, undefined, true);
    assert.deepEqual((await ctx.pool.query('SELECT slug FROM organizations')).rows, [{ slug: 'gaoji-house' }]);
    assert.equal(await count(ctx.pool, "SELECT count(*)::int n FROM properties WHERE status='active'"), GAOJI_UNITS_SEED.length);
    assert.equal(await count(ctx.pool, "SELECT count(*)::int n FROM rooms WHERE status='active'"), GAOJI_UNITS_SEED.length);
    assert.equal(await count(ctx.pool, 'SELECT count(*)::int n FROM tour_services'), SERVICE_SEED.length);
    for (const table of ['users', 'user_org_roles', 'inquiries', 'leases', 'bookings']) {
      assert.equal(await count(ctx.pool, `SELECT count(*)::int n FROM ${table}`), 0, table);
    }
    // Each apartment's guest limit is what the booking capacity check reads.
    const capacity = (await ctx.pool.query(`SELECT p.unit_code, rt.capacity_adults + rt.capacity_children AS guests
      FROM room_types rt JOIN properties p ON p.id=rt.property_id`)).rows;
    assert.deepEqual(Object.fromEntries(capacity.map(row => [row.unit_code, row.guests])),
      Object.fromEntries(GAOJI_UNITS_SEED.map(unit => [unit.unit_code, unit.max_guests])));

    const listed = await request(ctx.app).get('/api/v1/properties').expect(200);
    assert.equal(listed.body.length, GAOJI_UNITS_SEED.length);

    // The real admin, once registered, can be made owner of the org.
    await makeUser(ctx.pool, 'chu.nha@example.com');
    assert.equal((await grantOwner(ctx, 'chu.nha@example.com')).role, 'owner');
  } finally { await ctx.close(); }
});

test('catalog seed reruns without overwriting what the owner changed', async () => {
  const ctx = await setupTest();
  try {
    await seed(ctx.pool, false, undefined, true);
    for (const edit of [
      "UPDATE properties SET price_nightly=1999000, status='draft' WHERE unit_code='L1.29.08'",
      "UPDATE room_types SET capacity_adults=3 WHERE name LIKE '%(82 m²)'",
      'UPDATE tour_services SET price=150000 WHERE sort_order=1',
    ]) assert.equal((await ctx.pool.query(edit)).rowCount, 1, edit);
    const snapshot = async () => (await ctx.pool.query(`SELECT
      (SELECT json_agg(p ORDER BY unit_code) FROM (SELECT unit_code,status,price_nightly FROM properties) p) properties,
      (SELECT json_agg(t ORDER BY name) FROM (SELECT name,capacity_adults FROM room_types) t) room_types,
      (SELECT json_agg(s ORDER BY name) FROM (SELECT name,price FROM tour_services) s) services,
      (SELECT count(*)::int FROM rooms) rooms`)).rows[0];
    const before = await snapshot();
    await seed(ctx.pool, false, undefined, true);
    assert.deepEqual(await snapshot(), before);
  } finally { await ctx.close(); }
});
