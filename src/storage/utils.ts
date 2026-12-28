import type { AssetGetOptions, AssetKind, AssetMetadata, AssetRange, AssetReadMetadata, AssetReadOptions, AssetStore } from './types';

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
/** Unhashed non-HTML objects are never cached: a stable URL can go stale. */
export const NO_CACHE_CONTROL = 'no-cache';
/** HTML TTL. The Cache API honours s-maxage for expiry, so the stored entry carries this value; clients never see it. */
export const HTML_TTL_SECONDS = 10;
/** Client-facing policy for HTML: browsers revalidate every load (the ETag makes that a cheap 304). Deploy visibility depends on this. */
export const HTML_CACHE_CONTROL = 'no-cache';
/** Stored only on the Cache API entry, where it sets the 10 s expiry. Never sent to clients. stale-while-revalidate is not supported by the Cache API, so it is not set. */
export const HTML_STORE_CONTROL = `public, s-maxage=${HTML_TTL_SECONDS}`;
export const MAX_PUBLISHED_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_PUBLISHED_FILES = 1000;
/** Supabase Storage classic list cap per call; verified against a populated prefix. */
export const SUPABASE_LIST_CAP = 1500;
/** Cold ranges above this size must not download a full object to populate the cache. */
export const DRAIN_CACHE_MAX = 2 * 1024 * 1024;

export class AssetRangeNotSatisfiable extends Error {
  readonly status = 416;
  constructor(readonly size: number) { super(`Range not satisfiable for ${size} bytes`); this.name = 'AssetRangeNotSatisfiable'; }
}

export class AssetPreconditionFailed extends Error {
  readonly status = 412;
  constructor() { super('Asset precondition failed'); this.name = 'AssetPreconditionFailed'; }
}

export class AssetEgressCapError extends Error {
  readonly status = 429;
  constructor(readonly appId: string) { super(`Asset origin allowance exceeded for ${appId}`); this.name = 'AssetEgressCapError'; }
}

export class AssetSubrequestLimitError extends Error {
  readonly status = 429;
  constructor() { super('Supabase external asset subrequest allowance exceeded'); this.name = 'AssetSubrequestLimitError'; }
}

export class AssetObjectMismatchError extends Error {
  constructor() { super('Stored objects do not match the registered manifest.'); this.name = 'AssetObjectMismatchError'; }
}

/** The expected paths are relative to the validated prefix; duplicates and folder markers are not objects. */
export function countedAssetObjects(prefix: string, keys: Iterable<string>, expectedPaths?: readonly string[]): number {
  const normalized = validatePrefix(prefix); const stored = storagePrefix(prefix); const objects = new Set<string>();
  for (const key of keys) if ((key.startsWith(normalized) || key.startsWith(stored)) && key !== normalized && key !== stored && !key.endsWith('/')) objects.add(key);
  if (expectedPaths && objects.size === expectedPaths.length && expectedPaths.some((path) => !objects.has(`${normalized}${path}`) && !objects.has(storageKey(`${normalized}${path}`)))) throw new AssetObjectMismatchError();
  return objects.size;
}

/** Fallback for custom stores without listing; built-in backends enumerate the origin directly. */
export async function countStoredObjects(store: AssetStore, prefix: string, expectedPaths?: readonly string[]): Promise<number> {
  if (store.countObjects) return store.countObjects(prefix, expectedPaths);
  if (!expectedPaths) throw new Error('Asset store does not support object listing');
  const normalized = validatePrefix(prefix); let count = 0;
  for (let index = 0; index < expectedPaths.length; index += 8) {
    const objects = await Promise.all(expectedPaths.slice(index, index + 8).map((path) => store.head(`${normalized}${path}`)));
    count += objects.filter(Boolean).length;
  }
  return count;
}

const URL_KEY_PREFIX = '__urls';

