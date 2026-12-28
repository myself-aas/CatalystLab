import { CachedAssetStore, type CachedAssetStoreOptions } from './cache';
import { D1AssetEgress, type D1Binding } from './egress';
import { MemoryAssetEgress, MemoryAssetStore, NOOP_ASSET_EGRESS } from './memory';
import { R2AssetStore, type R2Binding } from './r2';
import { ExternalFetchBudget, SupabaseAssetStore, type AssetDeleteQueue, type AssetDeleteQueueMessage, type SupabaseAssetOptions } from './supabase';
import type { AssetCache, AssetEgress, AssetFetch, AssetStore, AssetTelemetry } from './types';

export type { AssetBody, AssetCache, AssetEgress, AssetEgressLease, AssetFetch, AssetGetOptions, AssetGetResult, AssetKind, AssetMetadata, AssetNotModified, AssetPutOptions, AssetRange, AssetReadMetadata, AssetReadOptions, AssetStore, AssetTelemetry, AssetTelemetryEvent } from './types';
export { CachedAssetStore, cacheKey, CACHE_ORIGIN } from './cache';
export { D1AssetEgress, DEFAULT_ASSET_EGRESS_CAPS } from './egress';
export { AssetDeleteBatchError, AssetDeleteContinuationError, AssetDeleteListingError, AssetDeleteQueueError, ExternalFetchBudget, MAX_DELETE_OPERATIONS, isSupabaseServiceRoleKey } from './supabase';
export type { AssetDeleteListMessage, AssetDeleteMessage, AssetDeleteQueue, AssetDeleteQueueMessage } from './supabase';
export { MemoryAssetCache, MemoryAssetEgress, MemoryAssetStore, NOOP_ASSET_EGRESS } from './memory';
export { AssetEgressCapError, AssetPreconditionFailed, AssetRangeNotSatisfiable, AssetSubrequestLimitError, DRAIN_CACHE_MAX, HTML_CACHE_CONTROL, IMMUTABLE_CACHE_CONTROL, MAX_PUBLISHED_FILE_BYTES, MAX_PUBLISHED_FILES, SUPABASE_LIST_CAP, assetCacheControl, assetHeaders, assetKey, assetKind, assetResponse, filenameHash, isHashedAssetKey, sha256 } from './utils';
export { AssetManifestError, MAX_ENTRY_ASSETS, MAX_EXTERNAL_FETCHES, RESERVED_EXTERNAL_FETCHES, assertAssetFileCount, assertExternalFetchBudget, assetManifestEntries, entryAssetReferences, hashedAssetPath, validateAssetManifest, validateAssetNames } from './manifest';
export type { AssetManifest, AssetManifestEntry, AssetManifestOptions } from './manifest';

export interface AssetStoreEnv {
  ASSET_STORE?: string;
  R2_ASSETS?: R2Binding;
  R2_BUCKET?: R2Binding;
  R2?: R2Binding;
  ASSET_BUCKET?: R2Binding;
  BUCKET?: R2Binding;
  ASSETS?: R2Binding;
  DB?: D1Binding;
  SUPABASE_URL?: string;
  SUPABASE_ASSET_PUBLIC_READ?: string | boolean;
  SUPABASE_ASSET_READ_KEY?: string;
  SUPABASE_ASSET_BUCKET?: string;
  SUPABASE_STORAGE_BUCKET?: string;
  ASSET_ORIGIN_MISS_CAP?: string | number;
  ASSET_EGRESS_BYTES_CAP?: string | number;
  ASSET_DELETE_QUEUE?: AssetDeleteQueue;
  DELETE_QUEUE?: AssetDeleteQueue;
  [key: string]: unknown;
}

export interface AssetStoreDependencies {
  cache?: AssetCache;
  egress?: AssetEgress;
  fetch?: AssetFetch;
  r2?: R2Binding;
  db?: D1Binding;
  memory?: AssetStore;
  supabase?: SupabaseAssetOptions;
  budget?: ExternalFetchBudget;
  queue?: AssetDeleteQueue;
  deleteQueue?: AssetDeleteQueue;
  telemetry?: AssetTelemetry;
  maxCacheBytes?: number;
}

function configuredNumber(value: string | number | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('Asset egress caps must be non-negative integers');
  return parsed;
}

