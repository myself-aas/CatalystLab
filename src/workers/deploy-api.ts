import { healthRoute, type HealthEnv } from '../health';
import { appRequest, json, type D1Database } from '../api/apps';
import { bearerToken, verifyDeployToken, type DeployAuthEnv, type DeployTokenVerifier } from '../api/auth';
import { filesRequest, versionRequest } from '../api/files';
import { consumePostdeploy, retryPendingPostdeploy, type PostdeployQueue, type QueueBatch } from '../queue/postdeploy';
import { createAssetStore, type AssetStoreEnv } from '../storage/factory';
import type { AssetCache, AssetStore } from '../storage/types';
import { isLocalHostname, notFound, WORKER_ROUTES } from './routes';

interface DeployEnv extends HealthEnv, DeployAuthEnv, AssetStoreEnv { DB?: D1Database; PUBLISH_QUEUE?: PostdeployQueue }
interface DeployDependencies { verifyToken?: DeployTokenVerifier; fetch?: typeof fetch; now?: () => number; id?: () => string; store?: AssetStore; queue?: PostdeployQueue; cache?: AssetCache }

function configuredStore(env: DeployEnv, dependencies: DeployDependencies): boolean {
  if (dependencies.store) return true;
  if (env.ASSET_STORE === 'memory') return true;
  if (env.ASSET_STORE === 'r2') return Boolean(env.R2_ASSETS ?? env.R2_BUCKET ?? env.R2 ?? env.ASSET_BUCKET ?? env.BUCKET ?? env.ASSETS);
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ASSET_WRITE_KEY);
}

function assetStore(env: DeployEnv, dependencies: DeployDependencies): AssetStore | undefined {
  if (dependencies.store) return dependencies.store;
  if (!configuredStore(env, dependencies)) return undefined;
  try { return createAssetStore(env, { fetch: dependencies.fetch, cache: dependencies.cache }); } catch { return undefined; }
}

/** Returns the first missing auth binding, or null. The Supabase URL and a publishable key are both required. */
function authConfigFault(env: DeployEnv): string | null {
  if (!env.SUPABASE_URL?.trim()) return 'SUPABASE_URL';
  if (!(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY)?.trim()) return 'SUPABASE_PUBLISHABLE_KEY';
  return null;
}

export function createDeployApi(dependencies: DeployDependencies = {}) {
  return {
    async fetch(request: Request, env: DeployEnv = {}): Promise<Response> {
      const url = new URL(request.url);
      if (url.hostname !== 'api.catalystlab.tech' && !isLocalHostname(url.hostname)) return notFound();
      const health = healthRoute(request, {
        worker: 'deploy-api', routePattern: WORKER_ROUTES.deploy,
        bindings: { database: env.DB ? 'configured' : 'not_configured', queue: dependencies.queue || env.PUBLISH_QUEUE ? 'configured' : 'not_configured', assetStore: configuredStore(env, dependencies) ? 'configured' : 'not_configured' }, env,
      });
      if (health) return health;
      const versions = /^\/api\/apps\/([^/]+)\/versions(?:\/([^/]+)(?:\/(manifest|activate))?)?\/?$/.exec(url.pathname);
      const files = /^\/api\/apps\/([^/]+)\/files\/?$/.exec(url.pathname);
      if (url.pathname === '/api/apps' || url.pathname === '/api/apps/') {
        if (request.method !== 'POST') return appRequest(request, { ownerId: '' });
      } else if (!versions && !files) return notFound();
      if (request.method === 'OPTIONS') return versions ? versionRequest(request, versions[1], versions[2], versions[3], { ownerId: '' }) : files ? filesRequest(request, files[1], { ownerId: '' }) : appRequest(request, { ownerId: '' });
      if (files && request.method !== 'POST') return filesRequest(request, files[1], { ownerId: '' });
      if (versions && ((versions[2] === undefined && request.method !== 'POST') || (versions[2] !== undefined && versions[3] === undefined && request.method !== 'GET') || (versions[3] !== undefined && request.method !== 'POST'))) return versionRequest(request, versions[1], versions[2], versions[3], { ownerId: '' });
      // Missing auth configuration is a deploy fault, not a failed sign-in: answer 503 naming the binding, not 401.
      // Only the default Supabase verifier needs these bindings; injected verifiers (tests) skip the check.
      if (!dependencies.verifyToken) {
        const fault = authConfigFault(env);
        if (fault) return json(503, { ok: false, error: `Service misconfigured: ${fault} is not bound.` }, { 'Retry-After': '60', 'Cache-Control': 'no-store' });
      }
      const token = bearerToken(request);
      if (!token) return json(401, { ok: false, error: 'Sign in to publish an app.' }, { 'WWW-Authenticate': 'Bearer' });
      const ownerId = await (dependencies.verifyToken ? dependencies.verifyToken(token) : verifyDeployToken(token, env, dependencies.fetch));
      if (!ownerId) return json(401, { ok: false, error: 'Your session could not be verified.' }, { 'WWW-Authenticate': 'Bearer' });
      if (url.pathname === '/api/apps' || url.pathname === '/api/apps/') return appRequest(request, { db: env.DB, ownerId, now: dependencies.now, id: dependencies.id });
      const common = { db: env.DB, ownerId, now: dependencies.now, id: dependencies.id, queue: dependencies.queue ?? env.PUBLISH_QUEUE };
      if (versions) return versionRequest(request, versions[1], versions[2], versions[3], { ...common, ...(versions[3] === 'activate' ? { store: assetStore(env, dependencies), cache: dependencies.cache } : {}) });
      return filesRequest(request, files![1], { ...common, store: assetStore(env, dependencies) });
    },
    async queue(batch: QueueBatch, env: DeployEnv = {}): Promise<void> {
      if (!env.DB) { for (const item of batch.messages) item.retry(); return; }
      await consumePostdeploy(batch, { db: env.DB, cache: dependencies.cache, fetch: dependencies.fetch, now: dependencies.now });
    },
    async scheduled(_event: unknown, env: DeployEnv = {}): Promise<void> {
      if (env.DB) await retryPendingPostdeploy(env.DB, dependencies.queue ?? env.PUBLISH_QUEUE, dependencies.now?.() ?? Date.now());
    },
  };
}

export default createDeployApi();
