import 'dotenv/config';

export interface Config {
  databaseUrl: string;
  jwtSecret: string;
  accessTokenExpireMinutes: number;
  bookingHoldMinutes: number;
  maxBookingNights: number;
  corsOrigins: string[];
  storageBackend: 'local' | 'r2';
  uploadDir: string;
  r2EndpointUrl?: string;
  r2AccessKeyId?: string;
  r2SecretAccessKey?: string;
  r2BucketName?: string;
  r2PublicUrl?: string;
  r2KeyPrefix: string;
  port: number;
  /** Shared secret for POST /internal/expire-bookings; unset disables the endpoint. */
  internalToken?: string;
  /** Owner notifications; both must be set or nothing is sent. */
  telegramBotToken?: string;
  telegramChatId?: string;
  /** Public sign-up at POST /auth/register; off unless HOMESTAY_ALLOW_REGISTRATION=true. */
  allowRegistration: boolean;
  /** The one organization whose active units the public site shows and takes bookings for. */
  publicOrgSlug: string;
  /** Express "trust proxy" value: 1 behind one proxy (default in production), false trusts nothing. */
  trustProxy: boolean | number | string;
  /** Header carrying the real client IP set by a trusted proxy, e.g. cf-connecting-ip. */
  clientIpHeader?: string;
  /** Per-IP limits on public write routes; HOMESTAY_RATE_LIMIT=off disables them (load tests only). */
  rateLimitEnabled: boolean;
}

function parseTrustProxy(raw: string | undefined): boolean | number | string {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

function isBareOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value;
  } catch { return false; }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const value = (key: string, fallback?: string) => env[`HOMESTAY_${key}`] ?? fallback;
  const integer = (key: string, fallback: number) => {
    const n = Number(value(key, String(fallback)));
    if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Invalid HOMESTAY_${key}`);
    return n;
  };
  const storageBackend = value('STORAGE_BACKEND', 'local');
  if (storageBackend !== 'local' && storageBackend !== 'r2') throw new Error('Invalid HOMESTAY_STORAGE_BACKEND');
  if (value('JWT_ALGORITHM', 'HS256') !== 'HS256') throw new Error('Only HS256 JWTs are supported');
  // Production must name the real site: the localhost default would make every browser call from
  // the deployed frontend (inquiry form, admin) fail with a CORS error instead of a clear boot error.
  if (env.NODE_ENV === 'production' && !value('CORS_ORIGINS')) {
    throw new Error('Set HOMESTAY_CORS_ORIGINS in production, e.g. ["https://gaojihouse.example"]');
  }
  const origins = value('CORS_ORIGINS', '["http://localhost:3000"]')!;
  const corsOrigins: unknown = JSON.parse(origins);
  if (!Array.isArray(corsOrigins) || !corsOrigins.every((s) => typeof s === 'string')) {
    throw new Error('HOMESTAY_CORS_ORIGINS must be a JSON string array');
  }
  if (env.NODE_ENV === 'production' && corsOrigins.length === 0) {
    throw new Error('HOMESTAY_CORS_ORIGINS needs at least one origin in production');
  }
  // Browsers send Origin with no path or trailing slash and cors() compares strings exactly, so
  // "https://site.com/" would silently never match. Reject it at boot instead.
  for (const origin of corsOrigins) {
    if (!isBareOrigin(origin)) {
      throw new Error(`HOMESTAY_CORS_ORIGINS entry ${JSON.stringify(origin)} must be an origin like https://example.com, with no path or trailing slash`);
    }
  }
  const jwtSecret = value('JWT_SECRET', 'dev-only-secret-change-in-production-0123456789')!;
  if (env.NODE_ENV === 'production' && (!value('JWT_SECRET') || jwtSecret.startsWith('dev-only-'))) {
    throw new Error('Set HOMESTAY_JWT_SECRET in production');
  }
  return {
    databaseUrl: value('DATABASE_URL', 'postgresql://homestay:homestay@127.0.0.1:5432/homestay')!
      .replace(/^postgresql\+(asyncpg|psycopg):/, 'postgresql:'),
    jwtSecret,
    accessTokenExpireMinutes: integer('ACCESS_TOKEN_EXPIRE_MINUTES', 1440),
    bookingHoldMinutes: integer('BOOKING_HOLD_MINUTES', 15),
    maxBookingNights: integer('MAX_BOOKING_NIGHTS', 30),
    corsOrigins,
    storageBackend,
    uploadDir: value('UPLOAD_DIR', 'uploads')!,
    r2EndpointUrl: value('R2_ENDPOINT_URL'),
    r2AccessKeyId: value('R2_ACCESS_KEY_ID'),
    r2SecretAccessKey: value('R2_SECRET_ACCESS_KEY'),
    r2BucketName: value('R2_BUCKET_NAME'),
    r2PublicUrl: value('R2_PUBLIC_URL'),
    r2KeyPrefix: value('R2_KEY_PREFIX', 'properties')!,
    port: Number(env.PORT ?? value('PORT', '8000')),
    internalToken: value('INTERNAL_TOKEN') || undefined,
    telegramBotToken: value('TELEGRAM_BOT_TOKEN') || undefined,
    telegramChatId: value('TELEGRAM_CHAT_ID') || undefined,
    allowRegistration: value('ALLOW_REGISTRATION') === 'true',
    publicOrgSlug: value('PUBLIC_ORG_SLUG', 'gaoji-house')!,
    // Production runs behind one proxy (Railway); without this every guest would share its IP
    // and one rate-limit bucket. Set HOMESTAY_TRUST_PROXY=false if clients reach the API directly.
    trustProxy: parseTrustProxy(value('TRUST_PROXY', env.NODE_ENV === 'production' ? '1' : undefined)),
    clientIpHeader: value('CLIENT_IP_HEADER')?.trim().toLowerCase() || undefined,
    rateLimitEnabled: value('RATE_LIMIT') !== 'off',
  };
}
