// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AssetEgressCapError, AssetRangeNotSatisfiable, CachedAssetStore, HTML_CACHE_CONTROL, IMMUTABLE_CACHE_CONTROL, assetHeaders, assetKey, assetResponse, cacheKey, createAssetStore } from '../../storage';
import { MemoryAssetCache, MemoryAssetEgress, MemoryAssetStore, NOOP_ASSET_EGRESS } from '../../storage/memory';
import type { AssetGetResult } from '../../storage/types';

const key = assetKey('a', 'v1', 'main.abcdef12.js');
const other = assetKey('a', 'v1', 'other.12345678.css');
const html = assetKey('a', 'v1', 'index.html');
const opts = { contentType: 'application/javascript', cacheControl: 'wrong' };
const bytes = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer;
const text = async (value: AssetGetResult | null) => value?.body ? new Response(value.body).text() : null;

function setup(caps?: { maxOriginMisses?: number; maxEgressBytes?: number }) {
  const inner = new MemoryAssetStore(); const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress(caps);
  return { inner, cache, egress, store: new CachedAssetStore(inner, { cache, egress }) };
}

describe('Phase 3 structural cache and egress', () => {
  it('looks up the cache before origin, returns repeat hits without egress, and shares GET metadata with HEAD', async () => {
    const { inner, cache, egress, store } = setup();
    await inner.put(key, bytes('abcdef'), opts);
    const match = vi.spyOn(cache, 'match'); const get = vi.spyOn(inner, 'get'); const head = vi.spyOn(inner, 'head'); const begin = vi.spyOn(egress, 'begin');
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(await store.head(key)).toMatchObject({ size: 6, etag: expect.any(String), cacheControl: IMMUTABLE_CACHE_CONTROL });
    expect(match.mock.calls).toEqual([[cacheKey(key)], [cacheKey(key)], [cacheKey(key)]]);
    expect(match.mock.invocationCallOrder[0]).toBeLessThan(get.mock.invocationCallOrder[0]);
    expect(match.mock.invocationCallOrder[0]).toBeLessThan(begin.mock.invocationCallOrder[0]);
    expect(get).toHaveBeenCalledOnce(); expect(head).not.toHaveBeenCalled(); expect(begin).toHaveBeenCalledOnce();
    expect(egress.snapshot('a')).toEqual({ originMisses: 1, egressBytes: 6, htmlOriginMisses: 0, htmlEgressBytes: 0 });
  });

  it('caches HEAD metadata without poisoning a later GET and counts HEAD misses with zero bytes', async () => {
    const { inner, cache, egress, store } = setup(); await inner.put(key, bytes('abcdef'), opts);
    const head = vi.spyOn(inner, 'head'); const get = vi.spyOn(inner, 'get'); const match = vi.spyOn(cache, 'match');
    expect(await store.head(key)).toMatchObject({ size: 6 });
    expect(await store.head(key)).toMatchObject({ size: 6 });
    expect(head).toHaveBeenCalledOnce(); expect(get).not.toHaveBeenCalled();
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(get).toHaveBeenCalledOnce(); expect(match.mock.invocationCallOrder[0]).toBeLessThan(head.mock.invocationCallOrder[0]);
    expect(egress.snapshot('a')).toEqual({ originMisses: 2, egressBytes: 6, htmlOriginMisses: 0, htmlEgressBytes: 0 });
  });

  it('isolates range entries, serves a range from a full hit, and never poisons a full key', async () => {
    const { inner, cache, egress, store } = setup(); await inner.put(key, bytes('abcdef'), opts);
    const get = vi.spyOn(inner, 'get'); const match = vi.spyOn(cache, 'match');
    expect(await text(await store.get(key, { offset: 1, length: 2 }))).toBe('bc');
    expect(await text(await store.get(key, { offset: 1, length: 2 }))).toBe('bc');
    expect(get).toHaveBeenCalledOnce(); expect(egress.snapshot('a').egressBytes).toBe(2);
    expect(match.mock.calls[0]).toEqual([cacheKey(key, { offset: 1, length: 2 })]);
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(get).toHaveBeenCalledTimes(2);
    expect(await text(await store.get(key, { offset: 3, length: 2 }))).toBe('de');
    expect(get).toHaveBeenCalledTimes(2); expect(egress.snapshot('a').egressBytes).toBe(8);
    await expect(store.get(key, { offset: 99 })).rejects.toBeInstanceOf(AssetRangeNotSatisfiable);
  });

  it('evaluates conditional reads on hits and safely caches metadata from a 304 origin', async () => {
    const { inner, egress, store } = setup(); await inner.put(key, bytes('abcdef'), opts);
    const metadata = await inner.head(key); if (!metadata) throw new Error('missing fixture');
    const get = vi.spyOn(inner, 'get'); const head = vi.spyOn(inner, 'head');
    expect(await store.get(key, undefined, { ifNoneMatch: metadata.etag })).toMatchObject({ status: 304, body: null });
    expect(await store.get(key, undefined, { ifNoneMatch: metadata.etag })).toMatchObject({ status: 304, body: null });
    expect(get).toHaveBeenCalledOnce(); expect(head).not.toHaveBeenCalled(); expect(egress.snapshot('a').egressBytes).toBe(0);
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(await store.head(key, { ifNoneMatch: metadata.etag })).toMatchObject({ status: 304 });
    expect(get).toHaveBeenCalledTimes(2); expect(egress.snapshot('a').originMisses).toBe(2);
  });

  it('honors If-Range by returning a full cached object when the validator no longer matches', async () => {
    const { inner, store } = setup(); await inner.put(key, bytes('abcdef'), opts);
    expect(await text(await store.get(key))).toBe('abcdef');
    const result = await store.get(key, { offset: 1, length: 2, ifRange: '"old"' });
    expect(result?.status).toBe(200); expect(await text(result)).toBe('abcdef');
  });

  it('does not cache HTML, tracks its bytes separately, and applies exact response headers', async () => {
    const { inner, cache, egress, store } = setup();
    await inner.put(html, bytes('<!doctype html><title>ok</title>'), { contentType: 'text/html', cacheControl: IMMUTABLE_CACHE_CONTROL });
    const put = vi.spyOn(cache, 'put'); const get = vi.spyOn(inner, 'get');
    const first = await store.get(html); const second = await store.get(html);
    expect(await text(first)).toContain('ok'); expect(await text(second)).toContain('ok');
    expect(get).toHaveBeenCalledTimes(2); expect(put).not.toHaveBeenCalled();
    expect(egress.snapshot('a')).toEqual({ originMisses: 0, egressBytes: 0, htmlOriginMisses: 2, htmlEgressBytes: new TextEncoder().encode('<!doctype html><title>ok</title>').byteLength * 2 });
    expect(assetHeaders(html, first!).get('cache-control')).toBe(HTML_CACHE_CONTROL);
    await inner.put(key, bytes('abcdef'), opts);
    const asset = await store.get(key);
    expect(assetHeaders(key, asset!).get('cache-control')).toBe(IMMUTABLE_CACHE_CONTROL);
    expect(assetResponse(key, asset!, 'HEAD').status).toBe(200);
  });

  it('enforces caps before origin, preserves cached tenant A, and leaves tenant B usable', async () => {
    const { inner, egress, store } = setup({ maxOriginMisses: 1 });
    const b = assetKey('b', 'v1', 'main.abcdef12.js');
    await inner.put(key, bytes('abcdef'), opts); await inner.put(other, bytes('other'), opts); await inner.put(b, bytes('b'), opts);
    const get = vi.spyOn(inner, 'get');
    expect(await text(await store.get(key))).toBe('abcdef');
    await expect(store.get(other)).rejects.toBeInstanceOf(AssetEgressCapError);
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(await text(await store.get(b))).toBe('b');
    expect(get).toHaveBeenCalledTimes(2); expect(egress.snapshot('a').originMisses).toBe(1); expect(egress.snapshot('b').originMisses).toBe(1);
  });

  it('blocks a known oversized range before origin without charging a miss', async () => {
    const { inner, egress, store } = setup({ maxEgressBytes: 5 }); await inner.put(key, bytes('abcdef'), opts);
    const get = vi.spyOn(inner, 'get');
    await expect(store.get(key, { offset: 0, length: 6 })).rejects.toBeInstanceOf(AssetEgressCapError);
    expect(get).not.toHaveBeenCalled(); expect(egress.snapshot('a').originMisses).toBe(0);
  });

  it('emits hit/miss events for Phase 19 without writing counters on hits', async () => {
    const inner = new MemoryAssetStore(); const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress(); const record = vi.fn();
    const store = new CachedAssetStore(inner, { cache, egress, telemetry: { record } });
    await inner.put(key, bytes('abcdef'), opts);
    await text(await store.get(key)); await text(await store.get(key)); await store.head(key);
    expect(record.mock.calls.map(([event]) => [event.kind, event.method, event.outcome])).toEqual([['asset', 'get', 'miss'], ['asset', 'get', 'hit'], ['asset', 'head', 'hit']]);
    expect(egress.snapshot('a').originMisses).toBe(1);
  });

  it('does not select an uncached backend and explicitly no-ops R2 egress', async () => {
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const memory = createAssetStore({ ASSET_STORE: 'memory' }, { cache, egress });
    expect(memory).toBeInstanceOf(CachedAssetStore); expect(memory.inner).toBeInstanceOf(MemoryAssetStore);
    expect(() => createAssetStore({ ASSET_STORE: 'unknown' }, { cache })).toThrow(/Unsupported/);
    expect(() => createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_KEY: 'test' }, { cache })).toThrow(/D1 egress/);
    const r2 = { put: vi.fn(), get: vi.fn(), head: vi.fn(), list: vi.fn(), delete: vi.fn() };
    const selected = createAssetStore({ ASSET_STORE: 'r2', R2_ASSETS: r2 }, { cache, egress });
    expect(selected).toBeInstanceOf(CachedAssetStore); expect(selected.inner).not.toBe(r2);
    const spy = vi.spyOn(egress, 'begin');
    r2.get.mockResolvedValue(null);
    expect(await selected.get(key)).toBeNull(); expect(spy).not.toHaveBeenCalled();
    expect(await NOOP_ASSET_EGRESS.begin('a', 'asset')).toMatchObject({ remainingBytes: Infinity });
  });
});
