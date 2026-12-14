// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const envKeys = [
  'DATABASE_URL',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  'APP_ORIGIN',
  'NODE_ENV',
  'VERCEL_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'V0_RUNTIME_URL',
  'V0_DEV_APP_URL',
  'V0_BUILD_URL',
  'V0_SANDBOX_URL',
];
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

function setTestEnv(values: Record<string, string>) {
  for (const key of envKeys) delete process.env[key];
  Object.assign(process.env, values);
}

async function importConfiguredAuth() {
  vi.resetModules();
  const [{ auth }, database] = await Promise.all([
    import('../../../server/core/auth'),
    import('../../../server/db'),
  ]);
  expect(database.getDb()).toBeDefined();
  await database.getPool().end();
  return auth;
}

afterEach(() => {
  for (const key of envKeys) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
});

describe('Better Auth server configuration', () => {
  it('requires the Neon database URL before creating a pool', async () => {
    setTestEnv({ BETTER_AUTH_SECRET: 'test-secret-value-that-is-at-least-32-characters' });
    const database = await import('../../../server/db');
    expect(() => database.getPool()).toThrow('Database configuration is unavailable.');
  });

  it('fails closed when the signing secret is missing or too short', async () => {
    setTestEnv({ DATABASE_URL: 'postgres://test:test@127.0.0.1:5432/test', BETTER_AUTH_SECRET: 'short' });
    await expect(import('../../../server/core/auth')).rejects.toThrow('BETTER_AUTH_SECRET');
  });

  it('loads a development configuration with exact preview origins', async () => {
    setTestEnv({
      DATABASE_URL: 'postgres://test:test@127.0.0.1:5432/test',
      BETTER_AUTH_SECRET: 'test-secret-value-that-is-at-least-32-characters',
      NODE_ENV: 'development',
      V0_RUNTIME_URL: 'https://preview.example',
      V0_DEV_APP_URL: 'https://dev-preview.example',
      V0_BUILD_URL: 'https://build-preview.example',
      V0_SANDBOX_URL: 'https://sandbox-preview.example',
    });
    expect(await importConfiguredAuth()).toBeDefined();
  });

  it('loads a production configuration using the project deployment URL', async () => {
    setTestEnv({
      DATABASE_URL: 'postgres://test:test@127.0.0.1:5432/test',
      BETTER_AUTH_SECRET: 'test-secret-value-that-is-at-least-32-characters',
      NODE_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example',
      VERCEL_URL: 'preview.example',
      APP_ORIGIN: 'https://www.catalystlab.tech',
    });
    expect(await importConfiguredAuth()).toBeDefined();
  });
});
