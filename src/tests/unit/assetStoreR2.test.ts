// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { Log, LogLevel, Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AssetRangeNotSatisfiable, CachedAssetStore, HTML_CACHE_CONTROL, IMMUTABLE_CACHE_CONTROL, assetHeaders, cacheKey } from '../../storage';
import { D1AssetEgress, type D1Binding } from '../../storage/egress';
import { MemoryAssetCache, MemoryAssetEgress, NOOP_ASSET_EGRESS } from '../../storage/memory';
import { R2AssetStore, type R2Binding } from '../../storage/r2';
import type { AssetCache, AssetGetResult } from '../../storage/types';

const key = 'apps/a/v1/main.abcdef12.js';
const opts = { contentType: 'application/javascript', cacheControl: 'wrong' };
const bytes = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer;
const text = async (value: AssetGetResult | null) => value?.body ? new Response(value.body).text() : null;
let mf: Miniflare;
let bucket: R2Binding;
let db: D1Binding;

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("ok"); } }', compatibilityDate: '2026-12-08', r2Buckets: ['ASSETS'], d1Databases: ['DB'], log: new Log(LogLevel.NONE), telemetry: { enabled: false } }));
  bucket = await mf.getR2Bucket('ASSETS') as unknown as R2Binding;
  db = await mf.getD1Database('DB') as unknown as D1Binding;
  const raw = await mf.getD1Database('DB');
  const migration = (await readFile('migrations/0005_asset_usage.sql', 'utf8')).replace(/^--.*$/gm, '');
  await raw.prepare(migration).run();
}, 30_000);
afterAll(async () => { await mf?.dispose(); });

