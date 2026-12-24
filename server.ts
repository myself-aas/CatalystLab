import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createViteServer } from 'vite';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createApp } from './server/app';
import { logger } from './server/core/logger';
import { htmlMetadataFor } from './src/config/site';
import { htmlResponseHeaders, navigationTarget } from './server/publicRoutes';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.development.local'), quiet: true });
dotenv.config({ quiet: true });

function resolveDistDir(): string {
  return typeof __dirname !== 'undefined' ? path.join(__dirname, 'client') : path.join(process.cwd(), 'dist', 'client');
}

async function startServer(): Promise<void> {
  const app = await createApp();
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

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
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
