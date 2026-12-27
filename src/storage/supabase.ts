import type { AssetFetch, AssetGetOptions, AssetGetResult, AssetKind, AssetMetadata, AssetPutOptions, AssetReadOptions, AssetStore } from './types';
import { AssetPreconditionFailed, AssetRangeNotSatisfiable, AssetSubrequestLimitError, assetKind, bodyOf, bytesOf, conditionHeaders, conditionalStatus, contentTypeForKey, etagForKey, metadataFor, normalizeEtag, normalizePutOptions, parseContentRange, parseSize, rangeApplies, rangeHeader, readOptions, resolveRange, validateKey, validatePrefix } from './utils';

export interface SupabaseAssetOptions {
  url: string;
  key: string;
  bucket?: string;
  fetch?: AssetFetch;
  budget?: ExternalFetchBudget;
}

/** Per-invocation budget: 50 external calls total, 10 reserved for HTML/control-plane/other work. */
export class ExternalFetchBudget {
  private assetCalls = 0;
  private otherCalls = 0;
  constructor(readonly limit = 50, readonly reserved = 10) {
    if (!Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(reserved) || reserved < 0 || reserved > limit) throw new Error('Invalid external fetch budget');
  }
  take(kind: AssetKind | 'other'): void {
    if (this.assetCalls + this.otherCalls >= this.limit || (kind === 'asset' && this.assetCalls >= this.limit - this.reserved)) throw new AssetSubrequestLimitError();
    if (kind === 'asset') this.assetCalls++; else this.otherCalls++;
  }
  snapshot(): { asset: number; other: number; total: number } { return { asset: this.assetCalls, other: this.otherCalls, total: this.assetCalls + this.otherCalls }; }
}

interface StorageListEntry { name: string; id?: string | null; metadata?: unknown; type?: string }

function encodedKey(key: string): string { return key.split('/').map(encodeURIComponent).join('/'); }

function projectUrl(value: string): string {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Invalid Supabase project URL');
  return url.origin;
}

function isFolder(entry: StorageListEntry): boolean { return entry.type === 'folder' || entry.id === null || (entry.id === undefined && entry.metadata === null); }

/** Fetch-based backend. The decorator alone decides whether this origin is contacted. */
export class SupabaseAssetStore implements AssetStore {
  private readonly origin: string;
  private readonly bucket: string;
  private readonly fetcher: AssetFetch;
  private readonly budget: ExternalFetchBudget;

  constructor(private readonly options: SupabaseAssetOptions) {
    this.origin = projectUrl(options.url);
    if (!options.key.trim()) throw new Error('Supabase asset key is required');
    this.bucket = options.bucket?.trim() || 'assets';
    if (!/^[A-Za-z0-9_-]+$/.test(this.bucket)) throw new Error('Invalid Supabase asset bucket');
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
    this.budget = options.budget ?? new ExternalFetchBudget();
  }

  private url(key?: string): string { return `${this.origin}/storage/v1/object/${encodeURIComponent(this.bucket)}${key === undefined ? '' : `/${encodedKey(key)}`}`; }

  private headers(extra: Record<string, string> = {}): Headers {
    return new Headers({ apikey: this.options.key, Authorization: `Bearer ${this.options.key}`, ...extra });
  }

  private async request(kind: AssetKind | 'other', input: string, init: RequestInit): Promise<Response> {
    this.budget.take(kind);
    return this.fetcher(input, init);
  }

  private async metadata(key: string, response: Response): Promise<AssetMetadata> {
    const contentRange = parseContentRange(response.headers.get('content-range'));
    const size = contentRange?.size ?? parseSize(response.headers.get('content-length')) ?? parseSize(response.headers.get('x-asset-store-size')) ?? 0;
    return metadataFor(key, {
      etag: normalizeEtag(response.headers.get('etag')) ?? etagForKey(key),
      size,
      contentType: response.headers.get('content-type') ?? contentTypeForKey(key),
      cacheControl: response.headers.get('cache-control') ?? '',
      ...(response.headers.get('last-modified') ? { lastModified: response.headers.get('last-modified')! } : {}),
    });
  }

  async put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void> {
    validateKey(key);
    const options = normalizePutOptions(key, opts);
    const headers = this.headers({ 'Content-Type': options.contentType, 'Cache-Control': options.cacheControl, 'x-upsert': 'true' });
    const value = body instanceof ArrayBuffer ? body : (await bytesOf(body)).buffer;
    const response = await this.request('other', this.url(key), { method: 'POST', headers, body: value });
    if (!response.ok) throw new Error(`Supabase asset upload failed (${response.status})`);
    await response.body?.cancel().catch(() => undefined);
  }