function defaultCache(): AssetCache {
  const storage = typeof caches === 'undefined' ? undefined : caches as CacheStorage & { default?: AssetCache };
  if (!storage?.default) throw new Error('AssetStore requires caches.default; inject a cache for local tests');
  return storage.default;
}

function r2Binding(env: AssetStoreEnv, dependencies: AssetStoreDependencies): R2Binding | undefined {
  const binding = dependencies.r2 ?? env.R2_ASSETS ?? env.R2_BUCKET ?? env.R2 ?? env.ASSET_BUCKET ?? env.BUCKET ?? env.ASSETS;
  return binding && typeof binding.get === 'function' && typeof binding.put === 'function' && typeof binding.head === 'function' && typeof binding.list === 'function' && typeof binding.delete === 'function' ? binding : undefined;
}

/** The only production selection point. Every selection is wrapped; raw backends cannot leak. */
export function createAssetStore(env: AssetStoreEnv, dependencies: AssetStoreDependencies = {}): CachedAssetStore {
  const selection = (env.ASSET_STORE ?? 'supabase').trim().toLowerCase();
  const cache = dependencies.cache ?? defaultCache();
  const common = { cache, telemetry: dependencies.telemetry, maxCacheBytes: dependencies.maxCacheBytes };
  if (selection === 'r2') {
    const bucket = r2Binding(env, dependencies);
    if (!bucket) throw new Error('ASSET_STORE=r2 requires an R2 asset bucket binding');
    return new CachedAssetStore(new R2AssetStore(bucket), { ...common, egress: NOOP_ASSET_EGRESS });
  }
  if (selection === 'memory') {
    return new CachedAssetStore(dependencies.memory ?? new MemoryAssetStore(), { ...common, egress: dependencies.egress ?? new MemoryAssetEgress() });
  }
  if (selection !== 'supabase') throw new Error(`Unsupported ASSET_STORE: ${selection}`);
  const configuredPublic = env.SUPABASE_ASSET_PUBLIC_READ;
  const publicRead = configuredPublic === undefined || configuredPublic === '' ? !env.SUPABASE_ASSET_READ_KEY : configuredPublic === true || String(configuredPublic).toLowerCase() === 'true';
  const config = dependencies.supabase ?? {
    url: env.SUPABASE_URL ?? '',
    publicRead,
    readKey: env.SUPABASE_ASSET_READ_KEY,
    bucket: env.SUPABASE_ASSET_BUCKET ?? env.SUPABASE_STORAGE_BUCKET,
    fetch: dependencies.fetch,
    budget: dependencies.budget,
    queue: dependencies.queue ?? dependencies.deleteQueue ?? env.ASSET_DELETE_QUEUE ?? env.DELETE_QUEUE,
  };
  if (!config.url) throw new Error('ASSET_STORE=supabase requires SUPABASE_URL');
  const db = dependencies.db ?? env.DB;
  const egress = dependencies.egress ?? (db ? new D1AssetEgress(db, { maxOriginMisses: configuredNumber(env.ASSET_ORIGIN_MISS_CAP), maxEgressBytes: configuredNumber(env.ASSET_EGRESS_BYTES_CAP) }) : undefined);
  if (!egress) throw new Error('ASSET_STORE=supabase requires D1 egress metering (or an injected test meter)');
  return new CachedAssetStore(new SupabaseAssetStore({ ...config, fetch: config.fetch ?? dependencies.fetch, budget: config.budget ?? dependencies.budget, queue: config.queue ?? config.deleteQueue ?? dependencies.queue ?? dependencies.deleteQueue ?? env.ASSET_DELETE_QUEUE ?? env.DELETE_QUEUE }), { ...common, egress });
}

export function cachedAssetStore(inner: AssetStore, options: CachedAssetStoreOptions): CachedAssetStore { return new CachedAssetStore(inner, options); }

/** Future Queue consumer seam; no cloud binding is activated by Phase 3. */
export async function processAssetDeleteMessage(store: AssetStore, message: AssetDeleteQueueMessage): Promise<void> {
  const inner = store instanceof CachedAssetStore ? store.inner : store;
  if (!(inner instanceof SupabaseAssetStore)) throw new Error('Asset deletion queue messages require the Supabase backend');
  await inner.processDeleteMessage(message);
}
