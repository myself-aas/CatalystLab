// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { D1Database } from '../../api/apps';
import { shouldFallback } from '../../router/published';
import { CSP_PROFILES, cspHeaders } from '../../security/csp';
import { CachedAssetStore } from '../../storage/cache';
import { MemoryAssetCache, MemoryAssetStore, NOOP_ASSET_EGRESS } from '../../storage/memory';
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
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/main.a3f9c2.js', { headers: { Accept: 'text/html' } }), { DB: db });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type') ?? '').not.toContain('text/html');
  });

  it('serves the shell for an extensionless navigation only when the app has spa=1', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const on = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/dashboard', { headers: { Accept: 'text/html' } }), { DB: fakeDb({ ...LIVE, spa: 1 }).db });
    expect(on.status).toBe(200);
    expect(await on.text()).toContain('shell');
    const off = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/dashboard', { headers: { Accept: 'text/html' } }), { DB: fakeDb(LIVE).db });
    expect(off.status).toBe(404);
  });

  it('serves an existing script with its JavaScript content type', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/assets/app.js'), { DB: fakeDb({ ...LIVE, spa: 1 }).db });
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
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://www.catalystlab.tech/'), { DB: db, MARKETING: marketing });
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
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: fakeDb({ ...LIVE, status: 'pending' }).db });
    expect(response.status).toBe(404);
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('applies the web CSP profile to every tenant response', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: fakeDb().db });
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  });
});

describe('per-subdomain rate limiting', () => {
  it('uses the Workers binding before any D1 read and returns 429 with Retry-After', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db, prepare } = fakeDb();
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: db, RATE_LIMITER: limiter });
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

