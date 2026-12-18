import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFirebaseConfigured } from '@/lib/firebaseConfig';

const requiredEnv = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

beforeEach(() => {
  requiredEnv.forEach((key) => vi.stubEnv(key, 'configured-value'));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isFirebaseConfigured', () => {
  it('returns true when all required Firebase settings are present', () => {
    expect(isFirebaseConfigured()).toBe(true);
  });

  it.each(requiredEnv)('returns false when %s is missing', (key) => {
    vi.stubEnv(key, '');
    expect(isFirebaseConfigured()).toBe(false);
  });
});
