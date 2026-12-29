import type { D1Database } from '../api/apps';
import { healthRoute, type HealthEnv } from '../health';
import { servePublishedTenant } from '../router/published';
import { FORM_ROUTE, handleFormSubmit } from '../forms/submit';
import { createAssetStore, type AssetStoreEnv } from '../storage/factory';
import type { AssetCache, AssetStore } from '../storage/types';
import { workersCache } from '../storage/workersCache';
import { cspHeaders, withHeaders } from '../security/csp';
import { isLocalHostname, notFound, tenantLabel, WORKER_ROUTES, ZONE } from './routes';

/** Workers Rate Limiting binding: approximate, per Cloudflare location, period 10 or 60 seconds. */
interface RateLimiterBinding { limit(options: { key: string }): Promise<{ success: boolean }> }
interface TenantEnv extends HealthEnv, AssetStoreEnv {
  MARKETING?: { fetch(request: Request): Promise<Response> };
  DB?: D1Database;
  RATE_LIMITER?: RateLimiterBinding;
}
interface TenantDependencies { store?: AssetStore; cache?: AssetCache; fetch?: typeof fetch; now?: () => number }

/**
 * Per tenant, per minute: a burst control, not a budget. 60/min is 86,400/day, or 86% of the 100,000 platform budget for one
 * tenant; daily protection is detection (rollup) plus suspendApp. Applies only without the binding; the Cache API counter is approximate and per location.
 */
export const FALLBACK_TENANT_LIMIT_PER_MINUTE = 60;

/** Returns false when the tenant has exceeded its window. Runs before any D1 read so a noisy tenant cannot spend D1 reads. */
async function admitTenant(env: TenantEnv, label: string, cache: AssetCache | undefined, now: number): Promise<boolean> {
  if (env.RATE_LIMITER) return (await env.RATE_LIMITER.limit({ key: label })).success;
  if (!cache) return true;
  const key = `https://${label}.${ZONE}/__clab-rate/${Math.floor(now / 60_000)}`;
  const seen = await Promise.resolve(cache.match(key)).catch(() => undefined);
  const count = seen ? Number(await seen.text()) || 0 : 0;
  if (count >= FALLBACK_TENANT_LIMIT_PER_MINUTE) return false;
  await Promise.resolve(cache.put(key, new Response(String(count + 1), { headers: { 'Cache-Control': 'max-age=60' } }))).catch(() => undefined);
  return true;
}

function rateLimited(): Response {
  return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
}

function configuredStore(env: TenantEnv, dependencies: TenantDependencies): boolean {
  if (dependencies.store) return true;
  if (env.ASSET_STORE === 'memory') return true;
  return Boolean(env.SUPABASE_URL);
}
function assetStore(env: TenantEnv, dependencies: TenantDependencies): AssetStore | undefined {
  if (dependencies.store) return dependencies.store;
  if (!configuredStore(env, dependencies)) return undefined;
  try { return createAssetStore(env, { fetch: dependencies.fetch, cache: dependencies.cache }); } catch { return undefined; }
}

interface ConfigFault { binding: string; reason: string }

/**
 * A missing binding is a deploy fault, not a fact about the tenant. It must never look like "no such tenant" (404), so it
 * returns 503 and names the binding. The result is memoized per env object, so the check runs once per isolate.
 */
function configFault(env: TenantEnv, dependencies: TenantDependencies): ConfigFault | null {
  if (!env.DB) return { binding: 'DB', reason: 'the D1 control-plane binding is not configured' };
  if (!configuredStore(env, dependencies)) {
    return { binding: 'SUPABASE_URL', reason: 'the asset store URL is not configured' };
  }
  if (!dependencies.store) {
    try { createAssetStore(env, { fetch: dependencies.fetch, cache: dependencies.cache }); }
    catch { return { binding: 'ASSET_STORE', reason: 'the asset store could not be constructed from its configuration' }; }
  }
  return null;
}

function misconfigured(fault: ConfigFault): Response {
  return new Response(`Service misconfigured: ${fault.binding} (${fault.reason}).\n`, {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

/**
 * `cache` is required. Omitting it used to disable the rate-limit fallback and the edge cache silently, so the production
 * entry point could run with neither. Pass `cache: null` to opt out on purpose; that choice is then visible in review.
 */
export interface TenantRouterDependencies extends Omit<TenantDependencies, 'cache'> { cache: AssetCache | null }

export function createTenantRouter(options: TenantRouterDependencies) {
  const dependencies: TenantDependencies = { ...options, cache: options.cache ?? undefined };
  const faults = new WeakMap<object, ConfigFault | null>();
  return {
    async fetch(request: Request, env: TenantEnv = {}): Promise<Response> {
      const url = new URL(request.url);
      if (url.hostname === 'www.catalystlab.tech') {
        if (!env.MARKETING) return new Response('Marketing Worker binding unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
        return env.MARKETING.fetch(request);
      }
      const label = tenantLabel(url.hostname);
      if (!label && !isLocalHostname(url.hostname)) return notFound();
      const health = healthRoute(request, {
        worker: 'tenant-router', routePattern: WORKER_ROUTES.tenant,
        bindings: { marketing: env.MARKETING ? 'configured' : 'missing', database: env.DB ? 'configured' : 'not_configured', assetStore: configuredStore(env, dependencies) ? 'configured' : 'not_configured' }, env,
      });
      if (health) return health;
      if (!label) return notFound();
      if (!faults.has(env)) faults.set(env, configFault(env, dependencies));
      const fault = faults.get(env);
      if (fault) return misconfigured(fault);
      if (!(await admitTenant(env, label, dependencies.cache, dependencies.now?.() ?? Date.now()))) return rateLimited();
      const form = FORM_ROUTE.exec(url.pathname);
      if (form) {
        const submitted = await handleFormSubmit(request, label, form[1], { db: env.DB!, now: dependencies.now ?? Date.now });
        return withHeaders(submitted, cspHeaders());
      }
      const served = await servePublishedTenant(request, label, env.DB, assetStore(env, dependencies), { cache: dependencies.cache });
      return withHeaders(served, cspHeaders());
    },
  };
}

export default createTenantRouter({ cache: workersCache() });
