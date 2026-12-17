import express, { type Express, type ErrorRequestHandler } from 'express';
import type { AppConfig } from './config.js';
import { createLogger } from './logger.js';
import { createMetrics, metricsMiddleware } from './metrics.js';

export function createApp(config: AppConfig): Express {
  const app = express();
  const logger = createLogger(config.logLevel);
  const metrics = createMetrics();

  app.disable('x-powered-by');
  app.use(metricsMiddleware(metrics));
  app.use((req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.once('finish', () => {
      const route = req.route?.path;
      logger.info({
        method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(req.method) ? req.method : 'OTHER',
        route: typeof route === 'string' && route.startsWith('/') ? `${req.baseUrl}${route}` : 'unmatched',
        statusCode: res.statusCode,
        durationSeconds: Number(process.hrtime.bigint() - startedAt) / 1e9,
        environment: config.environment,
      }, 'http request completed');
    });
    next();
  });

  app.get('/', (_req, res) => {
    res.json({ message: 'Hello from DevOps Task!', status: 'running', version: config.version });
  });
  app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.get('/metrics', async (_req, res, next) => {
    try {
      res.setHeader('Content-Type', metrics.register.contentType);
      res.end(await metrics.register.metrics());
    } catch (error) {
      next(error);
    }
  });

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    logger.error({ error: error instanceof Error ? error.message : 'unknown error' }, 'request failed');
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(errorHandler);
  return app;
}
