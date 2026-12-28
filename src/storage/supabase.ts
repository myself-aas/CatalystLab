import type { AssetFetch, AssetGetOptions, AssetGetResult, AssetKind, AssetMetadata, AssetPutOptions, AssetReadOptions, AssetStore } from './types';
import { AssetPreconditionFailed, AssetRangeNotSatisfiable, AssetSubrequestLimitError, DRAIN_CACHE_MAX, SUPABASE_LIST_CAP, assetKind, bodyOf, bytesOf, conditionHeaders, conditionalStatus, contentTypeForKey, countedAssetObjects, etagForKey, metadataFor, normalizeEtag, normalizePutOptions, parseContentRange, parseSize, rangeApplies, rangeHeader, readOptions, resolveRange, sliceBody, storageKey, storagePrefix, validateKey, validatePrefix } from './utils';

export { SUPABASE_LIST_CAP } from './utils';

export interface SupabaseAssetOptions {
  url: string;
  bucket?: string;
  /** Public-read is the default; public GET/HEAD send no Supabase credentials. */
  publicRead?: boolean;
  /** Optional explicitly scoped read credential for a private bucket; never use a service-role key here. */
  readKey?: string;
  /** Explicit control-plane/test write credential; never selected from router environment variables. */
  writeKey?: string;
  /** Deprecated explicit alias for existing callers; public mode is inferred only when no key is supplied. */
  key?: string;
  fetch?: AssetFetch;
  budget?: ExternalFetchBudget;
  queue?: AssetDeleteQueue;
  deleteQueue?: AssetDeleteQueue;
}

export const MAX_DELETE_OPERATIONS = 40;

/** Each delete message performs at most 40 external object requests; listing continuations are separate. */
export interface AssetDeleteMessage { type?: 'asset-delete'; prefix: string; keys: string[] }
export interface AssetDeleteListMessage { type: 'asset-delete-list'; prefix: string; folder: string; offset: number }
export type AssetDeleteQueueMessage = AssetDeleteMessage | AssetDeleteListMessage;
export interface AssetDeleteQueue {
  send?(message: AssetDeleteQueueMessage): Promise<void>;
  sendBatch?(messages: { body: AssetDeleteQueueMessage }[]): Promise<void>;
}

/** Per-invocation budget: 50 external calls total, 10 reserved for HTML/control-plane/other work. */
export class ExternalFetchBudget {
  private assetCalls = 0;
  private otherCalls = 0;
  constructor(readonly limit = 50, readonly reserved = 10) {
    if (!Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(reserved) || reserved < 0 || reserved > limit) throw new Error('Invalid external fetch budget');
  }
  remaining(kind: AssetKind | 'other' | 'delete'): number {
    const total = this.limit - this.assetCalls - this.otherCalls;
    return kind === 'asset' || kind === 'delete' ? Math.max(0, Math.min(total, this.limit - this.reserved - this.assetCalls)) : Math.max(0, total);
  }
  take(kind: AssetKind | 'other' | 'delete'): void {
    if (this.remaining(kind) === 0) throw new AssetSubrequestLimitError();
    if (kind === 'asset' || kind === 'delete') this.assetCalls++; else this.otherCalls++;
  }
  snapshot(): { asset: number; other: number; total: number } { return { asset: this.assetCalls, other: this.otherCalls, total: this.assetCalls + this.otherCalls }; }
}

interface StorageListEntry { name: string; id?: string | null; metadata?: unknown; type?: string }

function chunks<T>(values: T[], size = MAX_DELETE_OPERATIONS): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

function deleteMessages(prefix: string, keys: string[]): AssetDeleteMessage[] {
  return chunks(keys).map((items) => ({ type: 'asset-delete', prefix, keys: items }));
}

export class AssetDeleteContinuationError extends Error {
  readonly status = 429;
  constructor(readonly prefix: string, readonly completedKeys: string[], readonly pendingMessages: AssetDeleteQueueMessage[]) {
    super(`Supabase asset deletion requires continuation for ${prefix}`); this.name = 'AssetDeleteContinuationError';
  }
  get retryMessages(): AssetDeleteQueueMessage[] { return this.pendingMessages; }
}

