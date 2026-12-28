// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AssetEgressCapError, AssetRangeNotSatisfiable, CachedAssetStore, DRAIN_CACHE_MAX, HTML_CACHE_CONTROL, HTML_STORE_CONTROL, IMMUTABLE_CACHE_CONTROL, assetHeaders, assetKey, assetResponse, cacheKey, createAssetStore } from '../../storage';
import { MemoryAssetCache, MemoryAssetEgress, MemoryAssetStore, NOOP_ASSET_EGRESS } from '../../storage/memory';
import type { AssetGetResult } from '../../storage/types';
import { sliceBody } from '../../storage/utils';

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
  it('does not share cache entries across hostnames for identical hashed filenames', async () => {
    const { inner, cache, egress, store } = setup();
    const alice = 'https://alice.catalystlab.tech/main.a3f9c2.js';
    const bob = 'https://bob.catalystlab.tech/main.a3f9c2.js';
    await store.put(alice, bytes('alice'), opts);
    await store.put(bob, bytes('bob'), opts);
    const get = vi.spyOn(inner, 'get');
    expect(cacheKey(alice)).not.toBe(cacheKey(bob));
    expect(cacheKey(key)).not.toBe(cacheKey('https://assets.catalystlab.tech/__asset-store/apps/a/v1/main.abcdef12.js'));
    expect(await text(await store.get(alice))).toBe('alice');
    expect(await text(await store.get(bob))).toBe('bob');
    expect(await text(await store.get(alice))).toBe('alice');
    expect(await text(await store.get(bob))).toBe('bob');
    expect(get).toHaveBeenCalledTimes(2);
    expect(egress.snapshot('alice.catalystlab.tech').originMisses).toBe(1);
    expect(egress.snapshot('bob.catalystlab.tech').originMisses).toBe(1);
    expect(await cache.match(cacheKey(alice))).toBeDefined();
    expect(await cache.match(cacheKey(bob))).toBeDefined();
  });

  it('supports the egress-only constructor in local Node tests', async () => {
    const store = new CachedAssetStore(new MemoryAssetStore(), new MemoryAssetEgress());
    const url = 'https://alice.catalystlab.tech/main.a3f9c2.js';
    await store.put(url, bytes('alice'), { contentType: 'application/javascript' });
    expect(await text(await store.get(url))).toBe('alice'); expect(await text(await store.get(url))).toBe('alice');
  });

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

  it('fetches a full object on a cold range and never fragments the cache', async () => {
    const { inner, cache, egress, store } = setup(); await inner.put(key, bytes('abcdef'), opts);
    const get = vi.spyOn(inner, 'get'); const match = vi.spyOn(cache, 'match'); const put = vi.spyOn(cache, 'put');
    const range = await store.get(key, { offset: 1, length: 2 });
    expect(range).toMatchObject({ status: 206, size: 6, range: { offset: 1, length: 2 } }); expect(await text(range)).toBe('bc');
    expect(await text(await store.get(key))).toBe('abcdef');
    expect(await text(await store.get(key, { offset: 3, length: 2 }))).toBe('de');
    expect(await text(await store.get(key, { offset: 1, length: 2 }))).toBe('bc');
    expect(get).toHaveBeenCalledOnce(); expect(get.mock.calls[0]).toEqual([key, undefined, {}]);
    expect(match.mock.calls).toEqual([[cacheKey(key)], [cacheKey(key)], [cacheKey(key)], [cacheKey(key)]]);
    expect(put).toHaveBeenCalledOnce(); expect(put.mock.calls[0][0]).toBe(cacheKey(key));
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 6 });
    await expect(store.get(key, { offset: 99 })).rejects.toBeInstanceOf(AssetRangeNotSatisfiable);
    expect(get).toHaveBeenCalledOnce();
  });

  it('serves a range from a fully cached object without a second backend call', async () => {
    const { inner, cache, egress, store } = setup(); await inner.put(key, bytes('abcdefghijklmnopqrstuvwxyz'), opts);
    const get = vi.spyOn(inner, 'get'); const match = vi.spyOn(cache, 'match');
    expect(await text(await store.get(key))).toBe('abcdefghijklmnopqrstuvwxyz');
    const range = await store.get(key, { offset: 0, length: 10 });
    expect(range).toMatchObject({ status: 206, size: 26, range: { offset: 0, length: 10 } });
    expect(await text(range)).toBe('abcdefghij');
    expect(get).toHaveBeenCalledOnce(); expect(match.mock.calls).toEqual([[cacheKey(key)], [cacheKey(key)]]);
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 26 });
  });

  it('drains a sliced stream instead of canceling a cache proxy writer', async () => {
    const cancel = vi.fn(); let pulls = 0;
    const source = new ReadableStream<Uint8Array>({ pull(controller) { if (pulls++ === 0) controller.enqueue(new TextEncoder().encode('abcdef')); else controller.close(); }, cancel });
    expect(await new Response(sliceBody(source, { offset: 1, length: 2 })).text()).toBe('bc');
    expect(cancel).not.toHaveBeenCalled(); expect(pulls).toBeGreaterThan(1);
  });

  it('cancels an uncached large fallback instead of draining its remaining body', async () => {
    const cancel = vi.fn();
    const source = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('abcdef')); }, cancel });
    expect(await new Response(sliceBody(source, { offset: 1, length: 2 }, false)).text()).toBe('bc');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('drains and caches a cold range at exactly 2 MiB, then serves repeat ranges without origin', async () => {
    const { inner, cache, egress, store } = setup();
    const data = new Uint8Array(DRAIN_CACHE_MAX); data.fill(65); await inner.put(key, data.buffer, opts);
    const head = vi.spyOn(inner, 'head'); const get = vi.spyOn(inner, 'get'); const put = vi.spyOn(cache, 'put'); const begin = vi.spyOn(egress, 'begin');
    expect(await text(await store.get(key, { offset: 0, length: 1024 }))).toBe('A'.repeat(1024));
    expect(await text(await store.get(key, { offset: 1, length: 2 }))).toBe('AA');
    expect(head).toHaveBeenCalledOnce(); expect(get.mock.calls).toEqual([[key, undefined, {}]]); expect(put).toHaveBeenCalledOnce(); expect(begin).toHaveBeenCalledOnce();
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: DRAIN_CACHE_MAX });
  });

  it('streams cold ranges above 2 MiB directly, without caching bodies or charging a second miss for HEAD', async () => {
    const { inner, cache, egress, store } = setup();
    const data = new Uint8Array(DRAIN_CACHE_MAX + 1); data.fill(65); await inner.put(key, data.buffer, opts);
    const match = vi.spyOn(cache, 'match'); const head = vi.spyOn(inner, 'head'); const get = vi.spyOn(inner, 'get'); const put = vi.spyOn(cache, 'put'); const begin = vi.spyOn(egress, 'begin');
    expect(await text(await store.get(key, { offset: 0, length: 1024 }))).toBe('A'.repeat(1024));
    expect(await text(await store.get(key, { offset: 1, length: 2 }))).toBe('AA');
    expect(match.mock.invocationCallOrder[0]).toBeLessThan(head.mock.invocationCallOrder[0]);
    expect(head).toHaveBeenCalledTimes(2); expect(get.mock.calls).toEqual([[key, { offset: 0, length: 1024 }, {}], [key, { offset: 1, length: 2 }, {}]]);
    expect(put).not.toHaveBeenCalled(); expect(await cache.match(cacheKey(key))).toBeUndefined(); expect(begin).toHaveBeenCalledTimes(2);
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 2, egressBytes: 1026 });
  });

  it('reuses explicit HEAD metadata for a large range and counts a HEAD fallback byte in the same lease', async () => {
    const { inner, cache, egress, store } = setup();
    const metadata = { etag: '"large"', size: 10 * 1024 * 1024, contentType: 'application/javascript' };
    const head = vi.spyOn(inner, 'head').mockResolvedValue({ ...metadata, transferredBytes: 1 });
    const get = vi.spyOn(inner, 'get').mockImplementation(async (_key, range) => ({ ...metadata, status: 206, range: { offset: range?.offset ?? 0, length: range?.length ?? 0 }, body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(range?.length ?? 0)); controller.close(); } }) }));
    const put = vi.spyOn(cache, 'put'); const begin = vi.spyOn(egress, 'begin');
    const first = await store.get(key, { offset: 0, length: 1024 }); expect(first).toMatchObject({ status: 206, size: metadata.size }); expect((await text(first))?.length).toBe(1024);
    expect(head).toHaveBeenCalledOnce(); expect(get).toHaveBeenCalledWith(key, { offset: 0, length: 1024 }, {}); expect(put).not.toHaveBeenCalled(); expect(begin).toHaveBeenCalledOnce();
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 1025 });
    await store.head(key); expect(head).toHaveBeenCalledTimes(2); expect(put).toHaveBeenCalledOnce();
    expect((await text(await store.get(key, { offset: 1, length: 2 })))?.length).toBe(2); expect(head).toHaveBeenCalledTimes(2);
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 3, egressBytes: 1028 });
  });

  it('does not start a full GET when a cold range probe reveals it would exceed remaining egress', async () => {
    const { inner, egress, store } = setup({ maxEgressBytes: 5 }); await inner.put(key, bytes('abcdef'), opts);
    const head = vi.spyOn(inner, 'head'); const get = vi.spyOn(inner, 'get');
    await expect(store.get(key, { offset: 0, length: 1 })).rejects.toBeInstanceOf(AssetEgressCapError);
    expect(head).toHaveBeenCalledOnce(); expect(get).not.toHaveBeenCalled();
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 1, egressBytes: 0 });
  });

  it('does not cache or drain a large origin that ignores Range', async () => {
    const { inner, cache, egress, store } = setup(); const cancel = vi.fn(); const size = DRAIN_CACHE_MAX + 1;
    const metadata = { etag: '"large"', size, contentType: 'application/javascript' };
    vi.spyOn(inner, 'head').mockResolvedValue(metadata);
    vi.spyOn(inner, 'get').mockResolvedValue({ ...metadata, status: 200, transferredBytes: 2, body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('ab')); }, cancel }) });
    const put = vi.spyOn(cache, 'put');
    expect(await text(await store.get(key, { offset: 0, length: 2 }))).toBe('ab');
    expect(cancel).toHaveBeenCalledOnce(); expect(put).not.toHaveBeenCalled(); expect(egress.snapshot('a').egressBytes).toBe(2);
  });

  it('bypasses range caching only when the object is known to exceed the cache limit', async () => {
    const inner = new MemoryAssetStore(); const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const store = new CachedAssetStore(inner, { cache, egress, maxCacheBytes: 4 });
    await inner.put(key, bytes('abcdef'), opts);
    const get = vi.spyOn(inner, 'get'); const put = vi.spyOn(cache, 'put');
    expect(await store.head(key)).toMatchObject({ size: 6 });
    expect(await text(await store.get(key, { offset: 1, length: 2 }))).toBe('bc');
    expect(await text(await store.get(key, { offset: 3, length: 2 }))).toBe('de');
    expect(get).toHaveBeenCalledTimes(2); expect(get.mock.calls[0]).toEqual([key, { offset: 1, length: 2 }, {}]);
    expect(put).toHaveBeenCalledOnce(); expect(put.mock.calls[0][0]).toBe(cacheKey(key));
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 3, egressBytes: 4 });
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

  it('caches HTML under the short TTL, drops it on every put, and never applies immutable to text/html', async () => {
    const { cache, store } = setup();
    const url = 'https://alice.catalystlab.tech/index.html';
    await store.put(url, bytes('<!doctype html><title>first</title>'), { contentType: 'text/html' });
    // A put invalidates; it does not write a new HTML entry, so the next GET always reflects origin.
    expect(await cache.match(url)).toBeUndefined();
    expect(await text(await store.get(url))).toContain('first');
    expect((await cache.match(url))?.headers.get('cache-control')).toBe(HTML_STORE_CONTROL);
    await store.put(url, bytes('<!doctype html><title>second</title>'), { contentType: 'text/html', cacheControl: IMMUTABLE_CACHE_CONTROL });
    expect(await cache.match(url)).toBeUndefined();
    expect(await text(await store.get(url))).toContain('second');
    expect((await cache.match(url))?.headers.get('cache-control')).not.toContain('immutable');
    const disguised = 'https://alice.catalystlab.tech/main.abcdef12.js';
    await store.put(disguised, bytes('<html>still html</html>'), { contentType: 'text/html; charset=utf-8', cacheControl: IMMUTABLE_CACHE_CONTROL });
    expect(await text(await store.get(disguised))).toContain('still html');
    expect((await cache.match(disguised))?.headers.get('cache-control')).toBe(HTML_STORE_CONTROL);
  });

  it('stores HTML with the 10 s expiry, but gives clients no-cache on every read, hit or miss', async () => {
    const { inner, cache, store } = setup();
    const document = 'https://alice.catalystlab.tech/index.html';
    await inner.put(document, bytes('<!doctype html><title>ok</title>'), { contentType: 'text/html' });
    const miss = await store.get(document);
    expect(miss?.cacheControl).toBe(HTML_CACHE_CONTROL);
    // The stored entry carries the TTL; the Cache API uses s-maxage for expiry and ignores stale-while-revalidate.
    const stored = await cache.match(document);
    expect(stored?.headers.get('cache-control')).toBe('public, s-maxage=10');
    expect(stored?.headers.get('cache-control')).not.toContain('stale-while-revalidate');
    expect(HTML_CACHE_CONTROL).toBe('no-cache');
    const hit = await store.get(document);
    expect(hit?.cacheControl).toBe(HTML_CACHE_CONTROL);
    expect(assetHeaders(document, hit!).get('cache-control')).toBe('no-cache');
  });

  it('never caches an unhashed non-HTML object, even though HTML is now cacheable', async () => {
    const { inner, cache, store } = setup();
    const unhashed = assetKey('a', 'v1', 'app.js');
    await store.put(unhashed, bytes('console.log(1)'), { contentType: 'application/javascript' });
    const get = vi.spyOn(inner, 'get');
    await store.get(unhashed); await store.get(unhashed);
    expect(get).toHaveBeenCalledTimes(2);
    expect(await cache.match(unhashed)).toBeUndefined();
    expect(assetHeaders(unhashed, (await store.get(unhashed))!).get('cache-control')).toBe('no-cache');
  });

  it('honors If-Range by returning a full cached object when the validator no longer matches', async () => {
    const { inner, store } = setup(); await inner.put(key, bytes('abcdef'), opts);
    expect(await text(await store.get(key))).toBe('abcdef');
    const result = await store.get(key, { offset: 1, length: 2, ifRange: '"old"' });
    expect(result?.status).toBe(200); expect(await text(result)).toBe('abcdef');
  });

  it('caches HTML after one origin miss, serves the repeat from cache, and tracks HTML bytes separately', async () => {
    const { inner, egress, store } = setup();
    const document = '<!doctype html><title>ok</title>';
    await inner.put(html, bytes(document), { contentType: 'text/html', cacheControl: IMMUTABLE_CACHE_CONTROL });
    const get = vi.spyOn(inner, 'get');
    const first = await store.get(html); expect(await text(first)).toContain('ok');
    const second = await store.get(html); expect(await text(second)).toContain('ok');
    expect(get).toHaveBeenCalledTimes(1);
    expect(egress.snapshot('a')).toEqual({ originMisses: 0, egressBytes: 0, htmlOriginMisses: 1, htmlEgressBytes: new TextEncoder().encode(document).byteLength });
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

  it('charges a HEAD origin miss against the same cap as GET and never charges a cached HEAD', async () => {
    const { inner, egress, store } = setup({ maxOriginMisses: 2 });
    await inner.put(key, bytes('abcdef'), opts); await inner.put(other, bytes('other'), opts);
    const head = vi.spyOn(inner, 'head'); const get = vi.spyOn(inner, 'get');
    expect(await store.head(key)).toMatchObject({ size: 6 });
    expect(await store.head(key)).toMatchObject({ size: 6 });
    expect(await store.head(other)).toMatchObject({ size: 5 });
    await expect(store.head(assetKey('a', 'v1', 'third.abcdef12.js'))).rejects.toBeInstanceOf(AssetEgressCapError);
    await expect(store.get(assetKey('a', 'v1', 'third.abcdef12.js'))).rejects.toBeInstanceOf(AssetEgressCapError);
    expect(head).toHaveBeenCalledTimes(2); expect(get).not.toHaveBeenCalled();
    expect(egress.snapshot('a')).toMatchObject({ originMisses: 2, egressBytes: 0 });
  });

  it('normalizes URL identity without merging hosts, ports or queries', async () => {
    const alice = 'https://alice.catalystlab.tech/main.a3f9c2.js';
    expect(cacheKey('https://ALICE.catalystlab.tech:443/main.a3f9c2.js#fragment')).toBe(cacheKey(alice));
    expect(cacheKey('https://alice.catalystlab.tech:8443/main.a3f9c2.js')).not.toBe(cacheKey(alice));
    expect(cacheKey(`${alice}?v=1`)).not.toBe(cacheKey(`${alice}?v=2`));
    const { inner, store } = setup(); await inner.put(alice, bytes('alice'), opts);
    expect(await text(await store.get('https://ALICE.catalystlab.tech:443/main.a3f9c2.js#fragment'))).toBe('alice');
  });

  it('caches an empty hashed object without mistaking it for HEAD metadata', async () => {
    const { inner, store } = setup(); await inner.put(key, bytes(''), opts);
    const get = vi.spyOn(inner, 'get');
    expect(await text(await store.get(key))).toBe(''); expect(await text(await store.get(key))).toBe('');
    expect(get).toHaveBeenCalledOnce();
  });

  it('roundtrips decorator puts and keeps cache keys stable across identical requests', async () => {
    const { inner, cache, store } = setup();
    const get = vi.spyOn(inner, 'get'); const match = vi.spyOn(cache, 'match');
    await store.put(key, bytes('first'), opts);
    expect(await text(await store.get(key))).toBe('first');
    expect(await text(await store.get(key))).toBe('first');
    expect(cacheKey(key)).toBe(cacheKey(key)); expect(cacheKey(key, { offset: 0, length: 1 })).toBe(cacheKey(key));
    expect(match.mock.calls).toEqual([[cacheKey(key)], [cacheKey(key)]]); expect(get).toHaveBeenCalledOnce();
    await store.put(key, bytes('second'), opts);
    expect(await text(await store.get(key))).toBe('second'); expect(get).toHaveBeenCalledTimes(2);
  });

  it('emits hit/miss events for Phase 19 without writing counters on hits', async () => {
    const inner = new MemoryAssetStore(); const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress(); const record = vi.fn();
    const store = new CachedAssetStore(inner, { cache, egress, telemetry: { record } });
    await inner.put(key, bytes('abcdef'), opts);
    await text(await store.get(key)); await text(await store.get(key)); await store.head(key);
    expect(record.mock.calls.map(([event]) => [event.kind, event.method, event.outcome])).toEqual([['asset', 'get', 'miss'], ['asset', 'get', 'hit'], ['asset', 'head', 'hit']]);
    expect(egress.snapshot('a').originMisses).toBe(1);
  });

  it('does not select an uncached backend, and rejects the removed R2 selection', async () => {
    const cache = new MemoryAssetCache(); const egress = new MemoryAssetEgress();
    const memory = createAssetStore({ ASSET_STORE: 'memory' }, { cache, egress });
    expect(memory).toBeInstanceOf(CachedAssetStore); expect(memory.inner).toBeInstanceOf(MemoryAssetStore);
    expect(() => createAssetStore({ ASSET_STORE: 'unknown' }, { cache })).toThrow(/Unsupported/);
    expect(() => createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache })).toThrow(/D1 egress/);
    // R2 was removed permanently (no billing profile). Even with a bucket-shaped binding present, it is not a selection.
    const r2 = { put: vi.fn(), get: vi.fn(), head: vi.fn(), list: vi.fn(), delete: vi.fn() };
    expect(() => createAssetStore({ ASSET_STORE: 'r2', R2_ASSETS: r2 } as never, { cache, egress })).toThrow(/Unsupported ASSET_STORE: r2/);
    expect(r2.get).not.toHaveBeenCalled();
    expect(await NOOP_ASSET_EGRESS.begin('a', 'asset')).toMatchObject({ remainingBytes: Infinity });
  });
});
