import type { AssetCache } from '../storage/types';
import { purgeHostname } from '../queue/postdeploy';
import { ZONE } from '../workers/routes';
import { normalizeSubdomain, type D1Database } from './apps';

export interface SuspendResult { suspended: boolean; purged: boolean }

/**
 * Suspends a live tenant. D1 is written first so the next cache miss sees 'suspended' and serves 451; the route cache is
 * then purged the same way activation purges it. The purge only reaches this data center: other data centers' cached
 * routes expire within the 10-second route-cache bound.
 */
export async function suspendApp(db: D1Database, cache: AssetCache | undefined, subdomain: string, now = Date.now()): Promise<SuspendResult> {
  const label = normalizeSubdomain(subdomain);
  if (!label) throw new Error('Invalid subdomain');
  const result = await db.prepare("UPDATE apps SET status = 'suspended', updated_at = ? WHERE subdomain = ? AND status = 'live'").bind(now, label).run() as { meta?: { changes?: number } } | undefined;
  const suspended = (result?.meta?.changes ?? 0) > 0;
  let purged = false;
  if (cache?.delete) {
    try { await purgeHostname(cache, `${label}.${ZONE}`); purged = true; } catch { purged = false; }
  }
  return { suspended, purged };
}