describe('Phase 3 R2 binding and local D1 metering', () => {
  it('passes the raw interface suite through Miniflare R2 and preserves range/HEAD/conditional semantics', async () => {
    const store = new R2AssetStore(bucket);
    await store.put(key, bytes('abcdef'), opts);
    expect(await text(await store.get(key))).toBe('abcdef');
    const streamKey = 'apps/a/v1/stream.12345678.js';
    await store.put(streamKey, new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('stream')); controller.close(); } }), opts);
    expect(await text(await store.get(streamKey))).toBe('stream');
    const head = await store.head(key);
    expect(head).toMatchObject({ size: 6, contentType: 'application/javascript', cacheControl: IMMUTABLE_CACHE_CONTROL, etag: expect.any(String) });
    const range = await store.get(key, { offset: 1, length: 2 });
    expect(await text(range)).toBe('bc'); expect(range).toMatchObject({ status: 206, size: 6, range: { offset: 1, length: 2 } });
    expect(await store.get(key, undefined, { ifNoneMatch: head!.etag })).toMatchObject({ status: 304, body: null });
    expect(await store.head(key, { ifNoneMatch: head!.etag })).toMatchObject({ status: 304 });
    await expect(store.get(key, { offset: 99 })).rejects.toBeInstanceOf(AssetRangeNotSatisfiable);
  }, 30_000);

  it('shares the decorator cache with R2 and never meters native egress', async () => {
    const raw = new R2AssetStore(bucket); const cache = new MemoryAssetCache(); const meter = new MemoryAssetEgress();
    const store = new CachedAssetStore(raw, { cache, egress: NOOP_ASSET_EGRESS });
    await raw.put(key, bytes('abcdef'), opts);
    const get = vi.spyOn(raw, 'get'); const match = vi.spyOn(cache, 'match'); const begin = vi.spyOn(meter, 'begin');
    expect(await text(await store.get(key))).toBe('abcdef'); expect(await text(await store.get(key))).toBe('abcdef');
    expect(get).toHaveBeenCalledOnce(); expect(match.mock.calls).toEqual([[cacheKey(key)], [cacheKey(key)]]); expect(begin).not.toHaveBeenCalled();
  }, 30_000);

  it('uses the Miniflare Cache API for full, HEAD and range entries without poisoning', async () => {
    const cache = (await mf.getCaches()).default as unknown as AssetCache;
    const raw = new R2AssetStore(bucket); const store = new CachedAssetStore(raw, { cache, egress: NOOP_ASSET_EGRESS });
    const localKey = 'apps/cache/v1/main.abcdef12.js';
    await raw.put(localKey, bytes('abcdef'), opts);
    const get = vi.spyOn(raw, 'get');
    expect(await text(await store.get(localKey, { offset: 1, length: 2 }))).toBe('bc');
    expect(await text(await store.get(localKey, { offset: 1, length: 2 }))).toBe('bc');
    expect(get).toHaveBeenCalledOnce();
    expect(await text(await store.get(localKey))).toBe('abcdef');
    expect(await store.head(localKey)).toMatchObject({ size: 6 });
    expect(get).toHaveBeenCalledOnce();
  }, 30_000);

  it('isolates hostname keys and keeps HTML non-immutable in the real Miniflare Cache API', async () => {
    const cache = (await mf.getCaches()).default as unknown as AssetCache;
    const raw = new R2AssetStore(bucket); const store = new CachedAssetStore(raw, { cache, egress: NOOP_ASSET_EGRESS });
    const alice = 'https://alice.catalystlab.tech/main.a3f9c2.js';
    const bob = 'https://bob.catalystlab.tech/main.a3f9c2.js';
    const html = 'https://alice.catalystlab.tech/index.html';
    await store.put(alice, bytes('alice'), opts); await store.put(bob, bytes('bob'), opts);
    expect(await text(await store.get(alice))).toBe('alice'); expect(await text(await store.get(bob))).toBe('bob');
    expect(await text(await store.get(alice))).toBe('alice'); expect(await text(await store.get(bob))).toBe('bob');
    expect((await cache.match(alice))?.headers.get('cache-control')).toBe(IMMUTABLE_CACHE_CONTROL);
    expect((await cache.match(bob))?.headers.get('cache-control')).toBe(IMMUTABLE_CACHE_CONTROL);
    await store.put(html, bytes('<html>first</html>'), { contentType: 'text/html', cacheControl: IMMUTABLE_CACHE_CONTROL });
    const htmlEntry = await cache.match(html);
    if (htmlEntry) expect(htmlEntry.headers.get('cache-control')).toBe(HTML_CACHE_CONTROL);
    expect(assetHeaders(html, (await store.head(html))!).get('cache-control')).toBe(HTML_CACHE_CONTROL);
    await store.put(html, bytes('<html>second</html>'), { contentType: 'text/html', cacheControl: IMMUTABLE_CACHE_CONTROL });
    expect(await text(await store.get(html))).toContain('second');
  }, 30_000);

  it('counts only objects in the requested version, including nested paths', async () => {
    const store = new R2AssetStore(bucket); const prefix = 'apps/count/v1/';
    await store.put(`${prefix}index.html`, bytes('entry'), { contentType: 'text/html' });
    await store.put(`${prefix}assets/main.abcdef12.js`, bytes('asset'), opts);
    await store.put('apps/count/v10/index.html', bytes('sibling'), { contentType: 'text/html' });
    expect(await store.countObjects(prefix, ['index.html', 'assets/main.abcdef12.js'])).toBe(2);
    expect(await store.countObjects(prefix, ['index.html'])).toBe(2);
    await expect(store.countObjects(prefix, ['index.html', 'missing.abcdef12.js'])).rejects.toThrow('Stored objects do not match');
  }, 30_000);

  it('deletes only the requested version prefix', async () => {
    const store = new R2AssetStore(bucket);
    const sibling = 'apps/a/v10/main.abcdef12.js';
    await store.put(key, bytes('a'), opts); await store.put(sibling, bytes('b'), opts);
    await store.deletePrefix('apps/a/v1/');
    expect(await store.head(key)).toBeNull(); expect(await store.head(sibling)).not.toBeNull();
  }, 30_000);

  it('atomically counts D1 misses/bytes per app and blocks only the capped tenant', async () => {
    const meter = new D1AssetEgress(db, { maxOriginMisses: 2, maxEgressBytes: 10, now: () => new Date('2026-12-24T12:00:00Z') });
    const a = await meter.begin('d1-a', 'asset'); expect(a).not.toBeNull(); await a!.finish(4);
    const b = await meter.begin('d1-b', 'asset'); expect(b).not.toBeNull(); await b!.finish(2);
    const a2 = await meter.begin('d1-a', 'html'); expect(a2).not.toBeNull(); await a2!.finish(3);
    expect(await meter.begin('d1-a', 'asset')).toBeNull();
    const b2 = await meter.begin('d1-b', 'asset'); expect(b2).not.toBeNull(); await b2!.finish(1);
    const rowA = await db.prepare('SELECT app_id, origin_misses, egress_bytes, html_origin_misses, html_egress_bytes FROM asset_usage WHERE app_id = ?').bind('d1-a').first<Record<string, unknown>>();
    const rowB = await db.prepare('SELECT app_id, origin_misses, egress_bytes, html_origin_misses, html_egress_bytes FROM asset_usage WHERE app_id = ?').bind('d1-b').first<Record<string, unknown>>();
    expect(rowA).toMatchObject({ app_id: 'd1-a', origin_misses: 1, egress_bytes: 4, html_origin_misses: 1, html_egress_bytes: 3 });
    expect(rowB).toMatchObject({ app_id: 'd1-b', origin_misses: 2, egress_bytes: 3, html_origin_misses: 0, html_egress_bytes: 0 });
    const bytesMeter = new D1AssetEgress(db, { maxOriginMisses: 100, maxEgressBytes: 5, now: () => new Date('2026-12-24T12:00:00Z') });
    const capped = await bytesMeter.begin('byte-a', 'asset'); await capped!.finish(5);
    expect(await bytesMeter.begin('byte-a', 'asset')).toBeNull();
    expect(await bytesMeter.begin('byte-b', 'asset')).not.toBeNull();
  }, 30_000);
});
