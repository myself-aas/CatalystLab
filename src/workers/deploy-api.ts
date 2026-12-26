import { healthRoute, type HealthEnv } from '../health';
import { isLocalHostname, notFound, WORKER_ROUTES } from './routes';

export default {
  async fetch(request: Request, env: HealthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== 'api.catalystlab.tech' && !isLocalHostname(url.hostname)) return notFound();
    return healthRoute(request, {
      worker: 'deploy-api', routePattern: WORKER_ROUTES.deploy,
      bindings: { database: 'not_configured', queue: 'not_configured', assetStore: 'not_configured' }, env,
    }) ?? notFound();
  },
};
