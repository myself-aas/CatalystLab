import { healthRoute, type HealthEnv } from '../health';
import { isLocalHostname, notFound, WORKER_ROUTES } from './routes';

export default {
  async fetch(request: Request, env: HealthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== 'auth.catalystlab.tech' && !isLocalHostname(url.hostname)) return notFound();
    return healthRoute(request, {
      worker: 'oauth-callback', routePattern: WORKER_ROUTES.oauth,
      bindings: { database: 'not_configured', oauthState: 'not_configured', oauthClients: 'not_configured' }, env,
    }) ?? notFound();
  },
};
