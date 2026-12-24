import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { makeUser, RecordingNotifier, seedFixture, setupTest } from './helpers.js';
import { LIMITS, RateLimiter } from '../src/rate-limit.js';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('public sign-up is closed unless an operator turns it on', async () => {
  const ctx = await setupTest();
  try {
    const body = { email: 'stranger@example.com', password: 'password123', full_name: 'Stranger' };
    await request(ctx.app).post('/api/v1/auth/register').send(body).expect(403);
    assert.equal((await ctx.pool.query('SELECT count(*)::int n FROM users')).rows[0].n, 0);
  } finally { await ctx.close(); }
});

test('only system admins create organizations or hand out admin roles', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    const loner = await makeUser(ctx.pool, 'loner@example.com');
    const root = await makeUser(ctx.pool, 'root@example.com', { orgId: f.orgId, role: 'admin' });
    await request(ctx.app).post('/api/v1/orgs').auth(loner.token, { type: 'bearer' }).send({ name: 'Fake', slug: 'fake' }).expect(403);
    await request(ctx.app).post('/api/v1/orgs').auth(f.ownerToken, { type: 'bearer' }).send({ name: 'Fake', slug: 'fake' }).expect(403);
    // An owner cannot promote anyone, themselves included, to a role carrying system:admin.
    await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/members`).auth(f.ownerToken, { type: 'bearer' })
      .send({ email: 'owner@example.com', role_code: 'admin' }).expect(403);
    await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/members`).auth(f.ownerToken, { type: 'bearer' })
      .send({ email: 'loner@example.com', role_code: 'staff' }).expect(201);
    await request(ctx.app).post(`/api/v1/orgs/${f.orgId}/members`).auth(root.token, { type: 'bearer' })
      .send({ email: 'loner@example.com', role_code: 'admin' }).expect(201);
  } finally { await ctx.close(); }
});

test('units outside the public organization never reach the public site, bookings or inquiries', async () => {
  const ctx = await setupTest();
  try {
    const f = await seedFixture(ctx.pool);
    // A second organization with an active unit, as the old open sign-up allowed anyone to make.
    const otherOrg = randomUUID(); const propertyId = randomUUID(); const roomTypeId = randomUUID(); const roomId = randomUUID();
    await ctx.pool.query("INSERT INTO organizations(id,name,slug) VALUES($1,'Scam','scam')", [otherOrg]);
    await ctx.pool.query(`INSERT INTO properties(id,org_id,name,slug,status,unit_code,operational_status,bedrooms,bathrooms,max_guests)
      VALUES($1,$2,'Fake penthouse','fake','active','FAKE1','available',1,1,2)`, [propertyId, otherOrg]);
    await ctx.pool.query(`INSERT INTO room_types(id,property_id,name,base_price,capacity_adults,capacity_children) VALUES($1,$2,'Fake',100000,2,0)`, [roomTypeId, propertyId]);
    await ctx.pool.query("INSERT INTO rooms(id,room_type_id,code,status) VALUES($1,$2,'FAKE1','active')", [roomId, roomTypeId]);
    await ctx.pool.query(`INSERT INTO tour_services(org_id,name,category,price) VALUES($1,'Fake tour','Scam',1)`, [otherOrg]);

    const listed = (await request(ctx.app).get('/api/v1/properties').expect(200)).body as Array<{ id: string }>;
    assert.deepEqual(listed.map(p => p.id), [f.propertyId]);
    await request(ctx.app).get(`/api/v1/properties/${propertyId}`).expect(404);
    await request(ctx.app).get(`/api/v1/room-types/${roomTypeId}/quote?check_in=${day(1)}&check_out=${day(2)}`).expect(404);
    await request(ctx.app).post('/api/v1/bookings').send({ room_id: roomId, check_in: day(1), check_out: day(2),
      guest_name: 'Victim', guest_email: 'victim@example.com' }).expect(422);
    const services = (await request(ctx.app).get('/api/v1/services').expect(200)).body as Array<{ name: string }>;
    assert.equal(services.some(s => s.name === 'Fake tour'), false);
    // An inquiry naming the fake unit goes to Gao Ji House, not to the other organization.
    const inquiry = await request(ctx.app).post('/api/v1/inquiries').send({ guest_name: 'Guest', phone: '0900000000', unit_code: 'FAKE1' }).expect(201);
    const { rows: [row] } = await ctx.pool.query('SELECT org_id, property_id FROM inquiries WHERE id=$1', [inquiry.body.inquiry_id]);
    assert.deepEqual(row, { org_id: f.orgId, property_id: null });

    // A draft or inactive unit of the public organization is hidden too.
    await ctx.pool.query("UPDATE properties SET status='draft' WHERE id=$1", [f.propertyId]);
    assert.deepEqual((await request(ctx.app).get('/api/v1/properties').expect(200)).body, []);
    await request(ctx.app).get(`/api/v1/properties/${f.propertyId}`).expect(404);
    await request(ctx.app).post('/api/v1/bookings').send({ room_id: f.roomId, check_in: day(1), check_out: day(2),
      guest_name: 'Guest', guest_email: 'guest@example.com' }).expect(422);
  } finally { await ctx.close(); }
});

