import type { AssetBody, AssetCache, AssetEgress, AssetGetOptions, AssetGetResult, AssetMetadata, AssetPutOptions, AssetRange, AssetReadOptions, AssetStore, AssetTelemetry } from './types';
import { AssetEgressCapError, AssetRangeNotSatisfiable, appIdForKey, assetKind, bodyOf, conditionalStatus, contentTypeForKey, etagForKey, isHashedAssetKey, metadataFor, normalizeEtag, parseContentRange, parseSize, rangeApplies, readOptions, resolveRange, sliceBody, validateKey, validatePrefix } from './utils';

export const CACHE_ORIGIN = 'https://assets.catalystlab.tech';
const KIND_HEADER = 'X-Asset-Store-Kind';
const SIZE_HEADER = 'X-Asset-Store-Size';
const RANGE_HEADER = 'X-Asset-Store-Range';

export function cacheKey(key: string, range?: AssetRange): string {
  validateKey(key);
  const path = key.split('/').map(encodeURIComponent).join('/');
  const suffix = range ? `?range=${range.offset}-${range.length ?? ''}` : '';
  return `${CACHE_ORIGIN}/__asset-store/${path}${suffix}`;
}

export interface CachedAssetStoreOptions {
  cache?: AssetCache;
  egress: AssetEgress;
  telemetry?: AssetTelemetry;
}

interface CachedValue { metadata: AssetMetadata; kind: 'full' | 'head' | 'range' | 'validator'; body: ReadableStream<Uint8Array> | null; range?: { offset: number; length: number } }

async function cachedValue(key: string, response: Response): Promise<CachedValue> {
  const marker = response.headers.get(KIND_HEADER);
  const contentRange = parseContentRange(response.headers.get('content-range'));
  const markerRange = /^([0-9]+):([0-9]+)$/.exec(response.headers.get(RANGE_HEADER) ?? '');
  const range = markerRange ? { offset: Number(markerRange[1]), length: Number(markerRange[2]) } : contentRange ? { offset: contentRange.offset, length: contentRange.length } : undefined;
  let size = parseSize(response.headers.get(SIZE_HEADER)) ?? contentRange?.size ?? parseSize(response.headers.get('content-length'));
  if (size === undefined && response.body && marker !== 'head') size = (await response.clone().arrayBuffer()).byteLength;
  const metadata = metadataFor(key, {
    etag: normalizeEtag(response.headers.get('etag')) ?? etagForKey(key),
    size: size ?? 0,
    contentType: response.headers.get('content-type') ?? contentTypeForKey(key),
    cacheControl: response.headers.get('cache-control') ?? '',
    ...(response.headers.get('last-modified') ? { lastModified: response.headers.get('last-modified')! } : {}),
  });
  return { metadata, kind: marker === 'head' ? 'head' : marker === 'validator' ? 'validator' : marker === 'range' || range ? 'range' : 'full', body: response.body, range };
}

function cacheHeaders(key: string, value: AssetMetadata, kind: 'full' | 'head' | 'range' | 'validator'): Headers {
  const headers = new Headers();
  headers.set('Content-Type', value.contentType);
  headers.set('Cache-Control', metadataFor(key, value).cacheControl);
  headers.set('ETag', value.etag);
  headers.set(SIZE_HEADER, String(value.size));
  headers.set(KIND_HEADER, kind);
  if (value.lastModified) headers.set('Last-Modified', value.lastModified);
  if (kind === 'range' && value.range) { headers.set(RANGE_HEADER, `${value.range.offset}:${value.range.length}`); headers.set('Content-Length', String(value.range.length)); }
  else if (kind === 'head' || kind === 'validator') headers.set('Content-Length', '0');
  else headers.set('Content-Length', String(value.size));
  return headers;
}

/** Cache-first and egress are structural: raw backends never perform either operation. */
export class CachedAssetStore implements AssetStore {
  readonly inner: AssetStore;
  private readonly cache: AssetCache;
  private readonly egress: AssetEgress;
  private readonly telemetry?: AssetTelemetry;
  private readonly known = new Map<string, Set<string>>();

