import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, seedFixture, setupTest } from './helpers.js';
import { runGrantOwner } from '../src/db/grant-owner.js';

test('GET /auth/me/orgs lists the caller memberships and leaves /auth/me unchanged', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const mine = await request(ctx.app).get('/api/v1/auth/me/orgs').auth(f.ownerToken, { type: 'bearer' }).expect(200);
    assert.deepEqual(mine.body, [{ org_id: f.orgId, slug: `org-${f.orgId}`, name: 'Test Org', role_code: 'owner',
      permissions: ['property:read', 'property:write', 'booking:read', 'booking:write', 'revenue:read', 'org:manage'] }]);
    const loner = await makeUser(ctx.pool, 'loner@example.com');
    assert.deepEqual((await request(ctx.app).get('/api/v1/auth/me/orgs').auth(loner.token, { type: 'bearer' }).expect(200)).body, []);
    const me = await request(ctx.app).get('/api/v1/auth/me').auth(f.ownerToken, { type: 'bearer' }).expect(200);
    assert.deepEqual(Object.keys(me.body).sort(), ['email', 'full_name', 'id', 'phone']);
    await request(ctx.app).get('/api/v1/auth/me/orgs').expect(401);
  } finally { await ctx.close(); }
});

test('grant-owner assigns the owner role idempotently and fails clearly for unknown email or org', async () => {
  const ctx = await setupTest();
  const errors: string[] = [];
  const originalError = console.error; const originalLog = console.log;
  console.error = (message: string) => { errors.push(message); };
  console.log = () => {};
  try {
    const f = await seedFixture(ctx.pool);
    const slug = `org-${f.orgId}`;
    const user = await makeUser(ctx.pool, 'locked@example.com');
    assert.equal(await runGrantOwner(ctx.pool, ['locked@example.com', slug]), 0);
    assert.equal(await runGrantOwner(ctx.pool, ['Locked@Example.com', slug]), 0);
    const orgs = await request(ctx.app).get('/api/v1/auth/me/orgs').auth(user.token, { type: 'bearer' }).expect(200);
    assert.deepEqual(orgs.body.map((o: { role_code: string }) => o.role_code), ['owner']);
    assert.equal((await ctx.pool.query('SELECT count(*)::int n FROM user_org_roles WHERE user_id=$1', [user.id])).rows[0].n, 1);
    // A staff member is promoted; a system admin is never demoted.
    assert.equal(await runGrantOwner(ctx.pool, ['staff@example.com', slug]), 0);
    const admin = await makeUser(ctx.pool, 'root@example.com', { orgId: f.orgId, role: 'admin' });
    assert.equal(await runGrantOwner(ctx.pool, ['root@example.com', slug]), 0);
    // A custom role is protected too when it carries system:admin.
    await ctx.pool.query(`INSERT INTO roles(code,name,permissions) VALUES('ops_root','Ops root','["booking:read","system:admin"]'::jsonb)`);
    const ops = await makeUser(ctx.pool, 'ops@example.com', { orgId: f.orgId, role: 'ops_root' });
    assert.equal(await runGrantOwner(ctx.pool, ['ops@example.com', slug]), 0);
    const roles = await ctx.pool.query(`SELECT u.email, r.code FROM user_org_roles m JOIN users u ON u.id=m.user_id
      JOIN roles r ON r.id=m.role_id WHERE m.user_id = ANY($1::uuid[]) ORDER BY u.email`, [[f.staffId, admin.id, ops.id]]);
    assert.deepEqual(roles.rows, [{ email: 'ops@example.com', code: 'ops_root' }, { email: 'root@example.com', code: 'admin' }, { email: 'staff@example.com', code: 'owner' }]);
    assert.equal(await runGrantOwner(ctx.pool, ['nobody@example.com', slug]), 1);
    assert.equal(await runGrantOwner(ctx.pool, ['locked@example.com', 'missing-org']), 1);
    assert.equal(await runGrantOwner(ctx.pool, []), 2);
    assert.ok(errors.some(e => e.includes('missing-org')));
  } finally {
    console.error = originalError; console.log = originalLog;
    await ctx.close();
  }
});
