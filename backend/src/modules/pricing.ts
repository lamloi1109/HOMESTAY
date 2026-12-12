import type { Express } from 'express';
import { z } from 'zod';
import { asyncRoute, dateOnly, HttpError, requirePermission, requireUser, uuid, validate, type AppContext, type User } from '../core.js';

/**
 * Price rules: nightly prices that replace a room type's base price on matching nights.
 * Booking creation already reads them (highest priority wins); this module lets staff manage them.
 * weekday_mask uses Monday = bit 0 … Sunday = bit 6, the encoding the booking price SQL expects.
 */
const ruleBody = z.object({
  name: z.string().trim().min(1).max(255),
  date_start: dateOnly.nullable().default(null),
  date_end: dateOnly.nullable().default(null),
  weekday_mask: z.number().int().min(1).max(127).nullable().default(null),
  price: z.number().int().positive().max(999_999_999_999),
  priority: z.number().int().min(-1000).max(1000).default(0),
}).refine(rule => !rule.date_start || !rule.date_end || rule.date_end >= rule.date_start, {
  message: 'date_end phải từ date_start trở đi', path: ['date_end'],
});
type RuleBody = z.infer<typeof ruleBody>;

const ruleFields = `id, room_type_id, name, date_start::text, date_end::text, weekday_mask, price::text, priority`;

async function roomTypeOrg(ctx: AppContext, roomTypeId: string): Promise<string> {
  const row = (await ctx.pool.query<{ org_id: string }>(
    'SELECT p.org_id FROM room_types rt JOIN properties p ON p.id=rt.property_id WHERE rt.id=$1', [roomTypeId])).rows[0];
  if (!row) throw new HttpError(404, 'Room type không tồn tại');
  return row.org_id;
}

async function ruleOrg(ctx: AppContext, ruleId: string): Promise<string> {
  const row = (await ctx.pool.query<{ org_id: string }>(`SELECT p.org_id FROM price_rules pr
    JOIN room_types rt ON rt.id=pr.room_type_id JOIN properties p ON p.id=rt.property_id WHERE pr.id=$1`, [ruleId])).rows[0];
  if (!row) throw new HttpError(404, 'Quy tắc giá không tồn tại');
  return row.org_id;
}

const values = (rule: RuleBody) => [rule.name, rule.date_start, rule.date_end, rule.weekday_mask, rule.price, rule.priority];

export async function orgPricing(ctx: AppContext, orgId: string) {
  return (await ctx.pool.query(`
    SELECT rt.id, rt.name, rt.base_price::text AS base_price,
      json_build_object('id', p.id, 'name', p.name) AS property,
      coalesce((SELECT json_agg(r ORDER BY r.priority DESC, r.created_at DESC) FROM (
        SELECT ${ruleFields}, created_at FROM price_rules WHERE room_type_id=rt.id
      ) r), '[]'::json) AS price_rules
    FROM room_types rt JOIN properties p ON p.id=rt.property_id
    WHERE p.org_id=$1 ORDER BY p.name, p.id, rt.name, rt.id`, [orgId])).rows.map(row => ({
    ...row, price_rules: (row.price_rules as Array<Record<string, unknown>>).map(({ created_at: _createdAt, ...rule }) => rule),
  }));
}

export function registerPricing(app: Express, ctx: AppContext): void {
  const authorize = async (user: User, orgId: string) => requirePermission(ctx, user, orgId, 'property:write');

  app.get('/api/v1/orgs/:org_id/pricing', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const orgId = validate(uuid, req.params.org_id);
    await requirePermission(ctx, user, orgId, 'property:read');
    res.json(await orgPricing(ctx, orgId));
  }));
  app.post('/api/v1/room-types/:room_type_id/price-rules', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const roomTypeId = validate(uuid, req.params.room_type_id);
    await authorize(user, await roomTypeOrg(ctx, roomTypeId));
    const rule = validate(ruleBody, req.body);
    res.status(201).json((await ctx.pool.query(`INSERT INTO price_rules (room_type_id,name,date_start,date_end,weekday_mask,price,priority)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${ruleFields}`, [roomTypeId, ...values(rule)])).rows[0]);
  }));
  app.put('/api/v1/price-rules/:rule_id', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const ruleId = validate(uuid, req.params.rule_id);
    await authorize(user, await ruleOrg(ctx, ruleId));
    const rule = validate(ruleBody, req.body);
    const updated = (await ctx.pool.query(`UPDATE price_rules SET name=$2,date_start=$3,date_end=$4,weekday_mask=$5,price=$6,priority=$7,updated_at=now()
      WHERE id=$1 RETURNING ${ruleFields}`, [ruleId, ...values(rule)])).rows[0];
    if (!updated) throw new HttpError(404, 'Quy tắc giá không tồn tại');
    res.json(updated);
  }));
  app.delete('/api/v1/price-rules/:rule_id', asyncRoute(async (req, res) => {
    const user = await requireUser(ctx, req);
    const ruleId = validate(uuid, req.params.rule_id);
    await authorize(user, await ruleOrg(ctx, ruleId));
    await ctx.pool.query('DELETE FROM price_rules WHERE id=$1', [ruleId]);
    res.status(204).end();
  }));
}