  constructor(inner: AssetStore, options: CachedAssetStoreOptions);
  constructor(inner: AssetStore, cache: AssetCache, egress: AssetEgress, telemetry?: AssetTelemetry);
  constructor(inner: AssetStore, egress: AssetEgress);
  constructor(inner: AssetStore, options: CachedAssetStoreOptions | AssetCache | AssetEgress, egress?: AssetEgress, telemetry?: AssetTelemetry) {
    this.inner = inner;
    const defaultCache = typeof caches === 'undefined' ? undefined : (caches as CacheStorage & { default?: AssetCache }).default;
    if ('match' in options) {
      if (!egress) throw new Error('CachedAssetStore requires an egress meter');
      this.cache = options; this.egress = egress; this.telemetry = telemetry;
    } else if ('begin' in options) {
      if (!defaultCache) throw new Error('CachedAssetStore requires caches.default or an injected cache');
      this.cache = defaultCache; this.egress = options;
    } else {
      this.cache = options.cache ?? defaultCache!; this.egress = options.egress; this.telemetry = options.telemetry;
    }
    if (!this.cache || !this.egress) throw new Error('CachedAssetStore requires cache and egress');
  }

  private track(key: string, range?: AssetRange): void {
    const keys = this.known.get(key) ?? new Set<string>(); keys.add(cacheKey(key, range)); this.known.set(key, keys);
  }

  private event(key: string, method: 'get' | 'head', outcome: 'hit' | 'miss' | 'blocked', range?: AssetRange): void {
    try { const result = this.telemetry?.record({ appId: appIdForKey(key), kind: assetKind(key), method, outcome, ...(range ? { range } : {}) }); void Promise.resolve(result).catch(() => undefined); } catch { /* telemetry must not block serving */ }
  }

  private async match(key: string, range?: AssetRange): Promise<CachedValue | undefined> {
    const response = await this.cache.match(cacheKey(key, range));
    if (!response) return undefined;
    return cachedValue(key, response);
  }

  private async store(key: string, value: AssetMetadata, body?: ReadableStream<Uint8Array>, range?: AssetRange, validator = false): Promise<ReadableStream<Uint8Array> | undefined> {
    if (!isHashedAssetKey(key) || assetKind(key, value.contentType) !== 'asset') return body;
    const kind = range ? 'range' : body ? 'full' : validator ? 'validator' : 'head';
    if (kind === 'range' && range) {
      const selected = resolveRange(value.size, range);
      if (!value.range || value.range.offset !== selected.offset || value.range.length !== selected.length) return body;
    }
    const headers = cacheHeaders(key, value, kind);
    let caller = body;
    if (body) {
      const [forCaller, forCache] = body.tee(); caller = forCaller;
      // Cache API implementations may reject 206 puts; range keys plus a marker keep this 200 internal and never alias the full key.
      try { await this.cache.put(cacheKey(key, range), new Response(forCache, { status: 200, headers })); }
      catch { await forCache.cancel().catch(() => undefined); }
    } else {
      try { await this.cache.put(cacheKey(key), new Response(new Uint8Array(), { status: 200, headers })); }
      catch { /* Cache failure must not turn a successful origin response into an error. */ }
    }
    this.track(key, range);
    return caller;
  }

  async put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void> {
    validateKey(key);
    await this.inner.put(key, body, opts);
    await this.invalidate(key);
  }

  private async invalidate(key: string): Promise<void> {
    if (!this.cache.delete) return;
    const keys = this.known.get(key) ?? new Set<string>(); keys.add(cacheKey(key));
    for (const entry of keys) { try { await this.cache.delete(entry); } catch { /* immutable keys should not be rewritten */ } }
    this.known.delete(key);
  }

