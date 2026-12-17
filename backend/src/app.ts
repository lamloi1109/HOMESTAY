import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import { mkdirSync } from 'node:fs';
import { ZodError } from 'zod';
import multer from 'multer';
import { HttpError, type AppContext } from './core.js';
import { registerAuth } from './modules/auth/index.js';
import { registerBookings } from './modules/booking/index.js';
import { registerCatalog } from './modules/catalog.js';
import { registerCrm } from './modules/crm.js';
import { registerPricing } from './modules/pricing.js';
import { registerRevenue } from './modules/revenue.js';
import { LocalDiskStorage, R2Storage, type StorageService } from './modules/storage.js';
import { notifierFromConfig } from './notifier.js';
import { clientIp, LIMITS, RateLimiter } from './rate-limit.js';
import { emailAddress } from './email.js';

export function createApp(input: AppContext & { storage?: StorageService }) {
  // Tests inject a recording notifier; otherwise Telegram when configured.
  const ctx: AppContext & { storage?: StorageService } = { ...input, notifier: input.notifier ?? notifierFromConfig(input.config) };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', ctx.config.trustProxy);
  // The API only returns JSON and images: nothing here should render as a page or inside a frame.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  });
  app.use(cors({ origin: ctx.config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  const c = ctx.config;
  // Public write routes are rate limited per client IP (and per account for login).
  const limiter = new RateLimiter();
  const ip = (req: express.Request) => clientIp(c, req);
  const bodyEmail = (req: express.Request) => {
    const email: unknown = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>).email : undefined;
    // Key on the address login will look up, so "any label <owner@x>" shares owner@x's bucket.
    const parsed = emailAddress.safeParse(email);
    return parsed.success ? parsed.data.toLowerCase() : typeof email === 'string' ? email.trim().toLowerCase() : undefined;
  };
  if (c.rateLimitEnabled) {
    app.post('/api/v1/auth/login', limiter.middleware(c, LIMITS.login, req => [ip(req)]));
    app.post('/api/v1/auth/login', limiter.middleware(c, LIMITS.loginAccount, req => [bodyEmail(req)]));
    app.post('/api/v1/auth/register', limiter.middleware(c, LIMITS.register));
    app.post('/api/v1/inquiries', limiter.middleware(c, LIMITS.inquiry));
    app.post('/api/v1/bookings', limiter.middleware(c, LIMITS.booking));
  }
  const storage = ctx.storage ?? (c.storageBackend === 'local' ? new LocalDiskStorage(c.uploadDir) : new R2Storage({
    endpointUrl: c.r2EndpointUrl!, accessKeyId: c.r2AccessKeyId!, secretAccessKey: c.r2SecretAccessKey!,
    bucketName: c.r2BucketName!, publicUrl: c.r2PublicUrl!, keyPrefix: c.r2KeyPrefix,
  }));
  registerAuth(app, ctx);
  registerBookings(app, ctx);
  registerCatalog(app, ctx, storage);
  registerCrm(app, ctx, storage);
  registerPricing(app, ctx);
  registerRevenue(app, ctx);
  if (c.storageBackend === 'local') {
    mkdirSync(c.uploadDir, { recursive: true });
    app.use('/uploads', express.static(c.uploadDir));
  }
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.use((_req, res) => { res.status(404).json({ detail: 'Not Found' }); });
  const errors: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof HttpError) { res.status(error.status).json({ detail: error.detail }); return; }
    if (error instanceof ZodError) {
      res.status(422).json({ detail: error.issues.map(issue => ({
        type: issue.code, loc: ['body', ...issue.path], msg: issue.message,
      })) }); return;
    }
    if (error instanceof multer.MulterError) { res.status(422).json({ detail: error.message }); return; }
    if (error instanceof SyntaxError && 'body' in error) { res.status(422).json({ detail: 'Invalid JSON' }); return; }
    if (error && typeof error === 'object' && 'type' in error && 'status' in error && typeof error.status === 'number' && error.status >= 400 && error.status < 500) {
      res.status(error.status).json({ detail: error instanceof Error ? error.message : 'Bad Request' }); return;
    }
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === '23505') { res.status(409).json({ detail: 'Record already exists' }); return; }
      if (['23503', '23502', '23514', '22P02', '22003', '22001'].includes(String(error.code))) {
        res.status(422).json({ detail: 'Invalid data' }); return;
      }
    }
    console.error(error);
    res.status(500).json({ detail: 'Internal Server Error' });
  };
  app.use(errors);
  return app;
}
