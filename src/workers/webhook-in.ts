import { healthRoute, type HealthEnv } from '../health';
import { isLocalHostname, notFound, WORKER_ROUTES } from './routes';

export default {
  async fetch(request: Request, env: HealthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== 'hooks.catalystlab.tech' && !isLocalHostname(url.hostname)) return notFound();
    return healthRoute(request, {
      worker: 'webhook-in', routePattern: WORKER_ROUTES.webhook,
      bindings: { database: 'not_configured', queue: 'not_configured', githubWebhookSecret: 'not_configured' }, env,
    }) ?? notFound();
  },
};
