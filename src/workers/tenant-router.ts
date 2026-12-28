import type { D1Database } from '../api/apps';
import { healthRoute, type HealthEnv } from '../health';
import { servePublishedTenant } from '../router/published';
import { createAssetStore, type AssetStoreEnv } from '../storage/factory';
import type { AssetCache, AssetStore } from '../storage/types';
import { isLocalHostname, notFound, tenantLabel, WORKER_ROUTES } from './routes';

interface TenantEnv extends HealthEnv, AssetStoreEnv {
  MARKETING?: { fetch(request: Request): Promise<Response> };
  DB?: D1Database;
}
interface TenantDependencies { store?: AssetStore; cache?: AssetCache; fetch?: typeof fetch; spaFallback?: boolean }

function configuredStore(env: TenantEnv, dependencies: TenantDependencies): boolean {
  if (dependencies.store) return true;
  if (env.ASSET_STORE === 'memory') return true;
  if (env.ASSET_STORE === 'r2') return Boolean(env.R2_ASSETS ?? env.R2_BUCKET ?? env.R2 ?? env.ASSET_BUCKET ?? env.BUCKET ?? env.ASSETS);
  return Boolean(env.SUPABASE_URL);
}
function assetStore(env: TenantEnv, dependencies: TenantDependencies): AssetStore | undefined {
  if (dependencies.store) return dependencies.store;
  if (!configuredStore(env, dependencies)) return undefined;
  try { return createAssetStore(env, { fetch: dependencies.fetch, cache: dependencies.cache }); } catch { return undefined; }
}

export function createTenantRouter(dependencies: TenantDependencies = {}) {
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
      return servePublishedTenant(request, label, env.DB, assetStore(env, dependencies), { cache: dependencies.cache, spaFallback: dependencies.spaFallback === true });
    },
  };
}

export default createTenantRouter();
