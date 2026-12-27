import { pathToFileURL } from 'node:url';
import { execute, parseDatabaseArgs, queryRows, sqlLiteral, type DatabaseOptions } from './d1';

export const DEMO_LABEL = 'demo';
export const DEMO_APP_ID = 'demo-app';
export const DEMO_VERSION_ID = 'demo-v1';
const SEED_TIME = 1700000000;

export function routeKey(label: string): string {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) throw new Error('A route label must be one DNS-safe lowercase label.');
  return `route:${label}`;
}

export const SEED_SQL = `
INSERT INTO apps(id, subdomain, owner_id, status, category, subcategory, current_version, created_at, updated_at)
VALUES ('demo-app', 'demo', 'demo-owner', 'live', 'marketing', 'landing', NULL, ${SEED_TIME}, ${SEED_TIME})
ON CONFLICT(id) DO UPDATE SET subdomain=excluded.subdomain, owner_id=excluded.owner_id, status=excluded.status,
  category=excluded.category, subcategory=excluded.subcategory, updated_at=excluded.updated_at;
INSERT INTO versions(id, app_id, asset_prefix, entry, file_count, size_bytes, status, created_at)
VALUES ('demo-v1', 'demo-app', 'apps/demo-app/demo-v1/', 'index.html', 0, 0, 'active', ${SEED_TIME})
ON CONFLICT(id) DO UPDATE SET app_id=excluded.app_id, asset_prefix=excluded.asset_prefix, entry=excluded.entry,
  file_count=excluded.file_count, size_bytes=excluded.size_bytes, status=excluded.status;
UPDATE apps SET current_version='demo-v1', updated_at=${SEED_TIME} WHERE id='demo-app';
DELETE FROM reservations WHERE subdomain='demo';`;

export function routingSql(label: string): string {
  routeKey(label);
  return `SELECT apps.id, apps.subdomain, apps.owner_id, apps.status, versions.id AS version_id, versions.asset_prefix, versions.entry FROM apps JOIN versions ON versions.id=apps.current_version AND versions.app_id=apps.id WHERE apps.subdomain=${sqlLiteral(label)} AND apps.status='live' AND versions.status='active'`;
}

export function seedControlPlane(options: DatabaseOptions = { remote: false }): void {
  execute(SEED_SQL, options);
  const rows = queryRows(routingSql(DEMO_LABEL), options);
  if (rows.length !== 1 || rows[0].id !== DEMO_APP_ID || rows[0].version_id !== DEMO_VERSION_ID) throw new Error(`Seed verification failed: ${routeKey(DEMO_LABEL)} did not resolve to the demo version.`);
  const reservations = queryRows(`SELECT COUNT(*) AS count FROM reservations WHERE subdomain=${sqlLiteral(DEMO_LABEL)}`, options);
  if (reservations[0]?.count !== 0) throw new Error(`Seed verification failed: reservation for ${DEMO_LABEL} still exists.`);
  console.log(`${routeKey(DEMO_LABEL)} -> ${DEMO_APP_ID}/${DEMO_VERSION_ID} (live; asset bytes intentionally absent in Phase 2)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.includes('--help')) console.log('Usage: npm run db:seed -- [--local|--remote] [--persist-to DIR]');
    else seedControlPlane(parseDatabaseArgs(args));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
