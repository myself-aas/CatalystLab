// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { D1Database } from '../../api/apps';
import { shouldFallback } from '../../router/published';
import { CSP_PROFILES, cspHeaders } from '../../security/csp';
import { MemoryAssetCache, MemoryAssetStore } from '../../storage/memory';
import { assetKey } from '../../storage/utils';
import { FALLBACK_TENANT_LIMIT_PER_MINUTE, createTenantRouter } from '../../workers/tenant-router';

type Route = { id: string; subdomain: string; current_version: string; asset_prefix: string; entry: string; status: string; spa: number };
const LIVE: Route = { id: 'app-1', subdomain: 'alice', current_version: 'ver-1', asset_prefix: 'apps/app-1/ver-1/', entry: 'index.html', status: 'live', spa: 0 };

/** Minimal D1 double: returns one route row, and can fail the next queries on demand. */
function fakeDb(route: Route = LIVE) {
  let failures = 0;
  const prepare = vi.fn((_query: string) => {
    const statement = {
      bind: () => statement,
      first: async () => {
        if (failures > 0) { failures -= 1; throw new Error('D1_ERROR: too many rows read'); }
        return route;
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

describe('SPA fallback is a per-app flag', () => {
  it('404s a missing hashed .js for an spa app and never returns HTML', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db } = fakeDb({ ...LIVE, spa: 1 });
    const response = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/main.a3f9c2.js', { headers: { Accept: 'text/html' } }), { DB: db });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type') ?? '').not.toContain('text/html');
  });

  it('serves the shell for an extensionless navigation only when the app has spa=1', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const on = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/dashboard', { headers: { Accept: 'text/html' } }), { DB: fakeDb({ ...LIVE, spa: 1 }).db });
    expect(on.status).toBe(200);
    expect(await on.text()).toContain('shell');
    const off = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/dashboard', { headers: { Accept: 'text/html' } }), { DB: fakeDb(LIVE).db });
    expect(off.status).toBe(404);
  });

  it('serves an existing script with its JavaScript content type', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/assets/app.js'), { DB: fakeDb({ ...LIVE, spa: 1 }).db });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('javascript');
  });
});

describe('published tenant router', () => {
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

  it('returns a static 503 with noindex for an uncached tenant during D1 failure, without the raw error text', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db, failNext } = fakeDb();
    failNext(1);
    const response = await createTenantRouter({ store, cache: new MemoryAssetCache() }).fetch(new Request('https://bob.catalystlab.tech/'), { DB: db });
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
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

  it('caches a live route for 10 seconds, bounding activation and suspension lag', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const cache = new MemoryAssetCache();
    await createTenantRouter({ store, cache }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: fakeDb().db });
    const cached = await cache.match('https://alice.catalystlab.tech/__clab-route');
    expect(cached?.headers.get('cache-control')).toBe('s-maxage=10');
  });

  it('answers a non-live (pending) tenant with noindex 404', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: fakeDb({ ...LIVE, status: 'pending' }).db });
    expect(response.status).toBe(404);
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('applies the web CSP profile to every tenant response', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: fakeDb().db });
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  });
});

describe('per-subdomain rate limiting', () => {
  it('uses the Workers binding before any D1 read and returns 429 with Retry-After', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db, prepare } = fakeDb();
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const response = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: db, RATE_LIMITER: limiter });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(limiter.limit).toHaveBeenCalledWith({ key: 'alice' });
    expect(prepare).not.toHaveBeenCalled();
  });

  it('falls back to a per-tenant Cache API counter, isolating tenants from one another', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const cache = new MemoryAssetCache();
    const { db } = fakeDb();
    const router = createTenantRouter({ store, cache, now: () => 1_800_000_000_000 });
    let last: Response | undefined;
    for (let index = 0; index < FALLBACK_TENANT_LIMIT_PER_MINUTE; index += 1) last = await router.fetch(new Request('https://alice.catalystlab.tech/'), { DB: db });
    expect(last!.status).toBe(200);
    expect((await router.fetch(new Request('https://alice.catalystlab.tech/'), { DB: db })).status).toBe(429);
    expect((await router.fetch(new Request('https://bob.catalystlab.tech/'), { DB: fakeDb({ ...LIVE, subdomain: 'bob' }).db })).status).toBe(200);
  });
});

describe('configuration faults are 503, never 404', () => {
  it('names a missing DB binding and does not look like an absent tenant', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store }).fetch(new Request('https://alice.catalystlab.tech/'), {});
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toContain('DB');
  });

  it('names a missing Supabase URL when the store is not injected', async () => {
    const { db } = fakeDb();
    const response = await createTenantRouter({}).fetch(new Request('https://alice.catalystlab.tech/'), { DB: db, ASSET_STORE: 'supabase' });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('SUPABASE_URL');
  });

  it('names an asset store that cannot be constructed from its configuration', async () => {
    const { db } = fakeDb();
    const response = await createTenantRouter({}).fetch(new Request('https://alice.catalystlab.tech/'), { DB: db, ASSET_STORE: 'supabase', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ASSET_BUCKET: 'bad bucket!' });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('ASSET_STORE');
  });

  it('still answers 404 for an absent tenant once the configuration is complete', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db } = fakeDb(null as never);
    const response = await createTenantRouter({ store }).fetch(new Request('https://ghost.catalystlab.tech/'), { DB: db });
    expect(response.status).toBe(404);
  });

  it('does not check configuration for reserved or unparseable hosts', async () => {
    const response = await createTenantRouter({}).fetch(new Request('https://api.catalystlab.tech/'), {});
    expect(response.status).toBe(404);
  });
});

describe('CSP profile map', () => {
  it('keys frame-ancestors by profile and keeps web closed', () => {
    expect(CSP_PROFILES.web).toBe("frame-ancestors 'none'");
    expect(CSP_PROFILES.discord).toBe('frame-ancestors https://discord.com https://*.discordsays.com');
    expect(cspHeaders('discord')).toEqual({ 'Content-Security-Policy': CSP_PROFILES.discord });
    expect(cspHeaders()).toEqual({ 'Content-Security-Policy': CSP_PROFILES.web });
  });
});
