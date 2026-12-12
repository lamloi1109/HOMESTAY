import pg from 'pg';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { expireBookings } from './modules/booking/service.js';

const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.databaseUrl });
const server = createApp({ pool, config }).listen(config.port, '0.0.0.0', () => {
  console.log(`Homestay API listening on port ${config.port}`);
});

// Release stale holds every minute inside the serving process (#52). Tests build the
// app with createApp() and never start this timer.
const EXPIRY_INTERVAL_MS = 60_000;
let expiring = false;
const expiryTimer = setInterval(() => {
  if (expiring) return;
  expiring = true;
  expireBookings(pool)
    .then(count => { if (count) console.log(`Released ${count} expired booking hold(s)`); })
    .catch((error: unknown) => { console.error('Booking expiry failed', error); })
    .finally(() => { expiring = false; });
}, EXPIRY_INTERVAL_MS);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    clearInterval(expiryTimer);
    server.close(() => { void pool.end().then(() => { process.exit(0); }); });
  });
}
