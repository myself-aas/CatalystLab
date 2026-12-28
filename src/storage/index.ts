import { CachedAssetStore } from './cache';
import { SupabaseAssetStore, type AssetDeleteQueueMessage } from './supabase';
import type { AssetStore } from './types';

export type { AssetBody, AssetCache, AssetEgress, AssetEgressLease, AssetFetch, AssetGetOptions, AssetGetResult, AssetKind, AssetMetadata, AssetNotModified, AssetPutOptions, AssetRange, AssetReadMetadata, AssetReadOptions, AssetStore, AssetTelemetry, AssetTelemetryEvent } from './types';
export { CachedAssetStore, cacheKey, CACHE_ORIGIN } from './cache';
export { D1AssetEgress, DEFAULT_ASSET_EGRESS_CAPS } from './egress';
export { AssetDeleteBatchError, AssetDeleteContinuationError, AssetDeleteListingError, AssetDeleteQueueError, ExternalFetchBudget, MAX_DELETE_OPERATIONS, isSupabaseServiceRoleKey } from './supabase';
export type { AssetDeleteListMessage, AssetDeleteMessage, AssetDeleteQueue, AssetDeleteQueueMessage } from './supabase';
export { MemoryAssetCache, MemoryAssetEgress, MemoryAssetStore, NOOP_ASSET_EGRESS } from './memory';
export { AssetEgressCapError, AssetObjectMismatchError, AssetPreconditionFailed, AssetRangeNotSatisfiable, AssetSubrequestLimitError, DRAIN_CACHE_MAX, HTML_CACHE_CONTROL, HTML_STORE_CONTROL, HTML_TTL_SECONDS, NO_CACHE_CONTROL, IMMUTABLE_CACHE_CONTROL, MAX_PUBLISHED_FILE_BYTES, MAX_PUBLISHED_FILES, SUPABASE_LIST_CAP, assetCacheControl, assetHeaders, assetKey, assetKind, assetResponse, filenameHash, isHashedAssetKey, sha256 } from './utils';
export { AssetManifestError, MAX_ENTRY_ASSETS, MAX_EXTERNAL_FETCHES, RESERVED_EXTERNAL_FETCHES, assertAssetFileCount, assertExternalFetchBudget, assetManifestEntries, entryAssetReferences, hashedAssetPath, validateAssetManifest, validateAssetNames } from './manifest';
export type { AssetManifest, AssetManifestEntry, AssetManifestOptions } from './manifest';

export { cachedAssetStore, createAssetStore } from './factory';
export type { AssetStoreDependencies, AssetStoreEnv } from './factory';

/** Future Queue consumer seam; no cloud binding is activated by Phase 3. */
export async function processAssetDeleteMessage(store: AssetStore, message: AssetDeleteQueueMessage): Promise<void> {
  const inner = store instanceof CachedAssetStore ? store.inner : store;
  if (!(inner instanceof SupabaseAssetStore)) throw new Error('Asset deletion queue messages require the Supabase backend');
  await inner.processDeleteMessage(message);
}
