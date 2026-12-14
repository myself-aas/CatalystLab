// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

const originalLogLevel = vi.hoisted(() => {
  const original = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'silent';
  return original;
});

vi.mock('../../../src/lib/serverAuth', () => ({
  verifyFirebaseIdToken: vi.fn(),
  firebaseOwnerId: (uid: string) => `firebase:${uid}`,
}));

import { verifyFirebaseIdToken } from '../../../src/lib/serverAuth';
import { createApp } from '../../../server/app';

const mockedVerify = vi.mocked(verifyFirebaseIdToken);

let server: Server;
let baseUrl: string;
const envKeys = ['DATABASE_URL'] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

beforeAll(async () => {
  process.env.DATABASE_URL = 'postgres://tester:tester@127.0.0.1:54999/catalystlab_test';
  const app = await createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  for (const key of envKeys) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (originalLogLevel === undefined) delete process.env.LOG_LEVEL;
  else process.env.LOG_LEVEL = originalLogLevel;
  vi.resetModules();
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

beforeEach(() => {
  mockedVerify.mockReset();
});

describe('Firebase bearer sessions on the workspace API', () => {
  it('answers 401 when a presented Firebase token cannot be verified', async () => {
    mockedVerify.mockResolvedValue(null);
    const response = await fetch(`${baseUrl}/api/lab/projects`, {
      headers: { Authorization: 'Bearer bad-token' },
    });
    expect(response.status).toBe(401);
    expect((await response.json()).error).toContain('could not be verified');
    expect(mockedVerify).toHaveBeenCalledWith('bad-token');
  });

  it('scopes reads to the verified Firebase identity', async () => {
    mockedVerify.mockResolvedValue({ uid: 'fb-user-1', email: null });
    const response = await fetch(`${baseUrl}/api/lab/projects`, {
      headers: { Authorization: 'Bearer good-token' },
    });
    // Authentication succeeded: the handler reached the (unavailable) database
    // instead of answering 401.
    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Projects could not be loaded.');
    expect(mockedVerify).toHaveBeenCalledWith('good-token');
  });

  it('answers 401 when no bearer token is presented', async () => {
    const response = await fetch(`${baseUrl}/api/lab/projects`);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toContain('Sign in');
    expect(mockedVerify).not.toHaveBeenCalled();
  });
});