export class AssetDeleteBatchError extends Error {
  constructor(readonly prefix: string, readonly completedKeys: string[], readonly failedKey: string, readonly pendingKeys: string[], readonly status?: number, readonly cause?: unknown, private readonly continuations: AssetDeleteQueueMessage[] = []) {
    super(`Supabase asset deletion failed for ${failedKey}${status ? ` (${status})` : ''}`); this.name = 'AssetDeleteBatchError';
  }
  get retryMessages(): AssetDeleteQueueMessage[] { return [...deleteMessages(this.prefix, this.pendingKeys), ...this.continuations]; }
}

export class AssetDeleteQueueError extends Error {
  constructor(readonly pendingMessages: AssetDeleteQueueMessage[], cause: unknown) {
    super(`Supabase asset deletion queue failed: ${cause instanceof Error ? cause.message : String(cause)}`); this.name = 'AssetDeleteQueueError';
  }
  get retryMessages(): AssetDeleteQueueMessage[] { return this.pendingMessages; }
}

export class AssetDeleteListingError extends Error {
  constructor(readonly prefix: string, readonly pendingMessages: AssetDeleteQueueMessage[], cause: unknown) {
    super(`Supabase asset listing failed for ${prefix}: ${cause instanceof Error ? cause.message : String(cause)}`); this.name = 'AssetDeleteListingError';
  }
  get retryMessages(): AssetDeleteQueueMessage[] { return this.pendingMessages; }
}

function encodedKey(key: string): string { return key.split('/').map(encodeURIComponent).join('/'); }

function projectUrl(value: string): string {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Invalid Supabase project URL');
  return url.origin;
}

function isFolder(entry: StorageListEntry): boolean { return entry.type === 'folder' || entry.id === null || (entry.id === undefined && entry.metadata === null); }

export function isSupabaseServiceRoleKey(key?: string): boolean {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try { const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }; return payload.role === 'service_role'; } catch { return false; }
}

async function missingObject(response: Response): Promise<boolean> {
  if (response.status === 404) return true;
  if (response.status !== 400) return false;
  try {
    const data = await response.clone().json() as { statusCode?: string | number; status?: string | number; code?: string; error?: string; message?: string };
    const message = String(data.message ?? '').toLowerCase();
    if (message.includes('bucket not found')) return false;
    return String(data.statusCode ?? data.status ?? '') === '404' || ['not_found', 'object_not_found'].includes(String(data.code ?? data.error ?? '').toLowerCase()) || message.includes('object not found') || message === 'not found';
  } catch { return false; }
}

/** Fetch-based backend. The decorator alone decides whether this origin is contacted. */
export class SupabaseAssetStore implements AssetStore {
  private readonly origin: string;
  private readonly bucket: string;
  private readonly fetcher: AssetFetch;
  private readonly budget: ExternalFetchBudget;
  private readonly queue?: AssetDeleteQueue;
  private readonly publicRead: boolean;
  private readonly readKey?: string;
  private readonly writeKey?: string;

  constructor(options: SupabaseAssetOptions) {
    this.origin = projectUrl(options.url);
    const legacy = options.key?.trim() || undefined;
    this.publicRead = options.publicRead ?? !(options.readKey?.trim() || legacy);
    this.readKey = options.readKey?.trim() || (!this.publicRead ? legacy : undefined);
    this.writeKey = options.writeKey?.trim() || legacy;
    if (this.writeKey && isSupabaseServiceRoleKey(this.writeKey)) throw new Error('Supabase service-role keys must not be used for asset writes; provide a storage-scoped key');
    if (this.readKey && isSupabaseServiceRoleKey(this.readKey)) throw new Error('Supabase service-role keys must not be used for asset reads');
    if (!this.publicRead && !this.readKey) throw new Error('Private Supabase asset reads require an explicitly scoped read key');
    this.bucket = options.bucket?.trim() || 'assets';
    if (!/^[A-Za-z0-9_-]+$/.test(this.bucket)) throw new Error('Invalid Supabase asset bucket');
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
    this.budget = options.budget ?? new ExternalFetchBudget();
    this.queue = options.queue ?? options.deleteQueue;
    if (this.queue && !this.queue.send && !this.queue.sendBatch) throw new Error('Supabase asset delete queue must provide send or sendBatch');
  }

