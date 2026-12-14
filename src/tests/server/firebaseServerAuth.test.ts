// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';

const envKeys = ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_SERVICE_ACCOUNT_PATH'] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

function clearServiceAccountEnv(): void {
  for (const key of envKeys) delete process.env[key];
}

async function loadServerAuth() {
  vi.resetModules();
  return import('../../../src/lib/serverAuth');
}

afterEach(() => {
  clearServiceAccountEnv();
  for (const key of envKeys) {
    const value = originalEnv.get(key);
    if (value !== undefined) process.env[key] = value;
  }
  vi.resetModules();
});

describe('Firebase server verification', () => {
  it('fails closed when no service account is configured', async () => {
    clearServiceAccountEnv();
    const { verifyFirebaseIdToken } = await loadServerAuth();
    expect(await verifyFirebaseIdToken('any-token')).toBeNull();
    expect(await verifyFirebaseIdToken(undefined)).toBeNull();
    expect(await verifyFirebaseIdToken('')).toBeNull();
    expect(await verifyFirebaseIdToken(123)).toBeNull();
  });

  it('fails closed when FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON', async () => {
    clearServiceAccountEnv();
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{not-json';
    const { verifyFirebaseIdToken } = await loadServerAuth();
    expect(await verifyFirebaseIdToken('header.payload.signature')).toBeNull();
  });

  it('fails closed when FIREBASE_SERVICE_ACCOUNT_JSON is not an object', async () => {
    clearServiceAccountEnv();
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '"just-a-string"';
    const { verifyFirebaseIdToken } = await loadServerAuth();
    expect(await verifyFirebaseIdToken('header.payload.signature')).toBeNull();
  });

  it('rejects unverifiable tokens when the CI fixture credential is configured', async () => {
    clearServiceAccountEnv();
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH = path.join(
      process.cwd(),
      '.github/fixtures/ci-service-account.json',
    );
    const { verifyFirebaseIdToken } = await loadServerAuth();
    expect(await verifyFirebaseIdToken('not-a-jwt')).toBeNull();
  });

  it('fails closed when the service account file cannot be read', async () => {
    clearServiceAccountEnv();
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH = path.join(process.cwd(), 'does-not-exist.json');
    const { verifyFirebaseIdToken } = await loadServerAuth();
    expect(await verifyFirebaseIdToken('header.payload.signature')).toBeNull();
  });

  it('namespaces Firebase owners so they cannot collide with Better Auth IDs', async () => {
    const { firebaseOwnerId } = await loadServerAuth();
    expect(firebaseOwnerId('uid-123')).toBe('firebase:uid-123');
  });
});
