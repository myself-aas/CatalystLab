import { healthResponse, type HealthEnv } from '../health';
import { isLocalHostname, methodNotAllowed, notFound, WORKER_ROUTES } from './routes';

export default {
  async fetch(request: Request, env: HealthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== 'api.catalystlab.tech' && !isLocalHostname(url.hostname)) return notFound();
    if (url.pathname !== '/__health') return notFound();
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed();
    return healthResponse(request, {
      worker: 'deploy-api', routePattern: WORKER_ROUTES.deploy,
      bindings: { database: 'not_configured', queue: 'not_configured', assetStore: 'not_configured' }, env,
    });
  },
};