  private objectUrl(key?: string, access: 'object' | 'public' = 'object'): string { return `${this.origin}/storage/v1/object/${access === 'public' ? 'public/' : ''}${encodeURIComponent(this.bucket)}${key === undefined ? '' : `/${encodedKey(key)}`}`; }
  private url(key?: string): string { return this.objectUrl(key === undefined ? undefined : storageKey(key)); }
  private readUrl(key: string): string { return this.objectUrl(storageKey(key), this.publicRead ? 'public' : 'object'); }

  private headers(extra: Record<string, string> = {}, key?: string): Headers {
    return new Headers(key ? { apikey: key, Authorization: `Bearer ${key}`, ...extra } : extra);
  }
  private writeHeaders(extra: Record<string, string> = {}): Headers {
    if (!this.writeKey) throw new Error('Supabase asset writes require an explicit storage-scoped write key');
    return this.headers(extra, this.writeKey);
  }

  private async request(kind: AssetKind | 'other' | 'delete', input: string, init: RequestInit): Promise<Response> {
    this.budget.take(kind);
    return this.fetcher(input, init);
  }

  private async metadata(key: string, response: Response): Promise<AssetMetadata> {
    const contentRange = parseContentRange(response.headers.get('content-range'));
    const size = contentRange?.size ?? parseSize(response.headers.get('content-length')) ?? parseSize(response.headers.get('x-asset-store-size')) ?? 0;
    const headerType = response.headers.get('content-type');
    const fallbackType = contentTypeForKey(key);
    const contentType = !headerType || (/^application\/octet-stream(?:\s*;|$)/i.test(headerType) && fallbackType !== 'application/octet-stream') ? fallbackType : headerType;
    return metadataFor(key, {
      etag: normalizeEtag(response.headers.get('etag')) ?? etagForKey(key),
      size,
      contentType,
      cacheControl: response.headers.get('cache-control') ?? '',
      ...(response.headers.get('last-modified') ? { lastModified: response.headers.get('last-modified')! } : {}),
    });
  }

  async put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void> {
    validateKey(key);
    const options = normalizePutOptions(key, opts);
    const headers = this.writeHeaders({ 'Content-Type': options.contentType, 'Cache-Control': options.cacheControl, 'x-upsert': 'true' });
    const value = body instanceof ArrayBuffer ? body : (await bytesOf(body)).buffer;
    const response = await this.request('other', this.url(key), { method: 'POST', headers, body: value });
    if (!response.ok) throw new Error(`Supabase asset upload failed (${response.status})`);
    await response.body?.cancel().catch(() => undefined);
  }

