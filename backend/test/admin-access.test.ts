import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import type pg from 'pg';
import { makeUser, seedFixture, setupTest } from './helpers.js';
import { runGrantOwner } from '../src/db/grant-owner.js';

/** One organization with a property, inquiry, lease and tour service. */
async function seedOrg(pool: pg.Pool, label: string) {
  const orgId = randomUUID(); const propertyId = randomUUID();
  await pool.query('INSERT INTO organizations(id,name,slug) VALUES($1,$2,$3)', [orgId, `Org ${label}`, `org-${label}-${orgId.slice(0, 8)}`]);
  await pool.query(`INSERT INTO properties(id,org_id,name,slug,status,unit_code,bedrooms,bathrooms,max_guests)
    VALUES($1,$2,$3,$4,'active',$5,1,1,2)`, [propertyId, orgId, `Unit ${label}`, `unit-${propertyId}`, `U-${label}`]);
  const inquiry = (await pool.query(`INSERT INTO inquiries(org_id,property_id,guest_name,phone,zalo,guest_count,channel,stage)
    VALUES($1,$2,$3,'0900000000','0900000000',2,'zalo','new') RETURNING id`, [orgId, propertyId, `Guest ${label}`])).rows[0].id;
  const lease = (await pool.query(`INSERT INTO leases(org_id,property_id,guest_name,nationality,start_date,end_date,monthly_rent,residence_status,document_status)
    VALUES($1,$2,$3,'Việt Nam','2027-01-01','2027-06-01',1000000,'pending','complete') RETURNING id`, [orgId, propertyId, `Tenant ${label}`])).rows[0].id;
  const service = (await pool.query(`INSERT INTO tour_services(org_id,name,category,price,price_unit,is_active,sort_order)
    VALUES($1,$2,'Test',1000,'lần',true,0) RETURNING id`, [orgId, `Service ${label}`])).rows[0].id;
  return { orgId, propertyId, inquiry, lease, service };
}

