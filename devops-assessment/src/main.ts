import { createServer, type Server } from 'node:http';
import type { Express } from 'express';
import type { AppConfig } from './config.js';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { createLogger } from './logger.js';

export interface ServerHandle {
  server: Server;
  close(signal: string): Promise<void>;
}

export async function startServer(config: AppConfig, app: Express = createApp(config)): Promise<ServerHandle> {
  const logger = createLogger(config.logLevel);
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, '0.0.0.0', () => {
      server.off('error', reject);
      resolve();
    });
  });

  logger.info({ port: config.port, environment: config.environment }, 'assessment service listening');
  let closePromise: Promise<void> | undefined;
  return {
    server,
    close(signal: string): Promise<void> {
      if (closePromise) return closePromise;
      logger.info({ signal }, 'graceful shutdown started');
      closePromise = new Promise<void>((resolve, reject) => {
        const forceTimer = setTimeout(() => {
          logger.warn({ signal }, 'shutdown deadline reached; closing remaining connections');
          server.closeAllConnections();
        }, 10_000);
        forceTimer.unref();
        server.close((error) => {
          clearTimeout(forceTimer);
          if (error) reject(error);
          else {
            logger.info({ signal }, 'graceful shutdown complete');
            resolve();
          }
        });
        // Call after close() to avoid a new connection racing between these APIs.
        server.closeIdleConnections();
      });
      return closePromise;
    },
  };
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const handle = await startServer(config);
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    void handle.close(signal).then(() => process.exit(0)).catch((error: unknown) => {
      createLogger(config.logLevel).fatal({ error }, 'shutdown failed');
      process.exit(1);
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main().catch((error: unknown) => {
    process.stderr.write(`${JSON.stringify({ level: 'fatal', msg: 'service startup failed', error: error instanceof Error ? error.message : 'unknown error' })}\n`);
    process.exitCode = 1;
  });
}
