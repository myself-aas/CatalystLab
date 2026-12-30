import { htmlResponseHeaders, navigationTarget } from './publicRoutes';
import { healthRoute, type HealthEnv } from '../src/health';
import { WORKER_ROUTES } from '../src/workers/routes';
import { PUBLIC_CONFIG_SCRIPT_PATH, publicConfigScript, publicSupabaseConfigFromEnv, type SupabaseEnvLike } from '../src/lib/supabaseShared';

interface WorkerEnv extends HealthEnv, SupabaseEnvLike {
  API_ORIGIN?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

function unavailable(message: string): Response {
  return Response.json({ ok: false, error: message }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

function apiTarget(origin: string, requestUrl: URL): URL | null {
  try {
    const base = new URL(origin);
    if (base.username || base.password || base.pathname !== '/' || base.search || base.hash) return null;
    if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) return null;
    return new URL(requestUrl.pathname + requestUrl.search, base);
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    // Public browser config from runtime variables, so sign-in works even when
    // the bundle was built without VITE_SUPABASE_* values. Only validated
    // public values are emitted; secret keys result in an inert script.
    if (url.pathname === PUBLIC_CONFIG_SCRIPT_PATH && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(publicConfigScript(publicSupabaseConfigFromEnv(env)), {
        headers: {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const health = healthRoute(request, {
      worker: 'marketing', routePattern: WORKER_ROUTES.marketing,
      bindings: { assets: env.ASSETS ? 'configured' : 'missing', workspaceApi: env.API_ORIGIN ? 'configured' : 'missing' }, env,
    });
    if (health) return health;
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!env.API_ORIGIN) return unavailable('Workspace API is not configured for this deployment.');
      const target = apiTarget(env.API_ORIGIN, url);
      if (!target) return unavailable('Workspace API origin is invalid.');

      const headers = new Headers(request.headers);
      for (const header of ['host', 'content-length', 'connection']) headers.delete(header);
      headers.set('X-Forwarded-Host', url.host);
      headers.set('X-Forwarded-Proto', url.protocol.slice(0, -1));
      const init: RequestInit & { duplex?: 'half' } = { method: request.method, headers, redirect: 'manual' };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = request.body;
        init.duplex = 'half';
      }
      try {
        return await fetch(new Request(target, init));
      } catch {
        return unavailable('Workspace API is temporarily unavailable.');
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return env.ASSETS.fetch(request);
    const target = navigationTarget(url.pathname);
    if (target.kind === 'asset') return env.ASSETS.fetch(request);
    if (target.kind === 'redirect') {
      return new Response(null, { status: 308, headers: { Location: `${target.location}${url.search}`, 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    const assetUrl = new URL(`/${target.route.file}`, url);
    const assetRequest = new Request(assetUrl, { method: request.method, headers: request.headers });
    const asset = await env.ASSETS.fetch(assetRequest);
    const status = target.status === 404 ? 404 : asset.status;
    const headers = new Headers(asset.headers);
    for (const [key, value] of Object.entries(htmlResponseHeaders(target.route, status))) headers.set(key, value);
    if (target.kind === 'not-found') headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(asset.body, { status, headers });
  },
};
