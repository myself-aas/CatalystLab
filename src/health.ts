export type BindingStatus = 'configured' | 'missing' | 'not_configured';

export interface HealthEnv {
  BUILD_SHA?: string;
  REQUESTS_USED_TODAY?: string | number;
  DAILY_REQUEST_LIMIT?: string | number;
  [key: string]: unknown;
}

export interface HealthOptions {
  worker: string;
  routePattern: string;
  bindings: Record<string, BindingStatus>;
  env: HealthEnv;
}

function nonNegativeInteger(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function healthRoute(request: Request, options: HealthOptions): Response | null {
  if (new URL(request.url).pathname !== '/__health') return null;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
  }
  return healthResponse(request, options);
}

export function healthResponse(request: Request, options: HealthOptions): Response {
  const limit = nonNegativeInteger(options.env.DAILY_REQUEST_LIMIT) ?? 100_000;
  const used = nonNegativeInteger(options.env.REQUESTS_USED_TODAY);
  const budget = {
    limit,
    used,
    remaining: used === null ? null : Math.max(0, limit - used),
    source: used === null ? 'not_configured' : 'environment',
  };
  const body = JSON.stringify({
    ok: true,
    worker: options.worker,
    buildSha: typeof options.env.BUILD_SHA === 'string' && options.env.BUILD_SHA.trim() ? options.env.BUILD_SHA.trim() : null,
    routePattern: options.routePattern,
    bindings: options.bindings,
    dailyRequestBudget: budget,
  });
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
