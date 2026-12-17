import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { type AppContext, asyncRoute, HttpError, requireAnyOrg, requirePermission, requireUser, transaction, validate, type User } from '../core.js';
import { assertLeaseNightsFree } from './booking/service.js';
import { dateOnly, getProperty, insertRow, money, optionalText, propertyDetail, propertyFields, unitUpdate, updateRow, uuid } from './catalog.js';
import type { StorageService } from './storage.js';
import { publish } from '../notifier.js';

const channel = z.enum(['zalo', 'phone', 'web_form', 'wechat', 'email']);
const stage = z.enum(['new', 'talking', 'hold', 'won', 'lost']);
const residence = z.enum(['registered', 'pending', 'expired']);
const document = z.enum(['complete', 'missing']);
const queryInt = z.union([z.string().regex(/^[+-]?\d+$/).transform(Number), z.number().int()]).pipe(z.number().int());
// A guest leaves a phone number, a WeChat ID, or both; blank strings count as missing.
const blankToNull = (value: unknown) => typeof value === 'string' && !value.trim() ? null : value;
const inquiryCreate = z.object({guest_name: z.string().trim().min(1).max(255), phone: z.preprocess(blankToNull, z.string().trim().max(32).refine(s => s.replace(/\D/g, '').length >= 8, 'Số điện thoại cần ít nhất 8 chữ số').nullable().optional()), wechat: z.preprocess(blankToNull, z.string().trim().min(1).max(64).nullable().optional()), language: z.enum(['vi', 'en', 'cn', 'tw']).nullable().optional(), zalo: optionalText, email: optionalText, property_id: uuid.nullable().optional(), unit_code: optionalText, checkin_date: dateOnly.nullable().optional(), rental_term: optionalText, guest_count: z.number().int().min(1).max(20).default(2), note: optionalText, channel: channel.default('web_form'),
  // Honeypot: the form hides this field from people; anything in it means a bot filled the form.
  website: z.string().max(500).optional()}).refine(data => Boolean(data.phone || data.wechat), {message: 'Cần số điện thoại hoặc WeChat', path: ['phone']});
const inquiryUpdate = z.object({stage: stage.nullable().optional(), note: optionalText, assigned_to_user_id: uuid.nullable().optional(), rental_term: optionalText, checkin_date: dateOnly.nullable().optional()});
const inquiryQuery = z.object({stage: stage.optional(), channel: channel.optional(), search: z.string().optional(), limit: queryInt.pipe(z.number().min(1).max(100)).default(50), offset: queryInt.pipe(z.number().min(0)).default(0)});
const serviceCreate = z.object({name: z.string().min(1).max(255), category: z.string().min(1).max(120), price: money.refine(s => Number(s) >= 0), price_unit: z.string().max(64).default('lần'), description: optionalText, icon: optionalText, is_active: z.boolean().default(true), sort_order: z.number().int().default(0)});
const serviceUpdate = z.object({name: optionalText, category: optionalText, price: money.nullable().optional(), price_unit: optionalText, description: optionalText, icon: optionalText, is_active: z.boolean().nullable().optional(), sort_order: z.number().int().nullable().optional()});
const leaseCreate = z.object({property_id: uuid, guest_name: z.string().min(1).max(255), nationality: z.string().max(120).default('Việt Nam'), phone: z.string().max(32).nullable().optional(), start_date: dateOnly, end_date: dateOnly, monthly_rent: money.refine(s => Math.round(Number(s)) > 0), residence_status: residence.default('pending'), document_status: document.default('complete'), note: optionalText});
const leaseUpdate = z.object({guest_name: optionalText, nationality: optionalText, phone: optionalText, start_date: dateOnly.nullable().optional(), end_date: dateOnly.nullable().optional(), monthly_rent: money.nullable().optional(), residence_status: residence.nullable().optional(), document_status: document.nullable().optional(), note: optionalText});
const inquirySelect = 'SELECT i.*,p.unit_code,p.name AS property_name FROM inquiries i LEFT JOIN properties p ON p.id=i.property_id';
const unitMissing = 'Căn hộ không tồn tại';
const utcToday = "(now() AT TIME ZONE 'UTC')::date";
const leaseSelect = `SELECT l.*,p.unit_code,p.name AS property_name,(l.end_date-${utcToday})::integer AS days_remaining FROM leases l LEFT JOIN properties p ON p.id=l.property_id`;
const serviceFields = 'id,org_id,name,category,price,price_unit,description,icon,is_active,sort_order,created_at,updated_at';

const shiftDay = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const dayBefore = (iso: string) => shiftDay(iso, -1);
const dayAfter = (iso: string) => shiftDay(iso, 1);