test('the inquiry honeypot answers bots like guests but stores and sends nothing', async () => {
  const notifier = new RecordingNotifier();
  const ctx = await setupTest({ notifier });
  try {
    await seedFixture(ctx.pool);
    const bot = await request(ctx.app).post('/api/v1/inquiries')
      .send({ guest_name: 'Bot', phone: '0900000000', website: 'http://spam.example' }).expect(201);
    assert.equal(bot.body.success, true);
    assert.match(bot.body.inquiry_id, /^[0-9a-f-]{36}$/);
    assert.equal((await ctx.pool.query('SELECT count(*)::int n FROM inquiries')).rows[0].n, 0);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(notifier.attempts, 0);
    await request(ctx.app).post('/api/v1/inquiries').send({ guest_name: 'Guest', phone: '0900000000', website: '' }).expect(201);
    assert.equal((await ctx.pool.query('SELECT count(*)::int n FROM inquiries')).rows[0].n, 1);
  } finally { await ctx.close(); }
});

test('login, inquiries and booking holds are rate limited per client', async () => {
  const ctx = await setupTest({ env: { HOMESTAY_TRUST_PROXY: 'true' } });
  try {
    const f = await seedFixture(ctx.pool);
    const from = (ip: string) => ({ 'X-Forwarded-For': ip });
    const login = (ip: string, email = 'owner@example.com') =>
      request(ctx.app).post('/api/v1/auth/login').set(from(ip)).send({ email, password: 'wrong-password' });
    for (let i = 0; i < LIMITS.login.max; i++) assert.equal((await login('203.0.113.1', `a${i}@example.com`)).status, 401);
    const blocked = await login('203.0.113.1', 'fresh@example.com');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    assert.equal((await login('203.0.113.2', 'fresh@example.com')).status, 401);
    // Guessing one account's password from many addresses hits the per-account limit.
    for (let i = 0; i < LIMITS.loginAccount.max; i++) assert.equal((await login(`198.51.100.${i}`, 'Owner@Example.com')).status, 401);
    assert.equal((await login('198.51.100.200', 'owner@example.com')).status, 429);
    // A display-name label does not open a fresh bucket for the same account.
    assert.equal((await login('198.51.100.201', 'any label <OWNER@example.com>')).status, 429);

    const inquiry = (ip: string) => request(ctx.app).post('/api/v1/inquiries').set(from(ip)).send({ guest_name: 'Spam', phone: '0900000000' });
    for (let i = 0; i < LIMITS.inquiry.max; i++) assert.equal((await inquiry('203.0.113.9')).status, 201);
    assert.equal((await inquiry('203.0.113.9')).status, 429);
    assert.equal((await inquiry('203.0.113.10')).status, 201);

    const hold = (ip: string, offset: number) => request(ctx.app).post('/api/v1/bookings').set(from(ip))
      .send({ room_id: f.roomId, check_in: day(offset), check_out: day(offset + 1), guest_name: 'Hoarder', guest_email: 'h@example.com' });
    for (let i = 0; i < LIMITS.booking.max; i++) assert.equal((await hold('203.0.113.20', 1 + i)).status, 201);
    assert.equal((await hold('203.0.113.20', 20)).status, 429);
  } finally { await ctx.close(); }
});

test('a configured proxy header picks the client address, and without trust X-Forwarded-For is ignored', async () => {
  const behindCloudflare = await setupTest({ env: { HOMESTAY_CLIENT_IP_HEADER: 'CF-Connecting-IP' } });
  try {
    const inquiry = (ip: string) => request(behindCloudflare.app).post('/api/v1/inquiries')
      .set('CF-Connecting-IP', ip).send({ guest_name: 'Guest', phone: '0900000000' });
    await seedFixture(behindCloudflare.pool);
    for (let i = 0; i < LIMITS.inquiry.max; i++) assert.equal((await inquiry('203.0.113.30')).status, 201);
    assert.equal((await inquiry('203.0.113.30')).status, 429);
    assert.equal((await inquiry('203.0.113.31')).status, 201);
  } finally { await behindCloudflare.close(); }
  const direct = await setupTest();
  try {
    await seedFixture(direct.pool);
    // A client cannot dodge the limit by inventing X-Forwarded-For when no proxy is trusted.
    const statuses = [];
    for (let i = 0; i <= LIMITS.inquiry.max; i++) {
      statuses.push((await request(direct.app).post('/api/v1/inquiries').set('X-Forwarded-For', `192.0.2.${i}`)
        .send({ guest_name: 'Guest', phone: '0900000000' })).status);
    }
    assert.equal(statuses.at(-1), 429);
  } finally { await direct.close(); }
});

