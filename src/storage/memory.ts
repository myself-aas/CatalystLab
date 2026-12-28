import type { AssetBody, AssetCache, AssetEgress, AssetEgressLease, AssetGetOptions, AssetGetResult, AssetKind, AssetMetadata, AssetPutOptions, AssetReadOptions, AssetStore } from './types';
import { bodyOf, bytesOf, conditionalStatus, countedAssetObjects, metadataFor, normalizePutOptions, rangeApplies, readOptions, resolveRange, sha256, validateKey, validatePrefix } from './utils';

interface MemoryEntry { bytes: Uint8Array<ArrayBuffer>; metadata: AssetMetadata }

/** In-memory backend for downstream tests; it never imports or contacts Supabase/R2. */
export class MemoryAssetStore implements AssetStore {
  private readonly entries = new Map<string, MemoryEntry>();

  async put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void> {
    key = validateKey(key);
    const bytes = await bytesOf(body);
    const options = normalizePutOptions(key, opts);
    const etag = `"${await sha256(bytes)}"`;
    this.entries.set(key, { bytes, metadata: metadataFor(key, { etag, size: bytes.byteLength, contentType: options.contentType, cacheControl: options.cacheControl, lastModified: options.lastModified }) });
  }

  async get(key: string, input?: AssetGetOptions, extra?: AssetReadOptions): Promise<AssetGetResult | null> {
    key = validateKey(key);
    const entry = this.entries.get(key);
    if (!entry) return null;
    const { range, conditions } = readOptions(input, extra);
    if (conditionalStatus(entry.metadata, conditions) === 304) return { ...entry.metadata, status: 304, body: null };
    const selected = rangeApplies(entry.metadata, conditions) ? resolveRange(entry.metadata.size, range) : undefined;
    if (!selected) return { ...entry.metadata, body: bodyOf(entry.bytes), status: 200 } satisfies AssetBody;
    return { ...entry.metadata, body: bodyOf(entry.bytes.slice(selected.offset, selected.offset + selected.length)), status: 206, range: selected };
  }

  async head(key: string, conditions: AssetReadOptions = {}): Promise<AssetMetadata | null> {
    key = validateKey(key);
    const entry = this.entries.get(key);
    if (!entry) return null;
    const status = conditionalStatus(entry.metadata, conditions);
    return { ...entry.metadata, ...(status ? { status } : {}) };
  }

  async countObjects(prefix: string, expectedPaths?: readonly string[]): Promise<number> {
    return countedAssetObjects(prefix, this.entries.keys(), expectedPaths);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const normalized = validatePrefix(prefix);
    for (const key of this.entries.keys()) if (key.startsWith(normalized)) this.entries.delete(key);
  }
}

/** Small Cache API fake; clones responses just like the real Cache API. */
export class MemoryAssetCache implements AssetCache {
  private readonly entries = new Map<string, Response>();

  async match(request: string): Promise<Response | undefined> { return this.entries.get(request)?.clone(); }
  async put(request: string, response: Response): Promise<void> { this.entries.set(request, response.clone()); }
  async delete(request: string): Promise<boolean> { return this.entries.delete(request); }
  clear(): void { this.entries.clear(); }
}

export interface MemoryEgressUsage { originMisses: number; egressBytes: number; htmlOriginMisses: number; htmlEgressBytes: number }

/** Test meter with the same admission/finish contract as D1; never contacts a provider. */
export class MemoryAssetEgress implements AssetEgress {
  private readonly usage = new Map<string, MemoryEgressUsage>();
  constructor(private readonly caps: { maxOriginMisses?: number; maxEgressBytes?: number } = {}) {}

  snapshot(appId: string): MemoryEgressUsage { return { ...(this.usage.get(appId) ?? { originMisses: 0, egressBytes: 0, htmlOriginMisses: 0, htmlEgressBytes: 0 }) }; }

  async begin(appId: string, kind: AssetKind, requestedBytes?: number): Promise<AssetEgressLease | null> {
    const row = this.usage.get(appId) ?? { originMisses: 0, egressBytes: 0, htmlOriginMisses: 0, htmlEgressBytes: 0 };
    const misses = row.originMisses + row.htmlOriginMisses; const bytes = row.egressBytes + row.htmlEgressBytes;
    if ((this.caps.maxOriginMisses !== undefined && misses >= this.caps.maxOriginMisses) || (this.caps.maxEgressBytes !== undefined && (bytes >= this.caps.maxEgressBytes || (requestedBytes !== undefined && requestedBytes > this.caps.maxEgressBytes - bytes)))) return null;
    if (kind === 'html') row.htmlOriginMisses++; else row.originMisses++;
    this.usage.set(appId, row);
    const remainingBytes = this.caps.maxEgressBytes === undefined ? Infinity : Math.max(0, this.caps.maxEgressBytes - bytes);
    let finished = false;
    return {
      remainingBytes,
      finish: async (transferred: number) => {
        if (finished) return; finished = true;
        if (!Number.isSafeInteger(transferred) || transferred < 0) throw new Error('Invalid transferred byte count');
        if (kind === 'html') row.htmlEgressBytes += transferred; else row.egressBytes += transferred;
      },
    };
  }
}

/** R2 egress and native-binding external-fetch accounting are explicitly not applicable. */
export const NOOP_ASSET_EGRESS: AssetEgress = {
  async begin(): Promise<AssetEgressLease> { return { remainingBytes: Infinity, async finish() {} }; },
};
