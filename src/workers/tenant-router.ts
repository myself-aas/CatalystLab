import { healthResponse, type HealthEnv } from '../health';
import { isLocalHostname, methodNotAllowed, notFound, tenantLabel, WORKER_ROUTES } from './routes';

interface TenantEnv extends HealthEnv {
  MARKETING?: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: TenantEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === 'www.catalystlab.tech') {
      if (!env.MARKETING) return new Response('Marketing Worker binding unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      return env.MARKETING.fetch(request);
    }
    if (!tenantLabel(url.hostname) && !isLocalHostname(url.hostname)) return notFound();
    if (url.pathname !== '/__health') return notFound();
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed();
    return healthResponse(request, {
      worker: 'tenant-router', routePattern: WORKER_ROUTES.tenant,
      bindings: { marketing: env.MARKETING ? 'configured' : 'missing', database: 'not_configured', assetStore: 'not_configured' }, env,
    });
  },
};
