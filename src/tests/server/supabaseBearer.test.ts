// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const originalLogLevel = vi.hoisted(() => { const original = process.env.LOG_LEVEL; process.env.LOG_LEVEL = 'silent'; return original; });
vi.mock('../../../src/lib/serverAuth', () => ({ verifySupabaseAccessToken: vi.fn(), supabaseOwnerId: (uid: string) => `supabase:${uid}` }));
vi.mock('../../../server/db', () => ({ getDb: vi.fn() }));

import { verifySupabaseAccessToken } from '../../../src/lib/serverAuth';
import { getDb } from '../../../server/db';
import { labAuthOwnerAliases, labProjects } from '../../../server/db/schema';
import { createApp } from '../../../server/app';

const mockedVerify = vi.mocked(verifySupabaseAccessToken);
const dialect = new PgDialect();
const aliasParams: unknown[][] = [];
const projectParams: unknown[][] = [];
let alias: { legacyOwnerId: string } | undefined;
let aliasFailure: Error | undefined;
let server: Server;
let baseUrl: string;
const envKeys = ['DATABASE_URL'] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

beforeAll(async () => {
  process.env.DATABASE_URL = 'postgres://tester:tester@127.0.0.1:54999/catalystlab_test';
  vi.mocked(getDb).mockReturnValue({
    select: () => ({ from: (table: unknown) => ({ where: (condition: SQL) => {
      if (table === labAuthOwnerAliases) return { limit: async () => {
        aliasParams.push(dialect.sqlToQuery(condition).params);
        if (aliasFailure) throw aliasFailure;
        return alias ? [alias] : [];
      } };
      if (table === labProjects) return { orderBy: () => ({ limit: async () => {
        projectParams.push(dialect.sqlToQuery(condition).params);
        return [];
      } }) };
      throw new Error('Unexpected table');
    } }) }),
  } as unknown as ReturnType<typeof getDb>);
  const app = await createApp();
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  for (const key of envKeys) { const value = originalEnv.get(key); if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  if (originalLogLevel === undefined) delete process.env.LOG_LEVEL; else process.env.LOG_LEVEL = originalLogLevel;
  await new Promise<void>((resolve, reject) => { server.closeAllConnections?.(); server.close((error) => (error ? reject(error) : resolve())); });
});

beforeEach(() => { mockedVerify.mockReset(); aliasParams.length = 0; projectParams.length = 0; alias = undefined; aliasFailure = undefined; });

describe('Supabase bearer sessions on the workspace API', () => {
  it('answers 401 when a presented token cannot be verified', async () => {
    mockedVerify.mockResolvedValue(null);
    const response = await fetch(`${baseUrl}/api/workspace/projects`, { headers: { Authorization: 'Bearer bad-token' } });
    expect(response.status).toBe(401);
    expect((await response.json()).error).toContain('could not be verified');
    expect(mockedVerify).toHaveBeenCalledWith('bad-token');
    expect(aliasParams).toEqual([]);
  });

  it('scopes reads to the verified Supabase identity', async () => {
    mockedVerify.mockResolvedValue({ uid: 'supabase-user', email: null });
    const response = await fetch(`${baseUrl}/api/workspace/projects`, { headers: { Authorization: 'Bearer good-token' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, projects: [] });
    expect(aliasParams).toEqual([['supabase-user']]);
    expect(projectParams).toEqual([['supabase:supabase-user']]);
  });

  it('uses an explicitly linked legacy owner without trusting client ownership', async () => {
    mockedVerify.mockResolvedValue({ uid: 'linked-user', email: 'verified@example.test' });
    alias = { legacyOwnerId: 'firebase:legacy-owner' };
    const response = await fetch(`${baseUrl}/api/workspace/projects?userId=someone-else`, { headers: { Authorization: 'Bearer linked-token' } });
    expect(response.status).toBe(200);
    expect(projectParams).toEqual([['firebase:legacy-owner']]);
  });

  it.each([false, true])('allows new owner keys when the optional alias table is absent (nested: %s)', async (nested) => {
    mockedVerify.mockResolvedValue({ uid: 'supabase-user', email: null });
    aliasFailure = nested ? Object.assign(new Error('query failed'), { cause: { code: '42P01' } }) : Object.assign(new Error('missing table'), { code: '42P01' });
    const response = await fetch(`${baseUrl}/api/workspace/projects`, { headers: { Authorization: 'Bearer good-token' } });
    expect(response.status).toBe(200);
    expect(projectParams).toEqual([['supabase:supabase-user']]);
  });

  it('answers 401 when no bearer token is presented', async () => {
    const response = await fetch(`${baseUrl}/api/workspace/projects`);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toContain('Sign in');
    expect(mockedVerify).not.toHaveBeenCalled();
  });

  it('fails closed when the owner lookup cannot reach storage', async () => {
    mockedVerify.mockResolvedValue({ uid: 'supabase-user', email: null });
    aliasFailure = new Error('database unavailable');
    const response = await fetch(`${baseUrl}/api/workspace/projects`, { headers: { Authorization: 'Bearer good-token' } });
    expect(response.status).toBe(503);
    expect(projectParams).toEqual([]);
  });
});