/** URL keys retain their origin (including a nondefault port), path and query; fragments are not part of HTTP identity. */
export function assetUrl(key: string): URL | undefined {
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(key)) {
    if (/^https?:/i.test(key)) throw new Error(`Invalid asset key: ${key}`);
    return undefined;
  }
  let url: URL;
  try { url = new URL(key); } catch { throw new Error(`Invalid asset key: ${key}`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(`Invalid asset key: ${key}`);
  const rawPath = key.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '').split(/[?#]/, 1)[0];
  const parts = rawPath.split('/').slice(1);
  for (const [index, part] of parts.entries()) {
    if (!part && (index === parts.length - 1 || parts.length === 1)) continue;
    let decoded: string;
    try { decoded = decodeURIComponent(part); } catch { throw new Error(`Invalid asset key: ${key}`); }
    if (!part || decoded === '.' || decoded === '..' || /[/\\\0]/.test(decoded)) throw new Error(`Invalid asset key: ${key}`);
  }
  url.hash = '';
  return url;
}

export function validateKey(key: string): string {
  if (!key || key.length > 1024 || key.startsWith('/') || key.includes('\\') || key.includes('\0')) throw new Error(`Invalid asset key: ${key}`);
  const url = assetUrl(key);
  if (url) return url.href;
  const parts = key.split('/');
  if (parts[0] === URL_KEY_PREFIX || parts.some((part) => !part || part === '.' || part === '..')) throw new Error(`Invalid asset key: ${key}`);
  return key;
}

export function validatePrefix(prefix: string): string {
  if (!prefix) throw new Error('Asset prefix must not be empty');
  const url = assetUrl(prefix);
  if (url) {
    if (url.search) throw new Error('Asset URL prefixes cannot contain a query');
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return validateKey(url.href);
  }
  return `${validateKey(prefix.replace(/\/+$/, ''))}/`;
}

/** Backend object identity: URL origins are isolated and cannot collide with ordinary app keys. */
export function storageKey(key: string): string {
  const canonical = validateKey(key); const url = assetUrl(canonical);
  if (!url) return canonical;
  const base = `${URL_KEY_PREFIX}/${url.protocol.slice(0, -1)}/${encodeURIComponent(url.host)}`;
  const parts = url.pathname.split('/').slice(1).filter(Boolean).map((part) => encodeURIComponent(part));
  if (url.pathname.endsWith('/') && parts.length) parts.push(':index:');
  if (!parts.length) parts.push(':root:');
  if (url.search) parts.push(':query:', encodeURIComponent(url.search));
  return `${base}/${parts.join('/')}`;
}

export function storagePrefix(prefix: string): string {
  const canonical = validatePrefix(prefix); const url = assetUrl(canonical);
  if (!url) return canonical;
  const base = `${URL_KEY_PREFIX}/${url.protocol.slice(0, -1)}/${encodeURIComponent(url.host)}`;
  const parts = url.pathname.split('/').slice(1).filter(Boolean).map((part) => encodeURIComponent(part));
  return `${base}/${parts.length ? `${parts.join('/')}/` : ''}`;
}

export function assetPath(key: string): string { return assetUrl(key)?.pathname ?? key; }

export function assetKey(appId: string, versionId: string, relativePath: string): string {
  if (!appId || !versionId || appId.includes('/') || versionId.includes('/') || relativePath.startsWith('/')) throw new Error('Invalid published asset key');
  return validateKey(`apps/${appId}/${versionId}/${relativePath}`);
}

export function appIdForKey(key: string): string {
  const canonical = validateKey(key); const url = assetUrl(canonical);
  if (url) return url.host;
  const parts = canonical.split('/');
  if (parts[0] === 'apps' && parts.length >= 4) return parts[1];
  return parts.length > 1 ? parts[0] : 'default';
}

export function assetKind(key: string, contentType?: string): AssetKind {
  return /\.html?$/i.test(assetPath(key).split('/').at(-1) ?? '') || /^text\/html(?:\s*;|$)/i.test(contentType ?? '') ? 'html' : 'asset';
}

/** A hash must be a separate filename token; ordinary names such as main.js fail. */
export function filenameHash(path: string): string | null {
  const filename = assetPath(path).split('/').at(-1) ?? '';
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return null;
  const stem = filename.slice(0, dot);
  const extension = filename.slice(dot + 1);
  if (/^[a-f\d]{6,64}$/i.test(extension) && stem) return extension;
  const parts = stem.split(/[._-]/);
  for (let index = parts.length - 1; index >= 1; index--) {
    const part = parts[index];
    if (/^[a-f\d]{6,64}$/i.test(part) || (/^[A-Za-z\d_-]{8,64}$/.test(part) && /[A-Z\d]/.test(part))) return part;
    if (['min', 'bundle', 'chunk', 'module', 'js', 'mjs', 'cjs', 'css', 'map', 'gz', 'br', 'tar', 'zip'].includes(part.toLowerCase())) continue;
    break;
  }
  return null;
}

export function isHashedAssetKey(key: string): boolean { return assetKind(key) === 'asset' && filenameHash(key) !== null; }

export function assetCacheControl(key: string, contentType?: string): string {
  if (assetKind(key, contentType) === 'html') return HTML_CACHE_CONTROL;
  return isHashedAssetKey(key) ? IMMUTABLE_CACHE_CONTROL : NO_CACHE_CONTROL;
}

export function normalizePutOptions(key: string, options: { contentType: string; cacheControl?: string; lastModified?: string }) {
  return { ...options, cacheControl: assetKind(key, options.contentType) === 'html' || isHashedAssetKey(key) ? assetCacheControl(key, options.contentType) : options.cacheControl || NO_CACHE_CONTROL };
}

export function contentTypeForKey(key: string): string {
  const extension = (assetPath(key).split('/').at(-1) ?? '').split('.').at(-1)?.toLowerCase();
  const types: Record<string, string> = {
    html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'application/javascript', mjs: 'application/javascript', css: 'text/css', json: 'application/json', map: 'application/json', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', pdf: 'application/pdf', xml: 'application/xml', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg', zip: 'application/zip',
  };
  return types[extension ?? ''] ?? 'application/octet-stream';
}

export function normalizeEtag(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed === '*' || /^(?:W\/)?".*"$/.test(trimmed)) return trimmed;
  const weak = /^W\//i.test(trimmed);
  return `${weak ? 'W/' : ''}"${trimmed.replace(/^W\//i, '').replace(/"/g, '')}"`;
}

export function etagForKey(key: string): string {
  return `"${encodeURIComponent(validateKey(key))}"`;
}

export function normalizeRange(value?: AssetRange): AssetRange | undefined {
  if (!value) return undefined;
  if (!Number.isSafeInteger(value.offset) || value.offset < 0 || (value.length !== undefined && (!Number.isSafeInteger(value.length) || value.length <= 0))) throw new AssetRangeNotSatisfiable(0);
  return value.length === undefined ? { offset: value.offset } : { offset: value.offset, length: value.length };
}

export function resolveRange(size: number, range: AssetRange): { offset: number; length: number };
export function resolveRange(size: number, range?: AssetRange): { offset: number; length: number } | undefined;
export function resolveRange(size: number, range?: AssetRange): { offset: number; length: number } | undefined {
  if (!range) return undefined;
  normalizeRange(range);
  if (range.offset >= size) throw new AssetRangeNotSatisfiable(size);
  return { offset: range.offset, length: Math.min(range.length ?? size - range.offset, size - range.offset) };
}

export function readOptions(input?: AssetGetOptions, extra?: AssetReadOptions): { range?: AssetRange; conditions: AssetReadOptions } {
  const range = input?.range ?? (input?.offset !== undefined ? { offset: input.offset, ...(input.length !== undefined ? { length: input.length } : {}) } : undefined);
  if (input?.length !== undefined && input.offset === undefined && !input.range) throw new AssetRangeNotSatisfiable(0);
  const conditions = { ...input, ...extra };
  delete (conditions as AssetGetOptions).offset;
  delete (conditions as AssetGetOptions).length;
  delete (conditions as AssetGetOptions).range;
  return { range: normalizeRange(range), conditions };
}

export function rangeHeader(range: AssetRange): string { return `bytes=${range.offset}-${range.length === undefined ? '' : range.offset + range.length - 1}`; }

export function parseContentRange(value: string | null): { offset: number; length: number; size: number } | undefined {
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(value?.trim() ?? '');
  if (!match) return undefined;
  const offset = Number(match[1]); const end = Number(match[2]); const size = match[3] === '*' ? end + 1 : Number(match[3]);
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(end) || !Number.isSafeInteger(size) || end < offset || end >= size) return undefined;
  return { offset, length: end - offset + 1, size };
}

