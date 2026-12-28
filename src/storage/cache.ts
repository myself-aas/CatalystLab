import type { AssetBody, AssetCache, AssetEgress, AssetGetOptions, AssetGetResult, AssetMetadata, AssetPutOptions, AssetRange, AssetReadOptions, AssetStore, AssetTelemetry } from './types';
import { MemoryAssetCache } from './memory';
import { HTML_STORE_CONTROL, AssetEgressCapError, AssetRangeNotSatisfiable, DRAIN_CACHE_MAX, MAX_PUBLISHED_FILE_BYTES, appIdForKey, assetKind, assetUrl, bodyOf, bytesOf, conditionalStatus, contentTypeForKey, countStoredObjects, etagForKey, isHashedAssetKey, metadataFor, normalizeEtag, normalizePutOptions, parseContentRange, parseSize, rangeApplies, readOptions, resolveRange, sliceBody, validateKey, validatePrefix } from './utils';

export { DRAIN_CACHE_MAX } from './utils';

// Reserved, non-tenant origin for relative object keys; URL keys retain their actual host.
export const CACHE_ORIGIN = 'https://asset-store.invalid';
const KIND_HEADER = 'X-Asset-Store-Kind';
const SIZE_HEADER = 'X-Asset-Store-Size';

export function cacheKey(key: string, range?: AssetRange): string {
  const canonical = validateKey(key); const url = assetUrl(canonical);
  // Range is accepted for compatibility but never changes object identity; only full entries are stored.
  void range;
  if (url) return url.href;
  const path = canonical.split('/').map(encodeURIComponent).join('/');
  return `${CACHE_ORIGIN}/__asset-store/${path}`;
}

export interface CachedAssetStoreOptions {
  cache?: AssetCache;
  egress: AssetEgress;
  telemetry?: AssetTelemetry;
  /** Bodies larger than this are never stored. Metadata may still be cached. Defaults to the 5 MiB publish limit. */
  maxCacheBytes?: number;
}

type CacheKind = 'full' | 'head' | 'validator' | 'partial' | 'html';
interface CachedValue { metadata: AssetMetadata; kind: CacheKind; body: ReadableStream<Uint8Array> | null }

async function cachedValue(key: string, response: Response): Promise<CachedValue> {
  const marker = response.headers.get(KIND_HEADER);
  const contentRange = parseContentRange(response.headers.get('content-range'));
  const contentType = response.headers.get('content-type') ?? contentTypeForKey(key);
  let size = parseSize(response.headers.get(SIZE_HEADER)) ?? contentRange?.size ?? parseSize(response.headers.get('content-length'));
  if (size === undefined && response.body && marker !== 'head' && marker !== 'validator') size = (await response.clone().arrayBuffer()).byteLength;
  const metadata = metadataFor(key, {
    etag: normalizeEtag(response.headers.get('etag')) ?? etagForKey(key),
    size: size ?? 0,
    contentType,
    cacheControl: response.headers.get('cache-control') ?? '',
    ...(response.headers.get('last-modified') ? { lastModified: response.headers.get('last-modified')! } : {}),
  });
  const kind = assetKind(key, contentType) === 'html' || marker === 'html' ? 'html' : marker === 'range' || contentRange || response.status === 206 ? 'partial' : marker === 'head' ? 'head' : marker === 'validator' ? 'validator' : 'full';
  return { metadata, kind, body: response.body };
}

function cacheHeaders(key: string, value: AssetMetadata, kind: CacheKind): Headers {
  const headers = new Headers();
  headers.set('Content-Type', value.contentType);
  // HTML entries store the TTL header; the client-facing policy is applied when the entry is read back.
  headers.set('Cache-Control', kind === 'html' ? HTML_STORE_CONTROL : metadataFor(key, value).cacheControl);
  headers.set('ETag', value.etag);
  headers.set(SIZE_HEADER, String(value.size));
  headers.set(KIND_HEADER, kind);
  if (value.lastModified) headers.set('Last-Modified', value.lastModified);
  headers.set('Content-Length', kind === 'head' || kind === 'validator' ? '0' : String(value.size));
  return headers;
}

