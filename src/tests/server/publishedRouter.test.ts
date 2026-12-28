// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { D1Database } from '../../api/apps';
import { shouldFallback } from '../../router/published';
import { MemoryAssetCache, MemoryAssetStore } from '../../storage/memory';
import { assetKey } from '../../storage/utils';
import { createTenantRouter } from '../../workers/tenant-router';

const ROUTE = { id: 'app-1', subdomain: 'alice', current_version: 'ver-1', asset_prefix: 'apps/app-1/ver-1/', entry: 'index.html' };

/** Minimal D1 double: returns the live route for any label, and can fail the next queries on demand. */
function fakeDb() {
  let failures = 0;
  const prepare = vi.fn((_query: string) => {
    const statement = {
      bind: () => statement,
      first: async () => {
        if (failures > 0) { failures -= 1; throw new Error('D1_ERROR: too many rows read'); }
        return ROUTE;
      },
      all: async () => ({ results: [] }),
      run: async () => ({}),
    };
    return statement;
  });
  const db = { prepare, batch: async () => [] } as unknown as D1Database & { prepare: typeof prepare };
  return { db, prepare, failNext(count = 1) { failures = count; } };
}

async function seed(store: MemoryAssetStore) {
  await store.put(assetKey('app-1', 'ver-1', 'index.html'), new TextEncoder().encode('<!doctype html><title>shell</title>').buffer, { contentType: 'text/html; charset=utf-8', cacheControl: 'no-cache' } as never);
  await store.put(assetKey('app-1', 'ver-1', 'assets/app.js'), new TextEncoder().encode('console.log(1)').buffer, { contentType: 'text/javascript', cacheControl: 'public, max-age=31536000, immutable' } as never);
}

describe('shouldFallback', () => {
  it('never falls back for a path with an extension', () => {
    expect(shouldFallback('/main.a3f9c2.js', 'text/html')).toBe(false);
    expect(shouldFallback('/styles.css', null)).toBe(false);
    expect(shouldFallback('/fonts/inter.woff2', 'text/html')).toBe(false);
  });

  it('falls back only for extensionless navigations', () => {
    expect(shouldFallback('/dashboard', 'text/html,application/xhtml+xml')).toBe(true);
    expect(shouldFallback('/dashboard', null)).toBe(true);
    expect(shouldFallback('/api-data', 'application/json')).toBe(false);
  });
});

describe('published tenant router', () => {
  it('404s a missing hashed .js with SPA fallback enabled, never returning HTML', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db } = fakeDb();
    const router = createTenantRouter({ store, spaFallback: true });
    const response = await router.fetch(new Request('https://alice.catalystlab.tech/main.a3f9c2.js', { headers: { Accept: 'text/html' } }), { DB: db });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type') ?? '').not.toContain('text/html');
  });

  it('serves the shell for an extensionless navigation only when the flag is on', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db } = fakeDb();
    const on = await createTenantRouter({ store, spaFallback: true }).fetch(new Request('https://alice.catalystlab.tech/dashboard', { headers: { Accept: 'text/html' } }), { DB: db });
    expect(on.status).toBe(200);
    expect(await on.text()).toContain('shell');
    const off = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/dashboard', { headers: { Accept: 'text/html' } }), { DB: db });
    expect(off.status).toBe(404);
  });

  it('serves an existing script with its JavaScript content type', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db } = fakeDb();
    const response = await createTenantRouter({ store, spaFallback: true }).fetch(new Request('https://alice.catalystlab.tech/assets/app.js'), { DB: db });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('javascript');
  });

  it('keeps serving a warmed tenant from cache when D1 hits its quota, never surfacing the D1 error', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const cache = new MemoryAssetCache();
    const { db, failNext } = fakeDb();
    const router = createTenantRouter({ store, cache });
    expect((await router.fetch(new Request('https://alice.catalystlab.tech/'), { DB: db })).status).toBe(200);
    failNext(1);
    const degraded = await router.fetch(new Request('https://alice.catalystlab.tech/'), { DB: db });
    expect(degraded.status).toBe(200);
    expect(await degraded.text()).toContain('shell');
  });

  it('returns a static 503 for an uncached tenant during D1 failure, without the raw error text', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db, failNext } = fakeDb();
    failNext(1);
    const response = await createTenantRouter({ store, cache: new MemoryAssetCache() }).fetch(new Request('https://bob.catalystlab.tech/'), { DB: db });
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(await response.text()).not.toMatch(/D1_|quota|too many rows/i);
  });

  it('defends reserved labels in the router even if a D1 row exists for them', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db, prepare } = fakeDb();
    const router = createTenantRouter({ store, cache: new MemoryAssetCache() });
    for (const host of ['api', 'hooks', 'auth', 'staging']) {
      const response = await router.fetch(new Request(`https://${host}.catalystlab.tech/`), { DB: db });
      expect(response.status).toBe(404);
    }
    expect(prepare).not.toHaveBeenCalled();
  });

  it('never routes www to a tenant lookup', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db, prepare } = fakeDb();
    const marketing = { fetch: vi.fn(async () => new Response('marketing', { status: 200 })) };
    const response = await createTenantRouter({ store }).fetch(new Request('https://www.catalystlab.tech/'), { DB: db, MARKETING: marketing });
    expect(await response.text()).toBe('marketing');
    expect(prepare).not.toHaveBeenCalled();
  });
});
