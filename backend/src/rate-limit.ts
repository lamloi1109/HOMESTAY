import type { Request, RequestHandler } from 'express';
import type { Config } from './config.js';

/**
 * Fixed-window limiter kept in process memory. One backend instance serves the site,
 * so this is enough to stop password guessing, inquiry spam and hold-everything abuse.
 * Running several instances multiplies each limit by the instance count.
 */
export interface LimitRule { name: string; windowMs: number; max: number }

export const LIMITS = {
  // Per client IP: password guessing from one machine.
  login: { name: 'login', windowMs: 15 * 60_000, max: 10 },
  // Per email: guessing one admin password from many machines.
  loginAccount: { name: 'login-account', windowMs: 15 * 60_000, max: 10 },
  register: { name: 'register', windowMs: 60 * 60_000, max: 5 },
  inquiry: { name: 'inquiry', windowMs: 10 * 60_000, max: 5 },
  booking: { name: 'booking', windowMs: 10 * 60_000, max: 10 },
} satisfies Record<string, LimitRule>;

/** The client address: the configured proxy header (e.g. cf-connecting-ip), else Express's req.ip. */
export function clientIp(config: Pick<Config, 'clientIpHeader'>, req: Request): string {
  if (config.clientIpHeader) {
    const value = req.header(config.clientIpHeader)?.split(',')[0]?.trim();
    if (value) return value;
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/** Above this many keys, expired windows are swept (at most once a minute). */
const SWEEP_AT = 10_000;
const SWEEP_EVERY_MS = 60_000;
/** Hard cap on stored keys, so a distributed burst cannot grow memory without bound. */
const MAX_KEYS = 100_000;

export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private nextSweep = 0;
  constructor(private readonly now: () => number = Date.now, private readonly maxKeys = MAX_KEYS) {}

  get size() { return this.hits.size; }

  /** Counts one hit; returns seconds to wait when the key is over its limit, else 0. */
  hit(rule: LimitRule, key: string): number {
    const now = this.now();
    if (this.hits.size > SWEEP_AT && now >= this.nextSweep) {
      this.nextSweep = now + SWEEP_EVERY_MS;
      this.sweep(now);
    }
    const id = `${rule.name}:${key}`;
    let entry = this.hits.get(id);
    if (!entry || entry.resetAt <= now) {
      // Still full of live windows: forget the oldest key (Map keeps insertion order).
      if (!entry && this.hits.size >= this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
      entry = { count: 0, resetAt: now + rule.windowMs };
      this.hits.set(id, entry);
    }
    entry.count += 1;
    return entry.count > rule.max ? Math.ceil((entry.resetAt - now) / 1000) : 0;
  }

  private sweep(now: number) {
    for (const [id, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(id);
  }

  /** Express middleware; `keys` returns every key the request counts against (IP, email, …). */
  middleware(config: Pick<Config, 'clientIpHeader'>, rule: LimitRule, keys?: (req: Request) => Array<string | undefined>): RequestHandler {
    return (req, res, next) => {
      const all = keys ? keys(req) : [clientIp(config, req)];
      let wait = 0;
      for (const key of all) if (key) wait = Math.max(wait, this.hit(rule, key));
      if (wait > 0) {
        res.setHeader('Retry-After', String(wait));
        res.status(429).json({ detail: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút' });
        return;
      }
      next();
    };
  }
}
