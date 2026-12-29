// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1Database } from '../../api/apps';
import { FALLBACK_TENANT_LIMIT_PER_MINUTE } from '../../workers/tenant-router';
import { MemoryAssetCache } from '../../storage/memory';

// The production entry point is the default export. These tests call it directly, with the Cache API stubbed, so they
// prove the wiring rather than a constructed router. A default export with no cache silently disables the rate-limit
// fallback and the edge cache; that is the defect this file exists to catch.
const ROUTE = { id: 'app-1', subdomain: 'alice', current_version: 'ver-1', asset_prefix: 'apps/app-1/ver-1/', entry: 'index.html', status: 'live', spa: 0 };
const db = {
  prepare: () => {
    const statement = { bind: () => statement, first: async () => ROUTE, all: async () => ({ results: [] }), run: async () => ({}) };
    return statement;
  },
  batch: async () => [],
} as unknown as D1Database;

describe('the default export is wired to the Workers Cache API', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T12:00:30Z')); // mid-minute, so one minute bucket covers every request below
    vi.stubGlobal('caches', { default: new MemoryAssetCache() });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('enforces the per-tenant fallback limit through caches.default: the 61st request in a minute is 429', async () => {
    const { default: router } = await import('../../workers/tenant-router');
    const env = { DB: db, ASSET_STORE: 'memory' as const };
    for (let index = 0; index < FALLBACK_TENANT_LIMIT_PER_MINUTE; index += 1) {
      const response = await router.fetch(new Request('https://alice.catalystlab.tech/'), env);
      expect(response.status).not.toBe(429);
    }
    expect((await router.fetch(new Request('https://alice.catalystlab.tech/'), env)).status).toBe(429);
  });

  it('without caches.default there is no limit: the wiring, not the code path, is what the first test proves', async () => {
    vi.stubGlobal('caches', undefined);
    const { default: router } = await import('../../workers/tenant-router');
    const env = { DB: db, ASSET_STORE: 'memory' as const };
    for (let index = 0; index < FALLBACK_TENANT_LIMIT_PER_MINUTE + 5; index += 1) {
      expect((await router.fetch(new Request('https://alice.catalystlab.tech/'), env)).status).not.toBe(429);
    }
  });
});
