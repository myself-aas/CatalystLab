import { MAX_PUBLISHED_FILES, SUPABASE_LIST_CAP } from './utils';

export const MAX_ENTRY_ASSETS = 40;
export const MAX_EXTERNAL_FETCHES = 50;
export const RESERVED_EXTERNAL_FETCHES = 10;
export const MAX_HTML_BYTES = 64 * 1024;
export const MAX_INLINE_PAYLOAD_BYTES = 1024;

export class AssetManifestError extends Error {
  constructor(readonly issues: string[]) { super(`Invalid published asset manifest: ${issues.join('; ')}`); this.name = 'AssetManifestError'; }
}

/** The 1,000-file policy is separate from the hard 1,500-object Supabase list ceiling. */
export function assertAssetFileCount(fileCount: number, maxFiles = MAX_PUBLISHED_FILES): void {
  if (!Number.isSafeInteger(maxFiles) || maxFiles < 0) throw new AssetManifestError(['maximum published file count must be a non-negative safe integer']);
  if (!Number.isSafeInteger(fileCount) || fileCount < 0) throw new AssetManifestError(['file_count must be a non-negative safe integer']);
  if (fileCount >= SUPABASE_LIST_CAP) throw new AssetManifestError([`file_count ${fileCount} >= Supabase list cap ${SUPABASE_LIST_CAP}`]);
  if (fileCount > maxFiles) throw new AssetManifestError([`file_count ${fileCount} exceeds maximum ${maxFiles}`]);
}
