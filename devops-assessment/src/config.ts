import { createRequire } from 'node:module';

export interface AppConfig {
  port: number;
  logLevel: string;
  environment: string;
  version: string;
}

const LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);
const require = createRequire(import.meta.url);
const packageMetadata = require('../package.json') as { version?: unknown };

const rawPackageVersion: unknown = packageMetadata.version;
if (typeof rawPackageVersion !== 'string') {
  throw new Error('Assessment package.json must contain a valid semantic version.');
}
const packageVersion: string = rawPackageVersion;
if (!/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(packageVersion)) {
  throw new Error('Assessment package.json must contain a valid semantic version.');
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const rawPort = env.PORT ?? '3000';
  if (!/^\d+$/.test(rawPort)) throw new Error('PORT must be an integer between 1 and 65535.');
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  const logLevel = env.LOG_LEVEL ?? 'info';
  if (!LOG_LEVELS.has(logLevel)) throw new Error(`Unsupported LOG_LEVEL: ${logLevel}`);
  const environment = env.NODE_ENV ?? 'development';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(environment)) {
    throw new Error('NODE_ENV must contain 1-64 letters, numbers, underscores, or hyphens.');
  }
  return {
    port,
    logLevel,
    environment,
    version: packageVersion,
  };
}
