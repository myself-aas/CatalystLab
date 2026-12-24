interface WorkerEnv {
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
    return env.ASSETS.fetch(request);
  },
};