export function parseSize(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  const size = Number(value);
  return Number.isSafeInteger(size) ? size : undefined;
}

function tag(value: string): string { return value.trim().replace(/^W\//i, '').replace(/^"|"$/g, ''); }
function etagList(value: string): string[] { return value.split(',').map((item) => item.trim()).filter(Boolean); }
function weakMatch(value: string, etag: string): boolean { return value.trim() === '*' || etagList(value).some((item) => item === '*' || tag(item) === tag(etag)); }
function strongMatch(value: string, etag: string): boolean { return value.trim() === '*' || etagList(value).some((item) => item === '*' || (!/^W\//i.test(item) && !/^W\//i.test(etag) && tag(item) === tag(etag))); }
function date(value?: string): number | undefined { if (!value) return undefined; const parsed = Date.parse(value); return Number.isNaN(parsed) ? undefined : parsed; }

export function rangeApplies(metadata: Pick<AssetMetadata, 'etag' | 'lastModified'>, conditions: AssetReadOptions): boolean {
  if (!conditions.ifRange) return true;
  if (conditions.ifRange.trim().startsWith('"') || /^W\//i.test(conditions.ifRange.trim())) return strongMatch(conditions.ifRange, metadata.etag);
  const limit = date(conditions.ifRange); const modified = date(metadata.lastModified);
  return limit === undefined ? strongMatch(conditions.ifRange, metadata.etag) : modified !== undefined && modified <= limit;
}

/** Returns 304 for a matched cache validator and throws 412 for failed preconditions. */
export function conditionalStatus(metadata: Pick<AssetMetadata, 'etag' | 'lastModified'>, conditions: AssetReadOptions): 304 | undefined {
  if (conditions.ifMatch !== undefined && !strongMatch(conditions.ifMatch, metadata.etag)) throw new AssetPreconditionFailed();
  if (conditions.ifUnmodifiedSince && conditions.ifMatch === undefined) {
    const limit = date(conditions.ifUnmodifiedSince); const modified = date(metadata.lastModified);
    if (limit !== undefined && modified !== undefined && modified > limit) throw new AssetPreconditionFailed();
  }
  if (conditions.ifNoneMatch !== undefined) return weakMatch(conditions.ifNoneMatch, metadata.etag) ? 304 : undefined;
  if (conditions.ifModifiedSince) {
    const limit = date(conditions.ifModifiedSince); const modified = date(metadata.lastModified);
    if (limit !== undefined && modified !== undefined && modified <= limit) return 304;
  }
  return undefined;
}

export function conditionHeaders(conditions: AssetReadOptions): Record<string, string> {
  const headers: Record<string, string> = {};
  if (conditions.ifNoneMatch !== undefined) headers['If-None-Match'] = conditions.ifNoneMatch;
  if (conditions.ifMatch !== undefined) headers['If-Match'] = conditions.ifMatch;
  if (conditions.ifModifiedSince !== undefined) headers['If-Modified-Since'] = conditions.ifModifiedSince;
  if (conditions.ifUnmodifiedSince !== undefined) headers['If-Unmodified-Since'] = conditions.ifUnmodifiedSince;
  if (conditions.ifRange !== undefined) headers['If-Range'] = conditions.ifRange;
  return headers;
}

export function metadataFor(key: string, data: AssetReadMetadata): AssetMetadata & { cacheControl: string } {
  const contentType = data.contentType ?? contentTypeForKey(key);
  return { ...data, contentType, etag: normalizeEtag(data.etag) ?? etagForKey(key), cacheControl: assetKind(key, contentType) === 'html' || isHashedAssetKey(key) ? assetCacheControl(key, contentType) : data.cacheControl || NO_CACHE_CONTROL };
}

export function assetHeaders(key: string, metadata: AssetReadMetadata, method: 'GET' | 'HEAD' = 'GET'): Headers {
  const headers = new Headers();
  headers.set('Content-Type', metadata.contentType ?? contentTypeForKey(key));
  headers.set('Cache-Control', metadataFor(key, metadata).cacheControl);
  headers.set('ETag', metadata.etag);
  headers.set('Accept-Ranges', 'bytes');
  if (metadata.lastModified) headers.set('Last-Modified', metadata.lastModified);
  if (metadata.status === 206 && metadata.range) {
    headers.set('Content-Range', `bytes ${metadata.range.offset}-${metadata.range.offset + metadata.range.length - 1}/${metadata.size}`);
    headers.set('Content-Length', String(metadata.range.length));
  } else if (metadata.status !== 304 && (method === 'HEAD' || metadata.status === 200 || metadata.status === undefined)) headers.set('Content-Length', String(metadata.size));
  return headers;
}

export function assetResponse(key: string, value: AssetReadMetadata & { body?: ReadableStream<Uint8Array> | null }, method: 'GET' | 'HEAD' = 'GET'): Response {
  return new Response(method === 'HEAD' || value.status === 304 ? null : value.body ?? null, { status: value.status ?? 200, headers: assetHeaders(key, value, method) });
}

/** Drain bounded cache writers for coherence; uncached/large fallback responses may cancel instead. */
export function sliceBody(body: ReadableStream<Uint8Array>, range: { offset: number; length: number }, drain = true): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let position = 0; let remaining = range.length; let cancelled = false; let finishing: Promise<void> | undefined;
  const finish = (reason?: unknown) => finishing ??= (async () => {
    try {
      if (drain) { while (!(await reader.read()).done) { /* discard bounded remainder */ } }
      else await reader.cancel(reason);
    } catch { /* upstream already failed */ }
  })();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (remaining > 0 && !cancelled) {
          const chunk = await reader.read();
          if (cancelled) return;
          if (chunk.done) { controller.close(); return; }
          const bytes = chunk.value;
          if (position + bytes.byteLength <= range.offset) { position += bytes.byteLength; continue; }
          const start = Math.max(0, range.offset - position);
          const end = Math.min(bytes.byteLength, start + remaining);
          if (end > start) { controller.enqueue(bytes.slice(start, end)); remaining -= end - start; }
          position += bytes.byteLength;
          if (remaining === 0) { await finish(); if (!cancelled) controller.close(); return; }
        }
        if (remaining === 0 && !cancelled) { await finish(); controller.close(); }
      } catch (error) { if (!cancelled) controller.error(error); }
    },
    cancel(reason) { cancelled = true; return finish(reason); },
  });
}

export async function bytesOf(body: ReadableStream | ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
  if (body instanceof ArrayBuffer) return new Uint8Array(body.slice(0));
  const bytes = await new Response(body).arrayBuffer();
  return new Uint8Array(bytes);
}

export function bodyOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({ start(controller) { if (bytes.byteLength) controller.enqueue(bytes); controller.close(); } });
}

export async function sha256(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const copy = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.byteLength);
  if (!(bytes instanceof ArrayBuffer)) copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