describe('tenant-route HTTP semantics: Range, conditional GET, HEAD, OPTIONS', () => {
  // assets/app.js is 'console.log(1)' = 14 bytes; the shell is served from the same store.
  const JS = 'https://alice.catalystlab.tech/assets/app.js';
  const get = async (url: string, init: RequestInit = {}) => {
    const store = new MemoryAssetStore(); await seed(store);
    return createTenantRouter({ store, cache: null }).fetch(new Request(url, init), { DB: fakeDb(LIVE).db });
  };

  it('returns 206 with Content-Range for a satisfiable range and keeps the CSP and immutable cache headers', async () => {
    const response = await get(JS, { headers: { Range: 'bytes=0-6' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-6/14');
    expect(await response.text()).toBe('console');
    expect(response.headers.get('content-security-policy')).toBeTruthy();
    expect(response.headers.get('cache-control')).toContain('immutable');
  });

  it('returns 416 with the total size for a range past the end, and for a malformed range', async () => {
    const past = await get(JS, { headers: { Range: 'bytes=100-' } });
    expect(past.status).toBe(416);
    expect(past.headers.get('content-range')).toBe('bytes */14');
    expect(past.headers.get('content-security-policy')).toBeTruthy();
    const malformed = await get(JS, { headers: { Range: 'bytes=abc' } });
    expect(malformed.status).toBe(416);
  });

  it('returns 304 with an empty body and the ETag when If-None-Match matches, and keeps the CSP header', async () => {
    const first = await get(JS);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    const conditional = await get(JS, { headers: { 'If-None-Match': etag! } });
    expect(conditional.status).toBe(304);
    expect(conditional.headers.get('etag')).toBe(etag);
    expect(await conditional.text()).toBe('');
    expect(conditional.headers.get('content-security-policy')).toBeTruthy();
  });

  it('returns the full 200 body when If-None-Match does not match', async () => {
    const response = await get(JS, { headers: { 'If-None-Match': '"not-the-tag"' } });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('console.log(1)');
  });

  it('ignores Range when If-Range names a different validator, so the full body is returned', async () => {
    const response = await get(JS, { headers: { Range: 'bytes=0-6', 'If-Range': '"stale"' } });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('console.log(1)');
  });

  it('answers HEAD with the same status and length but no body, including for a range', async () => {
    const full = await get(JS, { method: 'HEAD' });
    expect(full.status).toBe(200);
    expect(full.headers.get('content-length')).toBe('14');
    expect(await full.text()).toBe('');
    const partial = await get(JS, { method: 'HEAD', headers: { Range: 'bytes=0-6' } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe('bytes 0-6/14');
    expect(await partial.text()).toBe('');
  });

  it('answers OPTIONS with 204 and an Allow list, and rejects other methods with 405', async () => {
    const options = await get(JS, { method: 'OPTIONS' });
    expect(options.status).toBe(204);
    expect(options.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
    const post = await get(JS, { method: 'POST' });
    expect(post.status).toBe(405);
  });
});

describe('cache-hit path: Range and 304 served from the asset cache, not origin', () => {
  // The cache decorator is where both past defects lived, so these tests run the real CachedAssetStore
  // in front of an origin whose get/head calls are counted. A cache hit must not reach the origin.
  // Only hashed asset keys are cached (a stable URL cannot go stale). The fixture is a hashed copy of app.js.
  const JS = 'https://alice.catalystlab.tech/assets/app.a3f9c2.js';
  async function warmed() {
    const origin = new MemoryAssetStore(); await seed(origin);
    await origin.put(assetKey('app-1', 'ver-1', 'assets/app.a3f9c2.js'), new TextEncoder().encode('console.log(1)').buffer, { contentType: 'text/javascript', cacheControl: 'public, max-age=31536000, immutable' } as never);
    const getSpy = vi.spyOn(origin, 'get'); const headSpy = vi.spyOn(origin, 'head');
    const store = new CachedAssetStore(origin, { cache: new MemoryAssetCache(), egress: NOOP_ASSET_EGRESS });
    const router = createTenantRouter({ store, cache: new MemoryAssetCache() });
    const env = { DB: fakeDb(LIVE).db };
    // Warm the full entry and read the body to completion so the cache write has finished.
    const warm = await router.fetch(new Request(JS), env);
    expect(warm.status).toBe(200);
    const etag = warm.headers.get('etag');
    expect(await warm.text()).toBe('console.log(1)');
    const originCalls = () => getSpy.mock.calls.length + headSpy.mock.calls.length;
    const baseline = originCalls();
    return { router, env, etag, originCalls, baseline };
  }

  it('serves a Range request from the cached full object as 206 with the correct Content-Range, without origin', async () => {
    const { router, env, baseline, originCalls } = await warmed();
    const response = await router.fetch(new Request(JS, { headers: { Range: 'bytes=0-6' } }), env);
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-6/14');
    expect(response.headers.get('content-length')).toBe('7');
    expect(await response.text()).toBe('console');
    expect(response.headers.get('content-security-policy')).toBeTruthy();
    expect(originCalls()).toBe(baseline);
  });

  it('serves a suffix range from the cache with the correct window', async () => {
    const { router, env, baseline, originCalls } = await warmed();
    const response = await router.fetch(new Request(JS, { headers: { Range: 'bytes=-3' } }), env);
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 11-13/14');
    expect(await response.text()).toBe('(1)');
    expect(originCalls()).toBe(baseline);
  });

  it('returns 416 from the cache for an unsatisfiable range without origin', async () => {
    const { router, env, baseline, originCalls } = await warmed();
    const response = await router.fetch(new Request(JS, { headers: { Range: 'bytes=100-' } }), env);
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */14');
    expect(originCalls()).toBe(baseline);
  });

  it('answers a matching If-None-Match with 304 and the ETag from the cache, without origin', async () => {
    const { router, env, etag, baseline, originCalls } = await warmed();
    const response = await router.fetch(new Request(JS, { headers: { 'If-None-Match': etag! } }), env);
    expect(response.status).toBe(304);
    expect(response.headers.get('etag')).toBe(etag);
    expect(await response.text()).toBe('');
    expect(response.headers.get('content-security-policy')).toBeTruthy();
    expect(originCalls()).toBe(baseline);
  });

  it('ignores the cached Range when If-Range names a different validator, returning the full cached body', async () => {
    const { router, env, baseline, originCalls } = await warmed();
    const response = await router.fetch(new Request(JS, { headers: { Range: 'bytes=0-6', 'If-Range': '"stale"' } }), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('console.log(1)');
    expect(originCalls()).toBe(baseline);
  });

  it('answers HEAD with a cached 206 window and no body, without origin', async () => {
    const { router, env, baseline, originCalls } = await warmed();
    const response = await router.fetch(new Request(JS, { method: 'HEAD', headers: { Range: 'bytes=0-6' } }), env);
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-6/14');
    expect(await response.text()).toBe('');
    expect(originCalls()).toBe(baseline);
  });
});

describe('HTML entry: conditional GET with the cache wired', () => {
  // HTML is stored in the Cache API for 10 s (kind 'html'), with a client-facing no-cache policy. A matching validator is
  // answered from that entry: 304, the ETag, and no origin call.
  it('answers a matching If-None-Match on the HTML entry with 304 and the ETag from the cache, without origin, and sends no-cache', async () => {
    const origin = new MemoryAssetStore(); await seed(origin);
    const router = createTenantRouter({ store: new CachedAssetStore(origin, { cache: new MemoryAssetCache(), egress: NOOP_ASSET_EGRESS }), cache: new MemoryAssetCache() });
    const env = { DB: fakeDb(LIVE).db };
    const first = await router.fetch(new Request('https://alice.catalystlab.tech/'), env);
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(await first.text()).toContain('shell');
    const getSpy = vi.spyOn(origin, 'get');
    const second = await router.fetch(new Request('https://alice.catalystlab.tech/', { headers: { 'If-None-Match': etag! } }), env);
    expect(second.status).toBe(304);
    expect(second.headers.get('etag')).toBe(etag);
    expect(await second.text()).toBe('');
    expect(second.headers.get('cache-control')).toBe('no-cache');
    expect(getSpy).not.toHaveBeenCalled();
  });
});

describe('configuration faults are 503, never 404', () => {
  it('names a missing DB binding and does not look like an absent tenant', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://alice.catalystlab.tech/'), {});
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toContain('DB');
  });

  it('names a missing Supabase URL when the store is not injected', async () => {
    const { db } = fakeDb();
    const response = await createTenantRouter({ cache: null }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: db, ASSET_STORE: 'supabase' });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('SUPABASE_URL');
  });

  it('names an asset store that cannot be constructed from its configuration', async () => {
    const { db } = fakeDb();
    const response = await createTenantRouter({ cache: null }).fetch(new Request('https://alice.catalystlab.tech/'), { DB: db, ASSET_STORE: 'supabase', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ASSET_BUCKET: 'bad bucket!' });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('ASSET_STORE');
  });

  it('still answers 404 for an absent tenant once the configuration is complete', async () => {
    const store = new MemoryAssetStore(); await seed(store);
    const { db } = fakeDb(null as never);
    const response = await createTenantRouter({ store, cache: null }).fetch(new Request('https://ghost.catalystlab.tech/'), { DB: db });
    expect(response.status).toBe(404);
  });

  it('does not check configuration for reserved or unparseable hosts', async () => {
    const response = await createTenantRouter({ cache: null }).fetch(new Request('https://api.catalystlab.tech/'), {});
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