  async get(key: string, input?: AssetGetOptions, extra?: AssetReadOptions): Promise<AssetGetResult | null> {
    validateKey(key);
    const { range, conditions } = readOptions(input, extra);
    const headers = this.headers({ ...(range ? { Range: rangeHeader(range) } : {}), ...conditionHeaders(conditions) }, this.publicRead ? undefined : this.readKey);
    const response = await this.request(assetKind(key), this.readUrl(key), { method: 'GET', headers });
    if (await missingObject(response)) { await response.body?.cancel().catch(() => undefined); return null; }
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
      return { ...metadata, status: 206, range: { offset: contentRange.offset, length: contentRange.length }, transferredBytes: parseSize(response.headers.get('content-length')) ?? contentRange.length, body };
    }
    if (metadata.size === 0 && response.body && response.headers.get('content-length') === null) {
      const bytes = await response.arrayBuffer();
      metadata = { ...metadata, size: bytes.byteLength };
      if (range && rangeApplies(metadata, conditions)) {
        const selected = resolveRange(metadata.size, range);
        return { ...metadata, status: 206, range: selected, transferredBytes: bytes.byteLength, body: sliceBody(bodyOf(new Uint8Array(bytes)), selected) };
      }
      return { ...metadata, status: 200, transferredBytes: bytes.byteLength, body: bodyOf(new Uint8Array(bytes)) };
    }
    if (range && response.status === 200 && rangeApplies(metadata, conditions)) {
      const selected = resolveRange(metadata.size, range);
      // Supabase may ignore Range; slice for callers but retain the full transferred-byte cost.
      return { ...metadata, status: 206, range: selected, transferredBytes: metadata.size, body: sliceBody(response.body ?? bodyOf(new Uint8Array()), selected, metadata.size <= DRAIN_CACHE_MAX) };
    }
    return { ...metadata, status: 200, transferredBytes: metadata.size, body: response.body ?? bodyOf(new Uint8Array()) };
  }

  async head(key: string, conditions: AssetReadOptions = {}): Promise<AssetMetadata | null> {
    validateKey(key);
    const response = await this.request(assetKind(key), this.readUrl(key), { method: 'HEAD', headers: this.headers(conditionHeaders(conditions), this.publicRead ? undefined : this.readKey) });
    if (response.status === 404) return null;
    if (response.status === 412) throw new AssetPreconditionFailed();
    if (response.status === 304) { await response.body?.cancel().catch(() => undefined); return { ...(await this.metadata(key, response)), status: 304, transferredBytes: 0 }; }
    if (response.status === 400 || response.status === 405 || response.status === 501 || (response.ok && parseContentRange(response.headers.get('content-range'))?.size === undefined && parseSize(response.headers.get('content-length')) === undefined && parseSize(response.headers.get('x-asset-store-size')) === undefined)) {
      await response.body?.cancel().catch(() => undefined);
      let fallback: AssetGetResult | null;
      try { fallback = await this.get(key, { offset: 0, length: 1 }, conditions); }
      catch (error) {
        if (error instanceof AssetRangeNotSatisfiable && error.size === 0) return { ...(await this.metadata(key, response)), size: 0, transferredBytes: 0 };
        throw error;
      }
      if (!fallback) return null;
      if (fallback.body === null) return { ...metadataFor(key, { etag: fallback.etag, size: fallback.size, contentType: fallback.contentType, cacheControl: fallback.cacheControl, lastModified: fallback.lastModified }), status: 304, transferredBytes: 0 };
      const bytes = await new Response(fallback.body).arrayBuffer();
      const transferred = fallback.transferredBytes ?? (fallback.status === 206 ? fallback.range?.length ?? bytes.byteLength : bytes.byteLength);
      return { ...metadataFor(key, { etag: fallback.etag, size: fallback.size || bytes.byteLength, contentType: fallback.contentType, cacheControl: fallback.cacheControl, lastModified: fallback.lastModified }), transferredBytes: transferred };
    }
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new Error(`Supabase asset HEAD failed (${response.status})`); }
    const metadata = await this.metadata(key, response);
    const status = conditionalStatus(metadata, conditions);
    await response.body?.cancel().catch(() => undefined);
    return { ...metadata, ...(status ? { status } : {}), transferredBytes: 0 };
  }

  private async listPage(folder: string, offset: number, limit = 100): Promise<StorageListEntry[]> {
    // Keep each request below the provider ceiling; offsets still paginate independently of the manifest limit.
    const response = await this.request('delete', `${this.origin}/storage/v1/object/list/${encodeURIComponent(this.bucket)}`, { method: 'POST', headers: this.writeHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefix: folder, limit: Math.min(limit, SUPABASE_LIST_CAP), offset, sortBy: { column: 'name', order: 'asc' } }) });
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new Error(`Supabase asset listing failed (${response.status})`); }
    const page = await response.json() as StorageListEntry[];
    if (!Array.isArray(page)) throw new Error('Invalid Supabase asset listing response');
    return page;
  }

  private objectKey(key: string): string {
    if (!key || key.startsWith('/') || key.includes('\\') || key.includes('\0') || key.split('/').some((part) => !part || part === '.' || part === '..')) throw new Error(`Invalid Supabase asset object key: ${key}`);
    return key;
  }

  private root(prefix: string): string { return storagePrefix(prefix).slice(0, -1); }

  private checkScope(prefix: string, key: string): string {
    const root = this.root(prefix); const value = this.objectKey(key);
    if (value !== root && !value.startsWith(`${root}/`)) throw new Error(`Supabase deletion key escapes prefix: ${key}`);
    return value;
  }

  private async enqueue(messages: AssetDeleteQueueMessage[]): Promise<void> {
    if (!this.queue || !messages.length) return;
    if (this.queue.sendBatch) {
      for (const [index, group] of chunks(messages).entries()) {
        try { await this.queue.sendBatch(group.map((body) => ({ body }))); }
        catch (error) { throw new AssetDeleteQueueError(messages.slice(index * MAX_DELETE_OPERATIONS), error); }
      }
    } else if (this.queue.send) {
      for (const [index, message] of messages.entries()) {
        try { await this.queue.send(message); }
        catch (error) { throw new AssetDeleteQueueError(messages.slice(index), error); }
      }
    }
  }

  private async plan(prefix: string, initial?: AssetDeleteListMessage): Promise<{ keys: string[]; pending: AssetDeleteListMessage[] }> {
    const root = this.root(prefix);
    const work: AssetDeleteListMessage[] = [initial ?? { type: 'asset-delete-list', prefix, folder: root, offset: 0 }];
    const visited = new Set<string>(); const keys = new Set<string>(); const namesByFolder = new Map<string, Set<string>>();
    let calls = 0;
    while (work.length && calls < MAX_DELETE_OPERATIONS && this.budget.remaining('delete') > 0) {
      const cursor = work.shift()!;
      const marker = `${cursor.folder}:${cursor.offset}`;
      if (visited.has(marker)) continue; visited.add(marker);
      let page: StorageListEntry[];
      try { page = await this.listPage(cursor.folder, cursor.offset); }
      catch (error) { throw new AssetDeleteListingError(prefix, [cursor, ...work, ...deleteMessages(prefix, [...keys])], error); }
      calls++;
      const names = new Set<string>(); const seen = namesByFolder.get(cursor.folder) ?? new Set<string>();
      let fresh = 0;
      for (const entry of page) {
        if (!entry || typeof entry.name !== 'string' || !entry.name) throw new AssetDeleteListingError(prefix, [cursor, ...work, ...deleteMessages(prefix, [...keys])], new Error('Invalid Supabase asset listing entry'));
        if (names.has(entry.name)) continue; names.add(entry.name);
        if (seen.has(entry.name)) continue; seen.add(entry.name); fresh++;
        const key = this.checkScope(prefix, `${cursor.folder}/${entry.name}`);
        if (isFolder(entry)) work.push({ type: 'asset-delete-list', prefix, folder: key, offset: 0 });
        else keys.add(key);
      }
      namesByFolder.set(cursor.folder, seen);
      if (page.length > 0 && fresh === 0 && cursor.offset > 0) throw new AssetDeleteListingError(prefix, [cursor, ...work, ...deleteMessages(prefix, [...keys])], new Error('Supabase asset listing did not advance'));
      if (page.length > 0 && fresh > 0) work.unshift({ type: 'asset-delete-list', prefix, folder: cursor.folder, offset: cursor.offset + page.length });
    }
    return { keys: [...keys], pending: work };
  }

  private async deleteKeys(prefix: string, keys: string[], completed: string[] = [], tail: string[] = []): Promise<void> {
    for (const [index, key] of keys.entries()) {
      this.checkScope(prefix, key);
      let response: Response;
      try { response = await this.request('delete', this.objectUrl(key), { method: 'DELETE', headers: this.writeHeaders() }); }
      catch (error) { throw new AssetDeleteBatchError(prefix, [...completed], key, [...keys.slice(index), ...tail], error instanceof AssetSubrequestLimitError ? error.status : undefined, error); }
      const missing = await missingObject(response);
      await response.body?.cancel().catch(() => undefined);
      if (!missing && !response.ok) throw new AssetDeleteBatchError(prefix, [...completed], key, [...keys.slice(index), ...tail], response.status);
      completed.push(key);
    }
  }

  private async run(prefix: string, initial?: AssetDeleteListMessage): Promise<void> {
    const plan = await this.plan(prefix, initial);
    const messages = [...deleteMessages(prefix, plan.keys), ...plan.pending];
    if (this.queue) { await this.enqueue(messages); return; }
    const available = Math.min(MAX_DELETE_OPERATIONS, this.budget.remaining('delete'));
    const immediate = plan.keys.slice(0, available); const completed: string[] = [];
    try { await this.deleteKeys(prefix, immediate, completed, plan.keys.slice(immediate.length)); }
    catch (error) {
      if (error instanceof AssetDeleteBatchError && plan.pending.length) throw new AssetDeleteBatchError(prefix, error.completedKeys, error.failedKey, error.pendingKeys, error.status, error.cause, plan.pending);
      throw error;
    }
    const remaining = [...deleteMessages(prefix, plan.keys.slice(immediate.length)), ...plan.pending];
    if (remaining.length) throw new AssetDeleteContinuationError(prefix, completed, remaining);
  }

  async countObjects(prefix: string, expectedPaths?: readonly string[]): Promise<number> {
    const normalized = validatePrefix(prefix); const root = this.root(normalized); const keys = new Set<string>();
    const work = [{ folder: root, offset: 0 }]; const seen = new Map<string, Set<string>>(); const visited = new Set<string>();
    while (work.length) {
      const cursor = work.shift()!; const marker = `${cursor.folder}:${cursor.offset}`;
      if (visited.has(marker)) continue; visited.add(marker);
      const page = await this.listPage(cursor.folder, cursor.offset, 1000);
      const names = new Set<string>(); const prior = seen.get(cursor.folder) ?? new Set<string>(); let fresh = 0;
      for (const entry of page) {
        if (!entry || typeof entry.name !== 'string' || !entry.name) throw new Error('Invalid Supabase asset listing entry');
        if (names.has(entry.name)) continue; names.add(entry.name);
        if (prior.has(entry.name)) continue; prior.add(entry.name); fresh++;
        const key = this.checkScope(normalized, `${cursor.folder}/${entry.name}`);
        if (isFolder(entry)) work.push({ folder: key, offset: 0 });
        else keys.add(key);
      }
      seen.set(cursor.folder, prior);
      if (page.length > 0 && fresh === 0 && cursor.offset > 0) throw new Error('Supabase asset listing did not advance');
      if (expectedPaths && keys.size > expectedPaths.length) return keys.size;
      if (page.length > 0 && fresh > 0) work.unshift({ folder: cursor.folder, offset: cursor.offset + page.length });
    }
    return countedAssetObjects(normalized, keys, expectedPaths);
  }

  async deletePrefix(prefix: string): Promise<void> {
    await this.run(validatePrefix(prefix));
  }

  /** Queue consumer seam; retries only failed/unattempted keys, and 404 is an idempotent success. */
  async processDeleteMessage(message: AssetDeleteQueueMessage): Promise<void> {
    const prefix = validatePrefix(message.prefix);
    if ('keys' in message) {
      if (!Array.isArray(message.keys) || message.keys.length > MAX_DELETE_OPERATIONS) throw new Error(`Supabase delete messages must contain at most ${MAX_DELETE_OPERATIONS} keys`);
      if (message.type && message.type !== 'asset-delete') throw new Error('Invalid Supabase asset delete message');
      const keys = [...new Set(message.keys)];
      for (const key of keys) this.checkScope(prefix, key);
      await this.deleteKeys(prefix, keys);
      return;
    }
    if (message.type !== 'asset-delete-list' || !Number.isSafeInteger(message.offset) || message.offset < 0) throw new Error('Invalid Supabase asset listing message');
    const folder = this.checkScope(prefix, message.folder);
    await this.run(prefix, { type: 'asset-delete-list', prefix, folder, offset: message.offset });
  }
}