  async get(key: string, input?: AssetGetOptions, extra?: AssetReadOptions): Promise<AssetGetResult | null> {
    validateKey(key);
    const { range, conditions } = readOptions(input, extra);
    const headers = this.headers({ ...(range ? { Range: rangeHeader(range) } : {}), ...conditionHeaders(conditions) });
    const response = await this.request(assetKind(key), this.url(key), { method: 'GET', headers });
    if (response.status === 404) { await response.body?.cancel().catch(() => undefined); return null; }
    if (response.status === 416) {
      const size = Number(/^bytes\s+\*\/(\d+)$/i.exec(response.headers.get('content-range') ?? '')?.[1] ?? 0);
      await response.body?.cancel().catch(() => undefined);
      throw new AssetRangeNotSatisfiable(Number.isSafeInteger(size) ? size : 0);
    }
    if (response.status === 412) { await response.body?.cancel().catch(() => undefined); throw new AssetPreconditionFailed(); }
    if (response.status === 304) return { ...(await this.metadata(key, response)), status: 304, body: null };
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new Error(`Supabase asset read failed (${response.status})`); }
    let metadata = await this.metadata(key, response);
    if (conditionalStatus(metadata, conditions) === 304) { await response.body?.cancel().catch(() => undefined); return { ...metadata, status: 304, body: null }; }
    const contentRange = parseContentRange(response.headers.get('content-range'));
    if (response.status === 206) {
      if (!contentRange) { await response.body?.cancel().catch(() => undefined); throw new Error('Supabase returned 206 without a valid Content-Range'); }
      if (range && (contentRange.offset !== range.offset || (range.length !== undefined && contentRange.length > range.length))) { await response.body?.cancel().catch(() => undefined); throw new Error('Supabase returned an unexpected asset range'); }
      const body = response.body ?? bodyOf(new Uint8Array());
      return { ...metadata, status: 206, range: { offset: contentRange.offset, length: contentRange.length }, body };
    }
    if (metadata.size === 0 && response.body && response.headers.get('content-length') === null) {
      const bytes = await response.arrayBuffer();
      metadata = { ...metadata, size: bytes.byteLength };
      if (range && rangeApplies(metadata, conditions)) resolveRange(metadata.size, range);
      return { ...metadata, status: 200, body: bodyOf(new Uint8Array(bytes)) };
    }
    if (range && response.status === 200 && metadata.size > 0 && rangeApplies(metadata, conditions)) {
      resolveRange(metadata.size, range);
      // An origin may ignore Range. Returning 200 preserves HTTP semantics and is safe to cache as full.
    }
    return { ...metadata, status: 200, body: response.body ?? bodyOf(new Uint8Array()) };
  }

  async head(key: string, conditions: AssetReadOptions = {}): Promise<AssetMetadata | null> {
    validateKey(key);
    const response = await this.request(assetKind(key), this.url(key), { method: 'HEAD', headers: this.headers(conditionHeaders(conditions)) });
    if (response.status === 404) return null;
    if (response.status === 412) throw new AssetPreconditionFailed();
    if (response.status !== 304 && !response.ok) throw new Error(`Supabase asset HEAD failed (${response.status})`);
    const metadata = await this.metadata(key, response);
    const status = response.status === 304 ? 304 : conditionalStatus(metadata, conditions);
    await response.body?.cancel().catch(() => undefined);
    return { ...metadata, ...(status ? { status } : {}) };
  }

  private async list(prefix: string): Promise<StorageListEntry[]> {
    const entries: StorageListEntry[] = [];
    const seen = new Set<string>();
    for (let offset = 0; ; offset += 100) {
      const response = await this.request('other', `${this.origin}/storage/v1/object/list/${encodeURIComponent(this.bucket)}`, { method: 'POST', headers: this.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: 'name', order: 'asc' } }) });
      if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new Error(`Supabase asset listing failed (${response.status})`); }
      const page = await response.json() as StorageListEntry[];
      if (!Array.isArray(page)) throw new Error('Invalid Supabase asset listing response');
      let fresh = 0;
      for (const entry of page) { if (!entry?.name || seen.has(entry.name)) continue; seen.add(entry.name); entries.push(entry); fresh++; }
      if (page.length < 100 || fresh === 0) break;
    }
    return entries;
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = validatePrefix(prefix).slice(0, -1);
    const keys: string[] = [];
    const folders = [normalized];
    const visited = new Set<string>();
    while (folders.length) {
      const folder = folders.shift()!;
      if (visited.has(folder)) continue; visited.add(folder);
      for (const entry of await this.list(folder)) {
        if (isFolder(entry)) folders.push(`${folder}/${entry.name}`);
        else keys.push(`${folder}/${entry.name}`);
      }
    }
    for (let index = 0; index < keys.length; index += 100) {
      const response = await this.request('other', this.url(), { method: 'DELETE', headers: this.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: keys.slice(index, index + 100) }) });
      if (!response.ok) throw new Error(`Supabase asset deletion failed (${response.status})`);
      await response.body?.cancel().catch(() => undefined);
    }
  }
}