test('the limiter window resets after it expires', () => {
  let now = 0;
  const limiter = new RateLimiter(() => now);
  const rule = { name: 't', windowMs: 1000, max: 2 };
  assert.equal(limiter.hit(rule, 'k'), 0);
  assert.equal(limiter.hit(rule, 'k'), 0);
  assert.equal(limiter.hit(rule, 'k'), 1);
  now = 1000;
  assert.equal(limiter.hit(rule, 'k'), 0);
});

test('the limiter keeps a bounded number of keys', () => {
  const limiter = new RateLimiter(() => 0, 100);
  const rule = { name: 't', windowMs: 60_000, max: 1 };
  for (let i = 0; i < 1000; i++) limiter.hit(rule, `ip-${i}`);
  assert.equal(limiter.size, 100);
  // The newest key keeps its count.
  assert.ok(limiter.hit(rule, 'ip-999') > 0);
});

test('API responses carry headers that stop sniffing and framing', async () => {
  const ctx = await setupTest();
  try {
    const response = await request(ctx.app).get('/health').expect(200);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['x-frame-options'], 'DENY');
    assert.match(response.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal(response.headers['x-powered-by'], undefined);
  } finally { await ctx.close(); }
});

test('production trusts one proxy hop by default so guests do not share one limit', async () => {
  const { loadConfig } = await import('../src/config.js');
  const base = { HOMESTAY_JWT_SECRET: 'x'.repeat(40), HOMESTAY_CORS_ORIGINS: '["https://gaojihouse.example"]' };
  assert.equal(loadConfig({ ...base, NODE_ENV: 'production' }).trustProxy, 1);
  assert.equal(loadConfig({ ...base, NODE_ENV: 'production', HOMESTAY_TRUST_PROXY: 'false' }).trustProxy, false);
  assert.equal(loadConfig(base).trustProxy, false);
  assert.equal(loadConfig(base).allowRegistration, false);
  assert.equal(loadConfig(base).publicOrgSlug, 'gaoji-house');
});

test('production refuses to start without the real site in HOMESTAY_CORS_ORIGINS', async () => {
  const { loadConfig } = await import('../src/config.js');
  const secret = { HOMESTAY_JWT_SECRET: 'x'.repeat(40) };
  assert.throws(() => loadConfig({ ...secret, NODE_ENV: 'production' }), /Set HOMESTAY_CORS_ORIGINS in production/);
  assert.deepEqual(
    loadConfig({ ...secret, NODE_ENV: 'production', HOMESTAY_CORS_ORIGINS: '["https://gaojihouse.example"]' }).corsOrigins,
    ['https://gaojihouse.example']);
  assert.throws(() => loadConfig({ ...secret, NODE_ENV: 'production', HOMESTAY_CORS_ORIGINS: '[]' }), /at least one origin/);
  // Development keeps the localhost default.
  assert.deepEqual(loadConfig(secret).corsOrigins, ['http://localhost:3000']);
});

test('HOMESTAY_CORS_ORIGINS entries must be bare origins that a browser Origin header can match', async () => {
  const { loadConfig } = await import('../src/config.js');
  const withOrigins = (...origins: string[]) => ({ HOMESTAY_CORS_ORIGINS: JSON.stringify(origins) });
  assert.deepEqual(loadConfig(withOrigins('https://gaojihouse.example', 'http://localhost:3000')).corsOrigins,
    ['https://gaojihouse.example', 'http://localhost:3000']);
  for (const bad of ['https://gaojihouse.example/', 'https://gaojihouse.example/admin', 'gaojihouse.example', 'HTTPS://GaoJiHouse.example']) {
    assert.throws(() => loadConfig(withOrigins(bad)), /must be an origin like https:\/\/example\.com/, bad);
  }
});

test('only the listed site gets the CORS header back', async () => {
  const ctx = await setupTest();
  try {
    const allowed = await request(ctx.app).get('/health').set('Origin', 'http://localhost:3000').expect(200);
    assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3000');
    const other = await request(ctx.app).get('/health').set('Origin', 'https://evil.example').expect(200);
    assert.equal(other.headers['access-control-allow-origin'], undefined);
  } finally { await ctx.close(); }
});