/** Cache-first and egress are structural: raw backends never perform either operation. */
export class CachedAssetStore implements AssetStore {
  readonly inner: AssetStore;
  private readonly cache: AssetCache;
  private readonly egress: AssetEgress;
  private readonly telemetry?: AssetTelemetry;
  private readonly maxCacheBytes: number;
  private readonly known = new Set<string>();

  constructor(inner: AssetStore, options: CachedAssetStoreOptions);
  constructor(inner: AssetStore, cache: AssetCache, egress: AssetEgress, telemetry?: AssetTelemetry, maxCacheBytes?: number);
  constructor(inner: AssetStore, egress: AssetEgress);
  constructor(inner: AssetStore, options: CachedAssetStoreOptions | AssetCache | AssetEgress, egress?: AssetEgress, telemetry?: AssetTelemetry, maxCacheBytes = MAX_PUBLISHED_FILE_BYTES) {
    this.inner = inner;
    const defaultCache = typeof caches === 'undefined' ? undefined : (caches as CacheStorage & { default?: AssetCache }).default;
    if ('match' in options) {
      if (!egress) throw new Error('CachedAssetStore requires an egress meter');
      this.cache = options; this.egress = egress; this.telemetry = telemetry; this.maxCacheBytes = maxCacheBytes;
    } else if ('begin' in options) {
      this.cache = defaultCache ?? new MemoryAssetCache(); this.egress = options; this.maxCacheBytes = maxCacheBytes;
    } else {
      this.cache = options.cache ?? defaultCache ?? new MemoryAssetCache(); this.egress = options.egress; this.telemetry = options.telemetry; this.maxCacheBytes = options.maxCacheBytes ?? maxCacheBytes;
    }
    if (!this.cache || !this.egress) throw new Error('CachedAssetStore requires cache and egress');
    if (!Number.isSafeInteger(this.maxCacheBytes) || this.maxCacheBytes < 0) throw new Error('Invalid asset cache size limit');
  }

  private track(key: string): void { this.known.add(key); }

  private event(key: string, method: 'get' | 'head', outcome: 'hit' | 'miss' | 'blocked', range?: AssetRange): void {
    try { const result = this.telemetry?.record({ appId: appIdForKey(key), kind: assetKind(key), method, outcome, ...(range ? { range } : {}) }); void Promise.resolve(result).catch(() => undefined); } catch { /* telemetry must not block serving */ }
  }

  private async match(key: string): Promise<CachedValue | undefined> {
    let response: Response | undefined | null;
    try { response = await this.cache.match(cacheKey(key)); } catch { return undefined; }
    if (!response) return undefined;
    return cachedValue(key, response);
  }

  private async store(key: string, value: AssetMetadata, body?: ReadableStream<Uint8Array>, validator = false): Promise<ReadableStream<Uint8Array> | undefined> {
    // Two admissible shapes: a hashed, non-HTML asset (immutable), or an HTML document as a full entry (short TTL).
    // Unhashed non-HTML is never admitted, because a stable URL can go stale. HTML heads and validators are not stored.
    const html = assetKind(key, value.contentType) === 'html';
    if (html) { if (!body || value.size > this.maxCacheBytes) return body; }
    else if (!isHashedAssetKey(key) || assetKind(key, value.contentType) !== 'asset' || (body && value.size > this.maxCacheBytes)) return body;
    const kind = html ? 'html' : body ? 'full' : validator ? 'validator' : 'head';
    const headers = cacheHeaders(key, value, kind);
    let caller = body;
    if (body) {
      const [forCaller, forCache] = body.tee(); caller = forCaller;
      try { await this.cache.put(cacheKey(key), new Response(forCache, { status: 200, headers })); }
      catch { await forCache.cancel().catch(() => undefined); }
    } else {
      try { await this.cache.put(cacheKey(key), new Response(new Uint8Array(), { status: 200, headers })); }
      catch { /* Cache failure must not turn a successful origin response into an error. */ }
    }
    this.track(key);
    return caller;
  }

