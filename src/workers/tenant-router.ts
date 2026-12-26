import { healthRoute, type HealthEnv } from '../health';
import { isLocalHostname, notFound, tenantLabel, WORKER_ROUTES } from './routes';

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
    return healthRoute(request, {
      worker: 'tenant-router', routePattern: WORKER_ROUTES.tenant,
      bindings: { marketing: env.MARKETING ? 'configured' : 'missing', database: 'not_configured', assetStore: 'not_configured' }, env,
    }) ?? notFound();
  },
};