test('admin route groups require the matching permission in the record organization', async () => {
  const ctx = await setupTest();
  try {
    const a = await seedOrg(ctx.pool, 'a');
    const b = await seedOrg(ctx.pool, 'b');
    const loner = await makeUser(ctx.pool, 'loner@example.com');
    const guest = await makeUser(ctx.pool, 'member@example.com', { orgId: a.orgId, role: 'guest_member' });
    const staff = await makeUser(ctx.pool, 'staff@example.com', { orgId: a.orgId, role: 'staff' });
    const owner = await makeUser(ctx.pool, 'owner@example.com', { orgId: a.orgId, role: 'owner' });
    const root = await makeUser(ctx.pool, 'root@example.com', { orgId: a.orgId, role: 'admin' });
    const as = (token: string) => ({ token, get: (path: string) => request(ctx.app).get(`/api/v1/admin${path}`).auth(token, { type: 'bearer' }),
      patch: (path: string, body: object) => request(ctx.app).patch(`/api/v1/admin${path}`).auth(token, { type: 'bearer' }).send(body) });

    const groups = [
      { name: 'inquiries', list: '/inquiries', one: `/inquiries/${a.inquiry}`, other: `/inquiries/${b.inquiry}`, write: { note: 'gọi lại' }, reader: staff, writer: staff },
      { name: 'leases', list: '/leases', one: null, other: `/leases/${b.lease}`, write: { note: 'gia hạn' }, reader: staff, writer: staff, patchOne: `/leases/${a.lease}` },
      { name: 'units', list: '/units', one: `/units/${a.propertyId}`, other: `/units/${b.propertyId}`, write: { description: 'mới' }, reader: staff, writer: owner },
      { name: 'services', list: '/services', one: null, other: `/services/${b.service}`, write: { price: '2000' }, reader: staff, writer: owner, patchOne: `/services/${a.service}` },
    ];
    for (const g of groups) {
      const patchPath = g.patchOne ?? g.one!;
      // No membership and a membership without the permission are both 403.
      assert.equal((await as(loner.token).get(g.list)).status, 403, `${g.name} loner list`);
      assert.equal((await as(guest.token).get(g.list)).status, 403, `${g.name} guest list`);
      assert.equal((await as(loner.token).patch(patchPath, g.write)).status, 403, `${g.name} loner write`);
      assert.equal((await as(guest.token).patch(patchPath, g.write)).status, 403, `${g.name} guest write`);
      if (g.one) assert.equal((await as(guest.token).get(g.one)).status, 403, `${g.name} guest read one`);
      // The right permission and system admin pass; lists only hold org A records.
      for (const user of [g.reader, root]) {
        const list = await as(user.token).get(g.list);
        assert.equal(list.status, 200, `${g.name} list`);
        assert.ok(list.body.length >= 1);
        assert.ok(list.body.every((row: { org_id: string }) => row.org_id === a.orgId), `${g.name} list excludes other orgs`);
        if (g.one) assert.equal((await as(user.token).get(g.one)).status, 200, `${g.name} read one`);
      }
      for (const user of [g.writer, root]) assert.equal((await as(user.token).patch(patchPath, g.write)).status, 200, `${g.name} write`);
      // Membership in org A grants nothing in org B, not even for org A's system admin.
      for (const user of [owner, root]) assert.equal((await as(user.token).patch(g.other, g.write)).status, 403, `${g.name} other org`);
    }
    // Units and services need property:write, which staff lacks.
    assert.equal((await as(staff.token).patch(`/units/${a.propertyId}`, { description: 'x' })).status, 403);
    assert.equal((await as(staff.token).patch(`/services/${a.service}`, { price: '1' })).status, 403);
    // Leases are created in the property's org with booking:write.
    const leaseBody = { property_id: b.propertyId, guest_name: 'X', start_date: '2027-01-01', end_date: '2027-02-01', monthly_rent: 1000 };
    assert.equal((await request(ctx.app).post('/api/v1/admin/leases').auth(staff.token, { type: 'bearer' }).send(leaseBody)).status, 403);
    assert.equal((await request(ctx.app).post('/api/v1/admin/leases').auth(staff.token, { type: 'bearer' }).send({ ...leaseBody, property_id: a.propertyId })).status, 201);
    assert.equal((await request(ctx.app).delete(`/api/v1/admin/services/${b.service}`).auth(owner.token, { type: 'bearer' })).status, 403);
  } finally { await ctx.close(); }
});

test('creating a tour service checks property:write on the fallback organization', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const body = { name: 'Airport', category: 'Transport', price: 1000 };
    const post = (token: string) => request(ctx.app).post('/api/v1/admin/services').auth(token, { type: 'bearer' }).send(body);
    assert.equal((await post(f.staffToken)).status, 403);
    const elsewhere = await seedOrg(ctx.pool, 'z');
    const outsideOwner = await makeUser(ctx.pool, 'z-owner@example.com', { orgId: elsewhere.orgId, role: 'owner' });
    // The fallback is the gaoji-house org; holding property:write elsewhere is not enough.
    await ctx.pool.query("UPDATE organizations SET slug='gaoji-house' WHERE id=$1", [f.orgId]);
    assert.equal((await post(outsideOwner.token)).status, 403);
    const created = await post(f.ownerToken);
    assert.equal(created.status, 201);
    assert.equal(created.body.org_id, f.orgId);
  } finally { await ctx.close(); }
});

test('grant-owner lets a locked-out account pass admin checks', async () => {
  const ctx = await setupTest();
  const log = console.log; console.log = () => {};
  try {
    const f = await seedFixture(ctx.pool);
    const user = await makeUser(ctx.pool, 'boss@example.com');
    const get = () => request(ctx.app).get('/api/v1/admin/inquiries').auth(user.token, { type: 'bearer' });
    assert.equal((await get()).status, 403);
    assert.equal(await runGrantOwner(ctx.pool, ['boss@example.com', `org-${f.orgId}`]), 0);
    assert.equal((await get()).status, 200);
    assert.equal(await runGrantOwner(ctx.pool, ['boss@example.com', `org-${f.orgId}`]), 0);
    assert.equal((await get()).status, 200);
  } finally { console.log = log; await ctx.close(); }
});
