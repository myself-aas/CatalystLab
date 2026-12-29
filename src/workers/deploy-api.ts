import { healthRoute, type HealthEnv } from '../health';
import { appRequest, json, type D1Database } from '../api/apps';
import { bearerToken, verifyDeployToken, type DeployAuthEnv, type DeployTokenVerifier } from '../api/auth';
import { filesRequest, versionRequest } from '../api/files';
import { generateRequest } from '../api/generate';
import type { Embedder } from '../library/embed';
import type { ModelStages } from '../generate/pipeline';
import { aiBindings, type AiEnv } from '../generate/bindings';
import { productionRegistry, type TemplateRegistry } from '../templates/registry';
import { consumePostdeploy, retryPendingPostdeploy, type PostdeployQueue, type QueueBatch } from '../queue/postdeploy';
import { createAssetStore, type AssetStoreEnv } from '../storage/factory';
import type { AssetCache, AssetStore } from '../storage/types';
import { isLocalHostname, notFound, WORKER_ROUTES } from './routes';
import { workersCache } from '../storage/workersCache';

interface DeployEnv extends HealthEnv, DeployAuthEnv, AssetStoreEnv, AiEnv { DB?: D1Database; PUBLISH_QUEUE?: PostdeployQueue }
interface DeployDependencies {
  verifyToken?: DeployTokenVerifier; fetch?: typeof fetch; now?: () => number; id?: () => string; store?: AssetStore; queue?: PostdeployQueue;
  /** Required: the activation purge and post-deploy jobs run against this cache. Pass null to opt out on purpose. */
  cache: AssetCache | null;
  /** The generation model stages. Unset means POST /api/generate answers 503: no model is chosen yet. */
  models?: ModelStages | null;
  /** The template registry. Defaults to the one bundled at build time; null answers 503. */
  registry?: TemplateRegistry | null;
  /** The embedder capture uses. Unset means generated sites are not captured into the library. */
  embedder?: Embedder | null;
}

/** The same dependencies with the opt-out resolved: `cache` is absent when null was passed. */
type ResolvedDeployDependencies = Omit<DeployDependencies, 'cache'> & { cache?: AssetCache };

const PUBLIC_API = 'https://api.catalystlab.tech';

function configuredStore(env: DeployEnv, dependencies: ResolvedDeployDependencies): boolean {
  if (dependencies.store) return true;
  if (env.ASSET_STORE === 'memory') return true;
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ASSET_WRITE_KEY);
}

function assetStore(env: DeployEnv, dependencies: ResolvedDeployDependencies): AssetStore | undefined {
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

export function createDeployApi(options: DeployDependencies) {
  const dependencies: ResolvedDeployDependencies = { ...options, cache: options.cache ?? undefined };
  const api = {
    async fetch(request: Request, env: DeployEnv = {}): Promise<Response> {
      const url = new URL(request.url);
      if (url.hostname !== 'api.catalystlab.tech' && !isLocalHostname(url.hostname)) return notFound();
      const health = healthRoute(request, {
        worker: 'deploy-api', routePattern: WORKER_ROUTES.deploy,
        bindings: { database: env.DB ? 'configured' : 'not_configured', queue: dependencies.queue || env.PUBLISH_QUEUE ? 'configured' : 'not_configured', assetStore: configuredStore(env, dependencies) ? 'configured' : 'not_configured' }, env,
      });
      if (health) return health;
      if (url.pathname === '/api/generate') {
        // Same auth and fault rules as the other publish routes. The flow's own publish call comes back through this
        // worker in-process, so it is authorised as the same user.
        if (!dependencies.verifyToken) {
          const fault = authConfigFault(env);
          if (fault) return json(503, { ok: false, error: `Service misconfigured: ${fault} is not bound.` }, { 'Retry-After': '60', 'Cache-Control': 'no-store' });
        }
        const token = bearerToken(request);
        if (!token) return json(401, { ok: false, error: 'Sign in to generate a site.' }, { 'WWW-Authenticate': 'Bearer' });
        const ownerId = await (dependencies.verifyToken ? dependencies.verifyToken(token) : verifyDeployToken(token, env, dependencies.fetch));
        if (!ownerId) return json(401, { ok: false, error: 'Your session could not be verified.' }, { 'WWW-Authenticate': 'Bearer' });
        return generateRequest(request, {
          ownerId,
          token,
          models: dependencies.models !== undefined ? dependencies.models : aiBindings(env).models,
          registry: dependencies.registry === undefined ? productionRegistry : dependencies.registry,
          db: env.DB,
          store: assetStore(env, dependencies),
          embedder: dependencies.embedder !== undefined ? dependencies.embedder : aiBindings(env).embedder,
          fetch: (input, init) => api.fetch(new Request(input, init), env),
          api: PUBLIC_API,
          now: dependencies.now,
        });
      }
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
  return api;
}

export default createDeployApi({ cache: workersCache() });
