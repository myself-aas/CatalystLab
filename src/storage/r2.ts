import type { AssetGetOptions, AssetGetResult, AssetMetadata, AssetPutOptions, AssetReadOptions, AssetStore } from './types';
import { AssetRangeNotSatisfiable, DRAIN_CACHE_MAX, bodyOf, bytesOf, conditionalStatus, contentTypeForKey, countedAssetObjects, etagForKey, metadataFor, normalizeEtag, normalizePutOptions, rangeApplies, readOptions, resolveRange, sliceBody, storageKey, storagePrefix, validateKey } from './utils';

export interface R2AssetObject {
  key?: string;
  size: number;
  etag?: string;
  httpEtag?: string;
  uploaded?: Date;
  httpMetadata?: { contentType?: string; cacheControl?: string };
  range?: { offset?: number; length?: number; suffix?: number };
  body?: unknown;
}

export interface R2Binding {
  put(key: string, body: ReadableStream | ArrayBuffer, options: { httpMetadata: { contentType: string; cacheControl: string } }): Promise<unknown>;
  get(key: string, options?: { range?: { offset: number; length?: number }; onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string; uploadedBefore?: Date; uploadedAfter?: Date } }): Promise<R2AssetObject | null>;
  head(key: string): Promise<R2AssetObject | null>;
  list(options: { prefix: string; limit?: number; cursor?: string }): Promise<{ objects: { key: string }[]; truncated?: boolean; cursor?: string }>;
  delete(keys: string | string[]): Promise<void>;
}

function objectMetadata(key: string, object: R2AssetObject): AssetMetadata {
  return metadataFor(key, {
    etag: normalizeEtag(object.httpEtag ?? object.etag) ?? etagForKey(key),
    size: object.size,
    contentType: object.httpMetadata?.contentType ?? contentTypeForKey(key),
    cacheControl: object.httpMetadata?.cacheControl ?? '',
    ...(object.uploaded ? { lastModified: object.uploaded.toUTCString() } : {}),
  });
}