const SUCCESS_MESSAGE = 'Yêu cầu của bạn đã được tiếp nhận thành công. Gao Ji House sẽ liên hệ phản hồi qua Zalo / Số điện thoại trong vòng 2 giờ.';

async function defaultOrg(ctx: AppContext, status: number, message: string): Promise<string> {
  // Only the public organization; never fall back to whichever organization happens to exist.
  const org = (await ctx.pool.query('SELECT id FROM organizations WHERE slug=$1', [ctx.config.publicOrgSlug])).rows[0];
  if (!org) throw new HttpError(status, message);
  return org.id;
}
async function inquiryById(ctx: AppContext, id: string) {
  const row = (await ctx.pool.query(`${inquirySelect} WHERE i.id=$1`, [id])).rows[0];
  if (!row) throw new HttpError(404, 'Không tìm thấy yêu cầu tư vấn');
  return row;
}
async function leaseById(ctx: AppContext, id: string) {
  const row = (await ctx.pool.query(`${leaseSelect} WHERE l.id=$1`, [id])).rows[0];
  if (!row) throw new HttpError(404, 'Hợp đồng không tồn tại');
  return row;
}

export class CrmService {
  constructor(private readonly ctx: AppContext, private readonly storage: StorageService) {}
  async createInquiry(data: z.infer<typeof inquiryCreate>) {
    // A bot gets the same answer as a guest, so it has no reason to retry; nothing is stored or sent.
    if (data.website?.trim()) return {success: true, message: SUCCESS_MESSAGE, inquiry_id: randomUUID()};
    // Inquiries attach only to units the public site shows.
    const publicUnit = `status='active' AND org_id=(SELECT id FROM organizations WHERE slug=$2)`;
    let prop;
    if (data.property_id) prop = (await this.ctx.pool.query(`SELECT id,org_id FROM properties WHERE id=$1 AND ${publicUnit}`, [data.property_id, this.ctx.config.publicOrgSlug])).rows[0];
    else if (data.unit_code) prop = (await this.ctx.pool.query(`SELECT id,org_id FROM properties WHERE unit_code=$1 AND ${publicUnit}`, [data.unit_code, this.ctx.config.publicOrgSlug])).rows[0];
    const orgId = prop?.org_id ?? await defaultOrg(this.ctx, 500, 'Chưa cấu hình tổ chức Gaoji House trong hệ thống.');
    const row = await insertRow(this.ctx.pool, 'inquiries', {org_id: orgId, property_id: prop?.id ?? null, guest_name: data.guest_name.trim(), phone: data.phone ?? null, wechat: data.wechat ?? null, language: data.language ?? null, zalo: data.zalo ? data.zalo.trim() : data.phone ?? null, email: data.email ? data.email.trim() : null, checkin_date: data.checkin_date ?? null, rental_term: data.rental_term ?? null, guest_count: data.guest_count, note: data.note ?? null, channel: data.channel, stage: 'new'});
    publish(this.ctx.notifier, async () => {
      const inquiry = await inquiryById(this.ctx, row.id);
      return {type: 'inquiry_created', guest_name: inquiry.guest_name, phone: inquiry.phone, zalo: inquiry.zalo, wechat: inquiry.wechat, language: inquiry.language,
        unit_code: inquiry.unit_code, property_name: inquiry.property_name, checkin_date: inquiry.checkin_date, channel: inquiry.channel};
    });
    return {success: true, message: SUCCESS_MESSAGE, inquiry_id: row.id};
  }
  async listInquiries(user: User, q: z.infer<typeof inquiryQuery>) {
    const params: unknown[] = [await requireAnyOrg(this.ctx, user, 'booking:read')]; const conditions: string[] = ['i.org_id=ANY($1::uuid[])'];
    if (q.stage) {params.push(q.stage); conditions.push(`i.stage=$${params.length}`);}
    if (q.channel) {params.push(q.channel); conditions.push(`i.channel=$${params.length}`);}
    if (q.search?.trim()) {params.push(`%${q.search.trim()}%`); conditions.push(`(i.guest_name ILIKE $${params.length} OR i.phone ILIKE $${params.length} OR i.zalo ILIKE $${params.length} OR i.wechat ILIKE $${params.length} OR i.email ILIKE $${params.length})`);}
    params.push(q.limit, q.offset);
    const query = `${inquirySelect}${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''} ORDER BY i.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;
    return (await this.ctx.pool.query(query, params)).rows;
  }
  async getInquiry(user: User, id: string) {
    const row = await inquiryById(this.ctx, id);
    await requirePermission(this.ctx, user, row.org_id, 'booking:read');
    return row;
  }
  async updateInquiry(user: User, id: string, body: z.infer<typeof inquiryUpdate>) {
    const current = await inquiryById(this.ctx, id);
    await requirePermission(this.ctx, user, current.org_id, 'booking:write');
    // Unlike other PATCH schemas, legacy inquiry updates intentionally ignore explicit nulls.
    const updates = Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));
    await updateRow(this.ctx.pool, 'inquiries', id, updates); return inquiryById(this.ctx, id);
  }
  async listUnits(user: User) {
    const orgIds = await requireAnyOrg(this.ctx, user, 'property:read');
    return (await this.ctx.pool.query(`SELECT ${propertyFields} FROM properties WHERE org_id=ANY($1::uuid[]) ORDER BY unit_code ASC NULLS LAST,created_at ASC`, [orgIds])).rows;
  }
  async getUnit(user: User, id: string) {
    const prop = await getProperty(this.ctx, id, unitMissing);
    await requirePermission(this.ctx, user, prop.org_id, 'property:read');
    return propertyDetail(this.ctx, id, this.storage, unitMissing);
  }
  async updateUnit(user: User, id: string, body: z.infer<typeof unitUpdate>) {
    const prop = await getProperty(this.ctx, id, unitMissing);
    await requirePermission(this.ctx, user, prop.org_id, 'property:write');
    return updateRow(this.ctx.pool, 'properties', id, body, propertyFields);
  }
  async listPublicServices(category?: string) {
    const params: unknown[] = [this.ctx.config.publicOrgSlug];
    if (category) params.push(category);
    return (await this.ctx.pool.query(`SELECT ${serviceFields} FROM tour_services WHERE is_active=true
      AND org_id=(SELECT id FROM organizations WHERE slug=$1)${category ? ' AND category=$2' : ''} ORDER BY sort_order ASC,created_at ASC`, params)).rows;
  }
  async listServices(user: User) {
    const orgIds = await requireAnyOrg(this.ctx, user, 'property:read');
    return (await this.ctx.pool.query(`SELECT ${serviceFields} FROM tour_services WHERE org_id=ANY($1::uuid[]) ORDER BY sort_order ASC,created_at ASC`, [orgIds])).rows;
  }
  async createService(user: User, body: z.infer<typeof serviceCreate>) {
    const orgId = await defaultOrg(this.ctx, 400, 'Tổ chức chưa tồn tại');
    await requirePermission(this.ctx, user, orgId, 'property:write');
    return await insertRow(this.ctx.pool, 'tour_services', {org_id: orgId, ...body, description: body.description ?? null, icon: body.icon ?? null}, serviceFields);
  }
  private async authorizeService(user: User, id: string) {
    const row = (await this.ctx.pool.query('SELECT org_id FROM tour_services WHERE id=$1', [id])).rows[0];
    if (!row) throw new HttpError(404, 'Dịch vụ không tồn tại');
    await requirePermission(this.ctx, user, row.org_id, 'property:write');
  }
  async updateService(user: User, id: string, body: z.infer<typeof serviceUpdate>) {
    await this.authorizeService(user, id);
    return await updateRow(this.ctx.pool, 'tour_services', id, body, serviceFields);
  }
  async deleteService(user: User, id: string) {
    await this.authorizeService(user, id);
    const result = await this.ctx.pool.query('DELETE FROM tour_services WHERE id=$1', [id]); if (!result.rowCount) throw new HttpError(404, 'Dịch vụ không tồn tại');
  }
  async listLeases(user: User, expiringDays?: number) {
    const orgIds = await requireAnyOrg(this.ctx, user, 'booking:read');
    return (await this.ctx.pool.query(`${leaseSelect} WHERE l.org_id=ANY($1::uuid[])${expiringDays !== undefined ? ` AND (l.end_date-${utcToday}) BETWEEN 0 AND $2` : ''} ORDER BY l.end_date ASC`, expiringDays !== undefined ? [orgIds, expiringDays] : [orgIds])).rows;
  }
  async createLease(user: User, body: z.infer<typeof leaseCreate>) {
    const prop = await getProperty(this.ctx, body.property_id, unitMissing);
    await requirePermission(this.ctx, user, prop.org_id, 'booking:write');
    // A lease holds its unit's nights, so it cannot be signed over nights already booked or blocked.
    const row = await transaction(this.ctx.pool, async db => {
      await assertLeaseNightsFree(db, body.property_id, body.start_date, body.end_date);
      return insertRow(db, 'leases', {org_id: prop.org_id, ...body, phone: body.phone ?? null, note: body.note ?? null});
    });
    return leaseById(this.ctx, row.id);
  }
  async updateLease(user: User, id: string, body: z.infer<typeof leaseUpdate>) {
    const currentLease = await leaseById(this.ctx, id);
    await requirePermission(this.ctx, user, currentLease.org_id, 'booking:write');
    await transaction(this.ctx.pool, async db => {
      // Only nights the edit adds can collide; the lease's current nights are already its own.
      // Read those nights under a row lock so two edits in a row cannot both skip the check.
      const locked = (await db.query<{ start_date: string; end_date: string }>(
        'SELECT start_date::text, end_date::text FROM leases WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!locked) throw new HttpError(404, 'Hợp đồng không tồn tại');
      if (body.start_date || body.end_date) {
        const current = { ...locked, property_id: currentLease.property_id };
        const start = body.start_date ?? current.start_date; const end = body.end_date ?? current.end_date;
        if (start < current.start_date) await assertLeaseNightsFree(db, current.property_id, start, end < current.start_date ? end : dayBefore(current.start_date));
        if (end > current.end_date) await assertLeaseNightsFree(db, current.property_id, start > current.end_date ? start : dayAfter(current.end_date), end);
        if (end < start) throw new HttpError(422, 'Ngày kết thúc hợp đồng phải từ ngày bắt đầu trở đi');
      }
      await updateRow(db, 'leases', id, body);
    });
    return leaseById(this.ctx, id);
  }
}

export function registerCrm(app: Express, ctx: AppContext, storage: StorageService): void {
  const prefix = '/api/v1'; const service = new CrmService(ctx, storage);
  app.post(`${prefix}/inquiries`, asyncRoute(async (req, res) => {
    res.status(201).json(await service.createInquiry(validate(inquiryCreate, req.body)));
  }));
  app.get(`${prefix}/services`, asyncRoute(async (req, res) => {
    const q = validate(z.object({category: z.string().optional()}), req.query);
    res.json(await service.listPublicServices(q.category));
  }));
  // Every admin route requires a permission in the record's organization (#51).
  // Lists contain only organizations where the caller holds the read permission.
  // Applied per matched route so unknown admin paths still return 404, as in FastAPI.
  const admin = (handler: (user: User, req: Request, res: Response) => Promise<unknown>) =>
    asyncRoute(async (req, res) => handler(await requireUser(ctx, req), req, res));
  app.get(`${prefix}/admin/inquiries`, admin(async (user, req, res) => {
    res.json(await service.listInquiries(user, validate(inquiryQuery, req.query)));
  }));
  app.get(`${prefix}/admin/inquiries/:inquiry_id`, admin(async (user, req, res) => {
    res.json(await service.getInquiry(user, validate(uuid, req.params.inquiry_id)));
  }));
  app.patch(`${prefix}/admin/inquiries/:inquiry_id`, admin(async (user, req, res) => {
    const id = validate(uuid, req.params.inquiry_id);
    res.json(await service.updateInquiry(user, id, validate(inquiryUpdate, req.body)));
  }));
  app.get(`${prefix}/admin/units`, admin(async (user, _req, res) => {
    res.json(await service.listUnits(user));
  }));
  app.get(`${prefix}/admin/units/:property_id`, admin(async (user, req, res) => {
    res.json(await service.getUnit(user, validate(uuid, req.params.property_id)));
  }));
  app.patch(`${prefix}/admin/units/:property_id`, admin(async (user, req, res) => {
    const id = validate(uuid, req.params.property_id);
    res.json(await service.updateUnit(user, id, validate(unitUpdate, req.body)));
  }));
  app.get(`${prefix}/admin/services`, admin(async (user, _req, res) => {
    res.json(await service.listServices(user));
  }));
  app.post(`${prefix}/admin/services`, admin(async (user, req, res) => {
    res.status(201).json(await service.createService(user, validate(serviceCreate, req.body)));
  }));
  app.patch(`${prefix}/admin/services/:service_id`, admin(async (user, req, res) => {
    const id = validate(uuid, req.params.service_id);
    res.json(await service.updateService(user, id, validate(serviceUpdate, req.body)));
  }));
  app.delete(`${prefix}/admin/services/:service_id`, admin(async (user, req, res) => {
    await service.deleteService(user, validate(uuid, req.params.service_id)); res.status(204).end();
  }));
  app.get(`${prefix}/admin/leases`, admin(async (user, req, res) => {
    const q = validate(z.object({expiring_days: queryInt.optional()}), req.query);
    res.json(await service.listLeases(user, q.expiring_days));
  }));
  app.post(`${prefix}/admin/leases`, admin(async (user, req, res) => {
    res.status(201).json(await service.createLease(user, validate(leaseCreate, req.body)));
  }));
  app.patch(`${prefix}/admin/leases/:lease_id`, admin(async (user, req, res) => {
    const id = validate(uuid, req.params.lease_id);
    res.json(await service.updateLease(user, id, validate(leaseUpdate, req.body)));
  }));
}
