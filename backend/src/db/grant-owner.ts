import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { loadConfig } from '../config.js';
import { HttpError } from '../core.js';
import { grantOwner } from '../modules/auth/service.js';

/** Usage: grant-owner <email> [org_slug=gaoji-house]. Safe to run repeatedly. */
export async function runGrantOwner(pool: Pool, args: string[]): Promise<number> {
  const [email, orgSlug = 'gaoji-house'] = args;
  if (!email) {
    console.error('Cách dùng: grant-owner <email> [org_slug=gaoji-house]');
    return 2;
  }
  try {
    const result = await grantOwner({ pool }, email, orgSlug);
    console.log(`${email} có role ${result.role} trong org ${orgSlug}`);
    return 0;
  } catch (error) {
    if (error instanceof HttpError) { console.error(error.detail); return 1; }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pool = new Pool({ connectionString: loadConfig().databaseUrl });
  try {
    process.exitCode = await runGrantOwner(pool, process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'grant-owner failed');
    process.exitCode = 1;
  } finally { await pool.end(); }
}