  async get(key: string, input?: AssetGetOptions, extra?: AssetReadOptions): Promise<AssetGetResult | null> {
    validateKey(key);
    const { range, conditions } = readOptions(input, extra);
    const primary = await this.match(key, range);
    if (primary) {
      const status = conditionalStatus(primary.metadata, conditions);
      if (status === 304) { this.event(key, 'get', 'hit', range); return { ...primary.metadata, status, body: null }; }
      if (range && primary.kind === 'range' && primary.range && primary.body && rangeApplies(primary.metadata, conditions)) {
        const selected = resolveRange(primary.metadata.size, range);
        if (primary.range.offset === selected.offset && primary.range.length === selected.length) { this.event(key, 'get', 'hit', range); return { ...primary.metadata, status: 206, range: selected, body: primary.body }; }
      } else if (range && primary.kind === 'full' && primary.body) {
        if (!rangeApplies(primary.metadata, conditions)) { this.event(key, 'get', 'hit', range); return { ...primary.metadata, status: 200, body: primary.body }; }
        const selected = resolveRange(primary.metadata.size, range);
        this.event(key, 'get', 'hit', range); return { ...primary.metadata, status: 206, range: selected, body: sliceBody(primary.body, selected) };
      } else if (!range && primary.kind === 'full' && (primary.body || primary.metadata.size === 0)) {
        this.event(key, 'get', 'hit', range); return { ...primary.metadata, status: 200, body: primary.body ?? bodyOf(new Uint8Array()) };
      }
    }
    if (range) {
      const full = await this.match(key);
      if (full) {
        const status = conditionalStatus(full.metadata, conditions);
        if (status === 304) { this.event(key, 'get', 'hit', range); return { ...full.metadata, status, body: null }; }
        if (full.kind === 'full' && full.body) {
          if (!rangeApplies(full.metadata, conditions)) { this.event(key, 'get', 'hit', range); return { ...full.metadata, status: 200, body: full.body }; }
          const selected = resolveRange(full.metadata.size, range);
          this.event(key, 'get', 'hit', range);
          return { ...full.metadata, status: 206, range: selected, body: sliceBody(full.body, selected) };
        }
      }
    }

    const lease = await this.egress.begin(appIdForKey(key), assetKind(key), range?.length);
    if (!lease) { this.event(key, 'get', 'blocked', range); throw new AssetEgressCapError(appIdForKey(key)); }
    this.event(key, 'get', 'miss', range);
    let result: AssetGetResult | null;
    try { result = await this.inner.get(key, range, conditions); }
    catch (error) { await lease.finish(0); throw error; }
    if (!result) { await lease.finish(0); return null; }
    const metadata = metadataFor(key, result);
    if (result.status === 304 || result.body === null) {
      await lease.finish(0);
      if (metadata.size > 0) await this.store(key, metadata);
      else if (metadata.etag !== etagForKey(key)) await this.store(key, metadata, undefined, undefined, true);
      return { ...metadata, status: 304, body: null };
    }
    const transferred = result.transferredBytes ?? (result.status === 206 ? result.range?.length ?? resolveRange(metadata.size, range)?.length ?? 0 : metadata.size);
    if (transferred > (lease.remainingBytes ?? Infinity)) { await result.body.cancel().catch(() => undefined); await lease.finish(0); throw new AssetEgressCapError(appIdForKey(key)); }
    await lease.finish(transferred);
    if (result.status === 206 && result.range) {
      const selected = range ? resolveRange(metadata.size, range) : undefined;
      if (!range || !selected || result.range.offset !== selected.offset || result.range.length !== selected.length) return { ...metadata, ...result, status: 206 };
      const body = await this.store(key, { ...metadata, range: result.range }, result.body, range);
      return { ...metadata, ...result, status: 206, body: body ?? result.body };
    }
    if (range && result.status === 200 && rangeApplies(metadata, conditions)) resolveRange(metadata.size, range);
    const body = await this.store(key, metadata, result.body);
    return { ...metadata, ...result, status: 200, body: body ?? result.body };
  }

  async head(key: string, conditions: AssetReadOptions = {}): Promise<AssetMetadata | null> {
    validateKey(key);
    const cached = await this.match(key);
    if (cached && (cached.kind === 'full' || cached.kind === 'head' || cached.kind === 'validator')) {
      const status = conditionalStatus(cached.metadata, conditions);
      if (cached.kind !== 'validator' || status === 304) {
        this.event(key, 'head', 'hit');
        return { ...cached.metadata, ...(status ? { status } : {}) };
      }
    }
    const lease = await this.egress.begin(appIdForKey(key), assetKind(key));
    if (!lease) { this.event(key, 'head', 'blocked'); throw new AssetEgressCapError(appIdForKey(key)); }
    this.event(key, 'head', 'miss');
    let result: AssetMetadata | null;
    try { result = await this.inner.head(key, conditions); }
    catch (error) { await lease.finish(0); throw error; }
    await lease.finish(0);
    if (!result) return null;
    const metadata = metadataFor(key, result);
    if (metadata.status !== 304 || metadata.size > 0) await this.store(key, metadata);
    else if (metadata.etag !== etagForKey(key)) await this.store(key, metadata, undefined, undefined, true);
    return metadata;
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = validatePrefix(prefix);
    await this.inner.deletePrefix(prefix);
    for (const key of this.known.keys()) if (key.startsWith(normalized)) await this.invalidate(key);
  }
}

export function isRangeError(error: unknown): error is AssetRangeNotSatisfiable { return error instanceof AssetRangeNotSatisfiable; }
export function isAssetBody(value: AssetGetResult): value is AssetBody { return value.body !== null; }