function nativeConditions(conditions: AssetReadOptions): { etagMatches?: string; etagDoesNotMatch?: string; uploadedBefore?: Date; uploadedAfter?: Date } | undefined {
  const result: { etagMatches?: string; etagDoesNotMatch?: string; uploadedBefore?: Date; uploadedAfter?: Date } = {};
  if (conditions.ifMatch && !conditions.ifMatch.includes(',') && conditions.ifMatch !== '*' && !conditions.ifMatch.startsWith('W/')) result.etagMatches = conditions.ifMatch.replace(/^"|"$/g, '');
  if (conditions.ifNoneMatch && !conditions.ifNoneMatch.includes(',') && conditions.ifNoneMatch !== '*') result.etagDoesNotMatch = conditions.ifNoneMatch.replace(/^W\//i, '').replace(/^"|"$/g, '');
  const modified = conditions.ifModifiedSince ? Date.parse(conditions.ifModifiedSince) : NaN;
  const unmodified = conditions.ifUnmodifiedSince ? Date.parse(conditions.ifUnmodifiedSince) : NaN;
  if (conditions.ifNoneMatch === undefined && !Number.isNaN(modified)) result.uploadedAfter = new Date(modified);
  if (conditions.ifMatch === undefined && !Number.isNaN(unmodified)) result.uploadedBefore = new Date(unmodified);
  return Object.keys(result).length ? result : undefined;
}

function nativeRangeError(error: unknown): boolean {
  return error instanceof Error && /range.*(?:not satisfiable|out of bounds|invalid)|(?:not satisfiable|out of bounds|invalid).*range/i.test(error.message);
}

/** Binding-only backend. Caching and egress are deliberately owned by CachedAssetStore. */
export class R2AssetStore implements AssetStore {
  constructor(private readonly bucket: R2Binding) {}

  async put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void> {
    validateKey(key);
    const options = normalizePutOptions(key, opts);
    // R2 requires known-length streams; generic ReadableStreams are buffered (publish files are capped at 5 MiB).
    const value = body instanceof ArrayBuffer ? body : (await bytesOf(body)).buffer;
    await this.bucket.put(storageKey(key), value, { httpMetadata: { contentType: options.contentType, cacheControl: options.cacheControl } });
  }

  async get(key: string, input?: AssetGetOptions, extra?: AssetReadOptions): Promise<AssetGetResult | null> {
    validateKey(key);
    const { range, conditions } = readOptions(input, extra);
    const onlyIf = nativeConditions(conditions);
    const nativeRange = conditions.ifRange ? undefined : range;
    let object: R2AssetObject | null;
    try { object = await this.bucket.get(storageKey(key), nativeRange || onlyIf ? { ...(nativeRange ? { range: nativeRange } : {}), ...(onlyIf ? { onlyIf } : {}) } : undefined); }
    catch (error) { if (range && nativeRangeError(error)) throw new AssetRangeNotSatisfiable(0); throw error; }
    if (!object) return null;
    const metadata = objectMetadata(key, object);
    const status = conditionalStatus(metadata, conditions);
    if (status === 304) return { ...metadata, status, body: null };
    const selected = rangeApplies(metadata, conditions) ? resolveRange(metadata.size, range) : undefined;
    if (object.body === undefined || object.body === null) return { ...metadata, status: 304, body: null };
    const body = r2Body(object.body as ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer);
    if (!selected) return { ...metadata, status: 200, body };
    const native = object.range && object.range.offset !== undefined && object.range.length !== undefined ? { offset: object.range.offset, length: object.range.length } : undefined;
    return { ...metadata, status: 206, range: selected, body: native ? body : sliceBody(body, selected, metadata.size <= DRAIN_CACHE_MAX) };
  }

  async head(key: string, conditions: AssetReadOptions = {}): Promise<AssetMetadata | null> {
    validateKey(key);
    const object = await this.bucket.head(storageKey(key));
    if (!object) return null;
    const metadata = objectMetadata(key, object);
    const status = conditionalStatus(metadata, conditions);
    return { ...metadata, ...(status ? { status } : {}) };
  }

  async countObjects(prefix: string, expectedPaths?: readonly string[]): Promise<number> {
    const normalized = storagePrefix(prefix); const keys = new Set<string>(); const cursors = new Set<string>(); let cursor: string | undefined;
    do {
      const page = await this.bucket.list({ prefix: normalized, limit: 1000, ...(cursor ? { cursor } : {}) });
      for (const object of page.objects) if (object.key.startsWith(normalized) && !object.key.endsWith('/')) keys.add(object.key);
      if (expectedPaths && keys.size > expectedPaths.length) return keys.size;
      if (!page.truncated) break;
      if (!page.cursor || cursors.has(page.cursor)) throw new Error('R2 prefix listing did not advance');
      cursors.add(page.cursor); cursor = page.cursor;
    } while (cursor);
    return countedAssetObjects(prefix, keys, expectedPaths);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = storagePrefix(prefix);
    const keys: string[] = [];
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.bucket.list({ prefix: normalized, limit: 1000, ...(cursor ? { cursor } : {}) });
      keys.push(...page.objects.map((object) => object.key).filter((key) => key.startsWith(normalized)));
      if (!page.truncated) break;
      if (!page.cursor || cursors.has(page.cursor)) throw new Error('R2 prefix listing did not advance');
      cursors.add(page.cursor); cursor = page.cursor;
    } while (cursor);
    for (let index = 0; index < keys.length; index += 1000) await this.bucket.delete(keys.slice(index, index + 1000));
  }
}

/** Useful for simple binding stubs that return a byte array instead of a stream. */
export function r2Body(body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer): ReadableStream<Uint8Array> { return body instanceof ArrayBuffer ? bodyOf(new Uint8Array(body)) : body instanceof Uint8Array ? bodyOf(body) : body; }
