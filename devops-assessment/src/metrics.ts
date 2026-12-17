import { Counter, Histogram, Registry } from 'prom-client';
import type { Request, Response, NextFunction } from 'express';

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

export function createMetrics() {
  const register = new Registry();
  const httpRequestsTotal = new Counter({
    name: 'http_requests_total',
    help: 'Total HTTP requests completed.',
    labelNames: ['method', 'route', 'status_code'] as const,
    registers: [register],
  });
  const httpErrorsTotal = new Counter({
    name: 'http_errors_total',
    help: 'Total HTTP requests completed with a 4xx or 5xx response.',
    labelNames: ['method', 'route', 'status_code'] as const,
    registers: [register],
  });
  const httpRequestDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration in seconds.',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });
  return { register, httpRequestsTotal, httpErrorsTotal, httpRequestDuration };
}

export type HttpMetrics = ReturnType<typeof createMetrics>;

function routeLabel(req: Request): string {
  const routePath = req.route?.path;
  if (typeof routePath !== 'string' || !routePath.startsWith('/')) return 'unmatched';
  return `${req.baseUrl}${routePath}`.slice(0, 100);
}

export function metricsMiddleware(metrics: HttpMetrics) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    res.once('finish', () => {
      const statusCode = String(Math.min(599, Math.max(100, res.statusCode)));
      const labels = {
        method: METHODS.has(req.method) ? req.method : 'OTHER',
        route: routeLabel(req),
        status_code: statusCode,
      };
      metrics.httpRequestsTotal.inc(labels);
      if (res.statusCode >= 400) metrics.httpErrorsTotal.inc(labels);
      metrics.httpRequestDuration.observe(labels, Number(process.hrtime.bigint() - startedAt) / 1e9);
    });
    next();
  };
}