  async put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void> {
    key = validateKey(key);
    const options = normalizePutOptions(key, opts);
    if (assetKind(key, options.contentType) === 'html') {
      // Write to origin, then drop any cached copy. The next GET repopulates from origin, so a new document is never shadowed.
      const value = await bytesOf(body);
      await this.inner.put(key, value.buffer, options);
      await this.invalidate(key);
      return;
    }
    await this.inner.put(key, body, options);
    await this.invalidate(key);
  }

  private async invalidate(key: string): Promise<void> {
    if (this.cache.delete) { try { await this.cache.delete(cacheKey(key)); } catch { /* immutable keys should not be rewritten */ } }
    this.known.delete(key);
  }

  async get(key: string, input?: AssetGetOptions, extra?: AssetReadOptions): Promise<AssetGetResult | null> {
    key = validateKey(key);
    const { range, conditions } = readOptions(input, extra);
    const cached = await this.match(key);
    if (cached && cached.kind !== 'partial') {
      const status = conditionalStatus(cached.metadata, conditions);
      if (status === 304) { this.event(key, 'get', 'hit', range); return { ...cached.metadata, status, body: null }; }
      if ((cached.kind === 'full' || cached.kind === 'html') && (cached.body || cached.metadata.size === 0)) {
        const body = cached.body ?? bodyOf(new Uint8Array());
        if (range && rangeApplies(cached.metadata, conditions)) {
          const selected = resolveRange(cached.metadata.size, range);
          this.event(key, 'get', 'hit', range); return { ...cached.metadata, status: 206, range: selected, body: sliceBody(body, selected) };
        }
        this.event(key, 'get', 'hit', range); return { ...cached.metadata, status: 200, body };
      }
    }

    // Small cold ranges warm a full entry; large ones fetch only the range and never populate a body entry.
    // A cold range may need one size probe, but it shares the GET's egress lease and origin-miss count.
    let rangeMetadata = cached && cached.kind !== 'partial' ? cached.metadata : undefined;
    let knownSize = rangeMetadata && (cached?.kind === 'head' || rangeMetadata.size > 0) ? rangeMetadata.size : undefined;
    const drainLimit = Math.min(DRAIN_CACHE_MAX, this.maxCacheBytes);
    const rangeSelected = () => range && knownSize !== undefined && (!rangeMetadata || rangeApplies(rangeMetadata, conditions)) ? resolveRange(knownSize, range) : undefined;
    const oversized = () => Boolean(range && knownSize !== undefined && knownSize > drainLimit);
    const originRange = () => oversized() && range && (!rangeMetadata || rangeApplies(rangeMetadata, conditions)) ? range : undefined;
    const requestedBytes = () => originRange() ? rangeSelected()?.length ?? range?.length : knownSize !== undefined ? knownSize : range?.length;
    if (knownSize !== undefined) rangeSelected(); // A known unsatisfiable range needs no origin call.
    const lease = await this.egress.begin(appIdForKey(key), assetKind(key), requestedBytes());
    if (!lease) { this.event(key, 'get', 'blocked', range); throw new AssetEgressCapError(appIdForKey(key)); }
    this.event(key, 'get', 'miss', range);
    let probeBytes = 0;
    if (range && knownSize === undefined) {
      let probe: AssetMetadata | null;
      try { probe = await this.inner.head(key, conditions); }
      catch (error) { await lease.finish(0); throw error; }
      if (!probe) { await lease.finish(0); return null; }
      rangeMetadata = metadataFor(key, probe); knownSize = rangeMetadata.size; probeBytes = probe.transferredBytes ?? 0;
      try {
        if (probeBytes > (lease.remainingBytes ?? Infinity)) throw new AssetEgressCapError(appIdForKey(key));
        if (probe.status === 304 || conditionalStatus(rangeMetadata, conditions) === 304) {
          await lease.finish(probeBytes);
          if (rangeMetadata.size > 0) await this.store(key, rangeMetadata);
          else if (rangeMetadata.etag !== etagForKey(key)) await this.store(key, rangeMetadata, undefined, true);
          return { ...rangeMetadata, status: 304, body: null };
        }
        rangeSelected();
      } catch (error) { await lease.finish(probeBytes); throw error; }
    }
    const direct = oversized(); const requested = originRange(); const planned = requestedBytes();
    if (planned !== undefined && probeBytes + planned > (lease.remainingBytes ?? Infinity)) { await lease.finish(probeBytes); throw new AssetEgressCapError(appIdForKey(key)); }
    let result: AssetGetResult | null;
    try { result = await this.inner.get(key, requested, conditions); }
    catch (error) { await lease.finish(probeBytes); throw error; }
    if (!result) { await lease.finish(probeBytes); return null; }
    const metadata = metadataFor(key, result);
    if (result.status === 304 || result.body === null) {
      await lease.finish(probeBytes + (result.transferredBytes ?? 0));
      if (metadata.size > 0) await this.store(key, metadata);
      else if (metadata.etag !== etagForKey(key)) await this.store(key, metadata, undefined, true);
      return { ...metadata, status: 304, body: null };
    }
    const transferred = result.transferredBytes ?? (result.status === 206 ? result.range?.length ?? resolveRange(metadata.size, range)?.length ?? 0 : metadata.size);
    if (probeBytes + transferred > (lease.remainingBytes ?? Infinity)) { await result.body.cancel().catch(() => undefined); await lease.finish(probeBytes + (result.transferredBytes ?? 0)); throw new AssetEgressCapError(appIdForKey(key)); }
    await lease.finish(probeBytes + transferred);
    if (result.status === 206) return { ...metadata, ...result, status: 206 }; // A partial origin response is never cached.
    const bypassCache = direct || Boolean(range && metadata.size > drainLimit);
    const body = bypassCache ? result.body : await this.store(key, metadata, result.body);
    if (range && rangeApplies(metadata, conditions)) {
      const selected = resolveRange(metadata.size, range);
      return { ...metadata, ...result, status: 206, range: selected, body: sliceBody(body ?? result.body, selected, !bypassCache) };
    }
    return { ...metadata, ...result, status: 200, body: body ?? result.body };
  }

  async head(key: string, conditions: AssetReadOptions = {}): Promise<AssetMetadata | null> {
    key = validateKey(key);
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
    const transferred = result?.transferredBytes ?? 0;
    await lease.finish(transferred);
    if (transferred > (lease.remainingBytes ?? Infinity)) throw new AssetEgressCapError(appIdForKey(key));
    if (!result) return null;
    const metadata = metadataFor(key, result);
    if (metadata.status !== 304 || metadata.size > 0) await this.store(key, metadata);
    else if (metadata.etag !== etagForKey(key)) await this.store(key, metadata, undefined, true);
    return metadata;
  }

  async countObjects(prefix: string, expectedPaths?: readonly string[]): Promise<number> {
    return countStoredObjects(this.inner, prefix, expectedPaths);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = validatePrefix(prefix);
    try { await this.inner.deletePrefix(normalized); }
    finally { for (const key of this.known) if (key.startsWith(normalized)) await this.invalidate(key); }
  }
}

export function isRangeError(error: unknown): error is AssetRangeNotSatisfiable { return error instanceof AssetRangeNotSatisfiable; }
export function isAssetBody(value: AssetGetResult): value is AssetBody { return value.body !== null; }
