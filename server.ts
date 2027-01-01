import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createViteServer } from 'vite';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createApp } from './server/app';
import { logger } from './server/core/logger';
import { getDb } from './server/db';
import { startDeploymentWorkers } from './server/agents/deploymentWorkers';
import { startMaintenanceWorkers } from './server/agents/maintenanceWorkers';
import { skillIndexHandler } from './server/agents/skillIndex';
import type { AgentDb } from './server/agents/db';
import { htmlMetadataFor } from './src/config/site';
import { PUBLIC_CONFIG_SCRIPT_PATH, publicConfigScript, publicSupabaseConfigFromEnv } from './src/lib/supabaseShared';
import { htmlResponseHeaders, navigationTarget } from './server/publicRoutes';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.development.local'), quiet: true });
dotenv.config({ quiet: true });

function resolveDistDir(): string {
  return typeof __dirname !== 'undefined' ? path.join(__dirname, 'client') : path.join(process.cwd(), 'dist', 'client');
}

async function startServer(): Promise<void> {
  const app = await createApp();

  // Public browser config from runtime variables, so sign-in works even when
  // the bundle was built without VITE_SUPABASE_* values. Only validated
  // public values are emitted; secret keys result in an inert script.
  app.get(PUBLIC_CONFIG_SCRIPT_PATH, (_req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(publicConfigScript(publicSupabaseConfigFromEnv(process.env)));
  });

  // D17: skills-discovery index at the well-known location, behind
  // SKILLS_INDEX=1. Read-only discovery metadata with SHA-256 digests.
  app.get('/.well-known/agent-skills/index.json', skillIndexHandler());
  const configuredPort = Number.parseInt(process.env.PORT || '', 10);
  const port = Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort <= 65535 ? configuredPort : 3000;
  const host = process.env.HOST || '0.0.0.0';
  const httpServer = createHttpServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = resolveDistDir();
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') { next(); return; }
      const target = navigationTarget(req.path);
      if (target.kind === 'redirect') {
        const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
        res.redirect(308, `${target.location}${query}`);
        return;
      }
      if (target.kind === 'asset') { next(); return; }
      const route = target.route;
      const file = path.join(distPath, route.file);
      if (!existsSync(file)) {
        res.status(500).json({ ok: false, error: 'Application shell is unavailable.' });
        return;
      }
      for (const [key, value] of Object.entries(htmlResponseHeaders(route, target.status))) res.setHeader(key, value);
      res.status(target.status).sendFile(file);
    });

    app.use(express.static(distPath, {
      index: false,
      redirect: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }));

    app.use((_req, res) => res.status(404).json({ ok: false, error: 'Not found.' }));
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
      },
      appType: 'custom',
    });

    app.use(vite.middlewares);
    app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') { next(); return; }
        const target = navigationTarget(req.path);
        if (target.kind === 'redirect') {
          const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
          res.redirect(308, `${target.location}${query}`);
          return;
        }
        if (target.kind === 'asset') { res.status(404).end(); return; }
        const rawTemplate = await readFile(path.resolve(process.cwd(), 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, htmlMetadataFor(rawTemplate, target.route));
        const withoutHmrClient = transformed.replace(
          /<script\b[^>]*\bsrc=["'][^"']*\/@vite\/client(?:\?[^"']*)?["'][^>]*><\/script>/gi,
          '',
        );
        for (const [key, value] of Object.entries(htmlResponseHeaders(target.route, target.status))) res.setHeader(key, value);
        res.status(target.status).setHeader('Content-Type', 'text/html; charset=utf-8').end(withoutHmrClient);
      } catch (error) {
        next(error);
      }
    });
  }

  httpServer.listen(port, host, () => {
    logger.info({ host, port, env: process.env.NODE_ENV || 'development' }, `[CatalystLab] Server listening on http://${host}:${port}`);
  });

  // Background workers need the database; the HTTP surface does not.
  // Without DATABASE_URL (e.g. CI smoke checks, fail-closed previews) the
  // API still serves /api/health and fails closed per request, so worker
  // startup must not take the whole process down.
  const workerDb = ((): AgentDb | null => {
    try {
      return getDb() as unknown as AgentDb;
    } catch (error) {
      logger.warn({ error }, '[CatalystLab] Database unavailable; background workers disabled');
      return null;
    }
  })();

  // D8: deployment outbox publisher + reconciliation sweeps. Timers are
  // unref'd; DEPLOYMENT_WORKERS=0 disables (e.g. multi-replica setups
  // that run a dedicated worker process).
  const workers = process.env.DEPLOYMENT_WORKERS === '0' || !workerDb
    ? null
    : startDeploymentWorkers(workerDb, {
        onError: (where, error) => {
          logger.error({ where, error }, `[CatalystLab] Deployment worker error (${where})`);
        },
      });
  if (workers) {
    logger.info('[CatalystLab] Deployment outbox publisher + reconciliation sweeps started');
  }

  // D12/D13: scheduled memory-expiry + retention sweeps and alert
  // notification delivery. MAINTENANCE_WORKERS=0 disables.
  const maintenance = process.env.MAINTENANCE_WORKERS === '0' || !workerDb
    ? null
    : startMaintenanceWorkers(workerDb, {
        onError: (where, error) => {
          logger.error({ where, error }, `[CatalystLab] Maintenance worker error (${where})`);
        },
      });
  if (maintenance) {
    logger.info('[CatalystLab] Maintenance sweeps + alert notification delivery started');
  }

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    workers?.stop();
    maintenance?.stop();
    logger.info({ signal }, '[CatalystLab] Graceful shutdown initiated');
    const forceTimer = setTimeout(() => {
      logger.warn({ signal }, '[CatalystLab] Shutdown drain deadline reached; closing remaining sockets');
      httpServer.closeAllConnections();
      process.exit(0);
    }, 10_000);

    httpServer.closeIdleConnections();
    httpServer.close(() => {
      logger.info({ signal }, '[CatalystLab] HTTP connections drained; exiting');
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((error: unknown) => {
  logger.error({ error }, 'Fatal server startup failure');
  process.exit(1);
});
