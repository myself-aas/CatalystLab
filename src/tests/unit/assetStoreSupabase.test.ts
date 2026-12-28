// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AssetEgressCapError, AssetRangeNotSatisfiable, AssetSubrequestLimitError, DRAIN_CACHE_MAX, IMMUTABLE_CACHE_CONTROL, cacheKey, createAssetStore } from '../../storage';
import { MemoryAssetCache, MemoryAssetEgress } from '../../storage/memory';
import { ExternalFetchBudget, SupabaseAssetStore } from '../../storage/supabase';
import type { AssetGetResult } from '../../storage/types';

const key = 'apps/a/v1/main.abcdef12.js';
const body = (value: AssetGetResult | null) => value?.body ? new Response(value.body).text() : Promise.resolve(null);
const headers = { 'Content-Type': 'application/javascript', 'Content-Length': '6', ETag: '"etag"', 'Cache-Control': IMMUTABLE_CACHE_CONTROL };

function setup(fetcher = vi.fn()) { return { fetcher, store: new SupabaseAssetStore({ url: 'https://project.supabase.co/', key: 'test-key', bucket: 'tenant-assets', fetch: fetcher }) }; }

describe('Phase 3 Supabase fetch backend', () => {
  it('uses encoded Storage URLs and auth headers, preserves ranges, and handles HEAD without GET', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      if (init.method === 'HEAD') return new Response(null, { headers });
      if (new Headers(init.headers).has('Range')) return new Response('bc', { status: 206, headers: { ...headers, 'Content-Length': '2', 'Content-Range': 'bytes 1-2/6' } });
      return new Response('abcdef', { headers });
    });
    const { store } = setup(fetcher);
    const special = 'apps/a/v1/dir/a b#?.abcdef12.js';
    expect(await body(await store.get(special))).toBe('abcdef');
    expect(fetcher.mock.calls[0][0]).toBe('https://project.supabase.co/storage/v1/object/tenant-assets/apps/a/v1/dir/a%20b%23%3F.abcdef12.js');
    const requestHeaders = new Headers(fetcher.mock.calls[0][1].headers);
    expect(requestHeaders.get('apikey')).toBe('test-key'); expect(requestHeaders.get('authorization')).toBe('Bearer test-key');
    const range = await store.get(key, { offset: 1, length: 2 });
    expect(await body(range)).toBe('bc'); expect(range).toMatchObject({ status: 206, size: 6, range: { offset: 1, length: 2 } });
    expect(new Headers(fetcher.mock.calls[1][1].headers).get('range')).toBe('bytes=1-2');
    expect(await store.head(key)).toMatchObject({ etag: '"etag"', size: 6, contentType: 'application/javascript' });
    expect(fetcher.mock.calls[2][1].method).toBe('HEAD');
  });

  it('forwards conditionals, handles 304/404/416, and never makes a second origin call', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 304, headers: { ETag: '"etag"' } })).mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */6' } }));
    const { store } = setup(fetcher);
    expect(await store.get(key, undefined, { ifNoneMatch: '"etag"' })).toMatchObject({ status: 304, body: null });
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('if-none-match')).toBe('"etag"');
    expect(await store.get(key)).toBeNull();
    await expect(store.get(key, { offset: 99 })).rejects.toBeInstanceOf(AssetRangeNotSatisfiable);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('uploads with exact shared headers and deletes only a folder prefix recursively', async () => {
    const fetcher = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method === 'POST' && url.includes('/object/list/')) {
        const payload = JSON.parse(String(init.body));
        if (payload.offset > 0) return new Response('[]');
        if (payload.prefix === 'apps/a/v1') return new Response(JSON.stringify([{ name: 'nested', id: null }, { name: 'main.abcdef12.js', id: 'file' }]));
        return new Response(JSON.stringify([{ name: 'other.12345678.css', id: 'file2' }]));
      }
      return new Response('{}', { status: 200 });
    });
    const { store } = setup(fetcher);
    await store.put(key, new TextEncoder().encode('abcdef').buffer as ArrayBuffer, { contentType: 'application/javascript', cacheControl: 'wrong' });
    expect(fetcher.mock.calls[0][0]).toBe(`https://project.supabase.co/storage/v1/object/tenant-assets/${key}`);
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('cache-control')).toBe(IMMUTABLE_CACHE_CONTROL);
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('x-upsert')).toBe('true');
    await store.deletePrefix('apps/a/v1/');
    const deletions = fetcher.mock.calls.filter((call) => call[1].method === 'DELETE');
    expect(deletions.map(([url]) => url)).toEqual([
      'https://project.supabase.co/storage/v1/object/tenant-assets/apps/a/v1/main.abcdef12.js',
      'https://project.supabase.co/storage/v1/object/tenant-assets/apps/a/v1/nested/other.12345678.css',
    ]);
    expect(deletions.every(([, init]) => init.body === undefined)).toBe(true);
  });

  it('counts nested origin objects for activation without counting folders or sibling prefixes', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const payload = JSON.parse(String(init.body)) as { prefix: string; offset: number; limit: number };
      if (payload.prefix === 'apps/a/v1') return new Response(JSON.stringify(payload.offset ? [] : [{ name: 'index.html', id: 'entry' }, { name: 'assets', id: null }]));
      if (payload.prefix === 'apps/a/v1/assets') return new Response(JSON.stringify(payload.offset ? [] : [{ name: 'main.abcdef12.js', id: 'asset' }]));
      return new Response('[]');
    });
    const { store } = setup(fetcher);
    expect(await store.countObjects('apps/a/v1/', ['index.html', 'assets/main.abcdef12.js'])).toBe(2);
    expect(fetcher.mock.calls.every(([, init]) => new Headers(init.headers).get('authorization') === 'Bearer test-key')).toBe(true);
    expect(fetcher.mock.calls.every(([, init]) => JSON.parse(String(init.body)).limit === 1000)).toBe(true);
    await expect(store.countObjects('apps/a/v1/', ['index.html', 'assets/missing.abcdef12.js'])).rejects.toThrow('Stored objects do not match');
    expect(await store.countObjects('apps/a/v10/')).toBe(0);
  });

  it('fails closed when a publish prefix cannot be fully enumerated', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 }));
    const { store } = setup(fetcher);
    await expect(store.countObjects('apps/a/v1/', ['index.html'])).rejects.toThrow('Supabase asset listing failed (503)');
    const limited = new SupabaseAssetStore({ url: 'https://project.supabase.co/', key: 'test-key', budget: new ExternalFetchBudget(10, 10), fetch: fetcher });
    await expect(limited.countObjects('apps/a/v1/', ['index.html'])).rejects.toBeInstanceOf(AssetSubrequestLimitError);
  });

  it('uses public object URLs and sends no Supabase credentials from the router factory', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('abcdef', { headers }));
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const store = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_KEY: 'ignored-service-role' }, { cache, egress, fetch: fetcher });
    expect(await body(await store.get(key))).toBe('abcdef');
    expect(fetcher.mock.calls[0][0]).toBe(`https://project.supabase.co/storage/v1/object/public/assets/${key}`);
    const requestHeaders = new Headers(fetcher.mock.calls[0][1].headers);
    expect(requestHeaders.has('apikey')).toBe(false); expect(requestHeaders.has('authorization')).toBe(false);
    await expect(store.put(key, new ArrayBuffer(0), { contentType: 'application/javascript' })).rejects.toThrow(/explicit storage-scoped write key/);
  });

  it('rejects service-role keys for reads and writes but accepts an explicitly scoped write key', async () => {
    const token = `header.${btoa(JSON.stringify({ role: 'service_role' }))}.signature`;
    expect(() => new SupabaseAssetStore({ url: 'https://project.supabase.co', publicRead: false, readKey: token })).toThrow(/service-role/);
    expect(() => new SupabaseAssetStore({ url: 'https://project.supabase.co', writeKey: token })).toThrow(/service-role/);
    const writer = vi.fn().mockResolvedValue(new Response('{}')); const scoped = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_ASSET_WRITE_KEY: 'scoped-write' }, { cache: new MemoryAssetCache(), egress: new MemoryAssetEgress(), fetch: writer });
    await scoped.put(key, new TextEncoder().encode('abcdef').buffer as ArrayBuffer, { contentType: 'application/javascript' });
    expect(new Headers(writer.mock.calls[0][1].headers).get('authorization')).toBe('Bearer scoped-write');
    const fetcher = vi.fn().mockResolvedValue(new Response('abcdef', { headers }));
    const store = new SupabaseAssetStore({ url: 'https://project.supabase.co', publicRead: false, readKey: 'scoped-read', fetch: fetcher });
    await store.get(key);
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('authorization')).toBe('Bearer scoped-read');
  });

  it('recognizes Supabase 400 object-not-found responses without hiding unrelated 400s', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }), { status: 400 })).mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: '400', error: 'invalid', message: 'Invalid key' }), { status: 400 }));
    const { store } = setup(fetcher);
    expect(await store.get(key)).toBeNull();
    await expect(store.get(key)).rejects.toThrow(/Supabase asset read failed \(400\)/);
  });

  it('slices a full response when Supabase ignores Range and reports full origin bytes', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('abcdef', { headers }));
    const { store } = setup(fetcher);
    const range = await store.get(key, { offset: 1, length: 2 });
    expect(range).toMatchObject({ status: 206, size: 6, transferredBytes: 6, range: { offset: 1, length: 2 } });
    expect(await body(range)).toBe('bc');
  });

  it('cancels an ignored large Range response after the selected bytes instead of draining it', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('ab')); }, cancel });
    const fetcher = vi.fn().mockResolvedValue(new Response(stream, { headers: { ...headers, 'Content-Length': String(DRAIN_CACHE_MAX + 1) } }));
    const { store } = setup(fetcher);
    const range = await store.get(key, { offset: 0, length: 2 });
    expect(range).toMatchObject({ status: 206, size: DRAIN_CACHE_MAX + 1, range: { offset: 0, length: 2 } });
    expect(await body(range)).toBe('ab'); expect(cancel).toHaveBeenCalledOnce();
  });

  it('falls back to GET for unsupported HEAD and reports discarded bytes to egress', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => init.method === 'HEAD' ? new Response(null, { status: 405 }) : new Response('abcdef', { headers }));
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const store = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache, egress, fetch: fetcher });
    expect(await store.head(key)).toMatchObject({ size: 6, transferredBytes: 6 });
    expect(fetcher.mock.calls.map(([, init]) => init.method)).toEqual(['HEAD', 'GET']);
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 6 });
  });

  it('uses a one-byte ranged GET when HEAD omits size and reports only that egress', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => init.method === 'HEAD' ? new Response(null, { headers: { 'Content-Type': 'application/javascript' } }) : new Response('a', { status: 206, headers: { 'Content-Type': 'application/javascript', 'Content-Length': '1', 'Content-Range': 'bytes 0-0/6' } }));
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const store = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache, egress, fetch: fetcher });
    expect(await store.head(key)).toMatchObject({ size: 6, transferredBytes: 1 });
    expect(new Headers(fetcher.mock.calls[1][1].headers).get('range')).toBe('bytes=0-0');
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 1 });
  });

  it('corrects a generic octet-stream response for known published extensions', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('abcdef', { headers: { ...headers, 'Content-Type': 'application/octet-stream' } }));
    const { store } = setup(fetcher);
    expect(await store.head(key)).toMatchObject({ contentType: 'application/javascript' });
  });

  it('maps URL keys to hostname-isolated Supabase object paths', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const { store } = setup(fetcher);
    const alice = 'https://alice.catalystlab.tech/main.a3f9c2.js'; const bob = 'https://bob.catalystlab.tech/main.a3f9c2.js';
    await store.put(alice, new ArrayBuffer(0), { contentType: 'application/javascript', cacheControl: IMMUTABLE_CACHE_CONTROL });
    await store.put(bob, new ArrayBuffer(0), { contentType: 'application/javascript', cacheControl: IMMUTABLE_CACHE_CONTROL });
    expect(fetcher.mock.calls[0][0]).toContain('/__urls/https/alice.catalystlab.tech/main.a3f9c2.js');
    expect(fetcher.mock.calls[1][0]).toContain('/__urls/https/bob.catalystlab.tech/main.a3f9c2.js');
    expect(fetcher.mock.calls[0][0]).not.toBe(fetcher.mock.calls[1][0]);
  });

  it('factory wrapping prevents direct fetch on a hit and counts a miss once', async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response('abcdef', { headers }));
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const store = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache, egress, fetch: fetcher });
    const match = vi.spyOn(cache, 'match');
    expect(await body(await store.get(key))).toBe('abcdef'); expect(await body(await store.get(key))).toBe('abcdef');
    expect(fetcher).toHaveBeenCalledOnce(); expect(match.mock.calls).toEqual([[cacheKey(key)], [cacheKey(key)]]);
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 6 });
  });

  it('caches a 304 validator without pretending it contains a body or HEAD size', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 304, headers: { ETag: '"etag"' } })).mockResolvedValueOnce(new Response('abcdef', { headers }));
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const store = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache, egress, fetch: fetcher });
    expect(await store.get(key, undefined, { ifNoneMatch: '"etag"' })).toMatchObject({ status: 304, body: null });
    expect(await store.get(key, undefined, { ifNoneMatch: '"etag"' })).toMatchObject({ status: 304, body: null });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(await body(await store.get(key))).toBe('abcdef'); expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('counts each Supabase HEAD origin call against the same tenant allowance', async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response(null, { headers }));
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress({ maxOriginMisses: 1 });
    const store = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache, egress, fetch: fetcher });
    expect(await store.head(key)).toMatchObject({ size: 6 }); expect(await store.head(key)).toMatchObject({ size: 6 });
    await expect(store.head('apps/a/v1/other.abcdef12.js')).rejects.toBeInstanceOf(AssetEgressCapError);
    await expect(store.get('apps/a/v1/other.abcdef12.js')).rejects.toBeInstanceOf(AssetEgressCapError);
    expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0][1].method).toBe('HEAD');
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 0 });
  });

  it('reserves 10 of 50 external calls and allows HTML/control calls in that headroom', async () => {
    const budget = new ExternalFetchBudget();
    for (let index = 0; index < 40; index++) budget.take('asset');
    expect(() => budget.take('asset')).toThrow(AssetSubrequestLimitError);
    for (let index = 0; index < 10; index++) budget.take(index % 2 ? 'html' : 'other');
    expect(() => budget.take('html')).toThrow(AssetSubrequestLimitError);
    expect(budget.snapshot()).toEqual({ asset: 40, other: 10, total: 50 });
  });
});
