import { AssetManifestError, assertAssetFileCount, MAX_ENTRY_ASSETS } from './limits';
import { MAX_PUBLISHED_FILE_BYTES, MAX_PUBLISHED_FILES, assetKind, contentTypeForKey, filenameHash, sha256 } from './utils';

export const MANIFEST_CHUNK_SIZE = 40;
export const MAX_MANIFEST_BODY_BYTES = 64 * 1024;
export const DAILY_DEPLOY_LIMIT = 5;
export const DAILY_WORKER_REQUEST_BUDGET = 100_000;

export interface PublishFile {
  path: string;
  size: number;
  sha256: string;
  contentType: string;
  hash?: string;
}

export interface PublishManifest {
  entry: string;
  fileCount: number;
  sizeBytes: number;
  files: PublishFile[];
}

export interface PublishVersionInput {
  versionId?: string;
  entry?: string;
  fileCount: number;
  sizeBytes: number;
  files?: unknown;
  chunkIndex?: number;
}

const ID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const SHA = /^[a-f\d]{64}$/i;
const MIME = /^[a-z\d!#$&^_.+-]+\/[a-z\d!#$&^_.+-]+(?:;[^\r\n\u0000-\u001f\u007f]*)?$/i;

export function validVersionId(value: unknown): value is string { return typeof value === 'string' && ID.test(value); }
export function versionId(value: unknown): string | null { return validVersionId(value) ? value.toLowerCase() : null; }
export function validAppId(value: string): boolean { return /^[A-Za-z\d_-]{1,64}$/.test(value); }

/** Reject aliases and traversal before paths reach URL routing or object storage. */
export function publishPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 512 || value.startsWith('/') || /[\\\u0000-\u001f\u007f%?#:]/.test(value)) return null;
  const parts = value.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || part.trim() !== part || part.endsWith('.'))) return null;
  // The __ prefix is reserved for the platform (for example /__forms/). A file there would never be served, so refuse it at upload.
  if (parts[0].startsWith('__')) return null;
  return value;
}

export function publishEntry(value: unknown): string {
  const path = publishPath(value ?? 'index.html');
  if (!path || assetKind(path) !== 'html') throw new AssetManifestError(['entry must be a relative HTML path']);
  return path;
}

export function contentType(value: unknown, path: string): string {
  if (value === undefined) return contentTypeForKey(path);
  if (typeof value !== 'string' || value.length > 128 || !MIME.test(value)) throw new AssetManifestError([`invalid content type: ${path}`]);
  const normalized = value.trim();
  const html = assetKind(path) === 'html';
  if (html && !/^text\/html(?:\s*;|$)/i.test(normalized)) throw new AssetManifestError([`entry/HTML content type must be text/html: ${path}`]);
  if (!html && /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(normalized)) throw new AssetManifestError([`non-HTML path cannot claim an HTML content type: ${path}`]);
  return normalized;
}

function digestBase64(digest: string): string {
  const bytes = Uint8Array.from(digest.match(/../g)!, (pair) => Number.parseInt(pair, 16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function validatePublishFile(value: unknown): PublishFile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AssetManifestError(['each manifest file must be an object']);
  const file = value as Record<string, unknown>;
  if (Object.keys(file).some((key) => !['path', 'size', 'sha256', 'contentType', 'hash'].includes(key))) throw new AssetManifestError(['manifest files accept only path, size, sha256, contentType and hash']);
  const path = publishPath(file.path);
  if (!path) throw new AssetManifestError([`invalid path: ${String(file.path)}`]);
  if (!Number.isSafeInteger(file.size) || (file.size as number) < 0) throw new AssetManifestError([`invalid size: ${path}`]);
  const size = file.size as number;
  if (size > MAX_PUBLISHED_FILE_BYTES) throw new AssetManifestError([`asset exceeds 5 MiB: ${path}`]);
  if (typeof file.sha256 !== 'string' || !SHA.test(file.sha256)) throw new AssetManifestError([`invalid manifest SHA-256: ${path}`]);
  const digest = file.sha256.toLowerCase();
  const type = contentType(file.contentType, path);
  if (assetKind(path) === 'html' && size > 64 * 1024) throw new AssetManifestError([`HTML shell exceeds 65536 bytes: ${path}`]);
  const token = filenameHash(path);
  if (assetKind(path) !== 'html') {
    if (!token) throw new AssetManifestError([`unhashed non-HTML asset: ${path}`]);
    const hex = /^[a-f\d]{6,64}$/i.test(token) && digest.startsWith(token.toLowerCase());
    const base64 = token.length >= 8 && token.length <= 43 && /^[A-Za-z\d_-]+$/.test(token) && digestBase64(digest).startsWith(token);
    if (!hex && !base64) throw new AssetManifestError([`filename hash does not match manifest SHA-256: ${path}`]);
    if (file.hash !== undefined && (typeof file.hash !== 'string' || (file.hash !== token && !(SHA.test(file.hash) && file.hash.toLowerCase() === digest)))) throw new AssetManifestError([`manifest hash does not match filename: ${path}`]);
  } else if (file.hash !== undefined) throw new AssetManifestError([`HTML must not declare a filename hash: ${path}`]);
  return { path, size, sha256: digest, contentType: type, ...(typeof file.hash === 'string' ? { hash: file.hash } : {}) };
}

export function publishChunk(value: unknown): PublishFile[] {
  if (Array.isArray(value) && value.length > MANIFEST_CHUNK_SIZE) assertAssetFileCount(value.length, MAX_PUBLISHED_FILES);
  if (!Array.isArray(value) || !value.length || value.length > MANIFEST_CHUNK_SIZE) throw new AssetManifestError([`manifest chunk must contain 1–${MANIFEST_CHUNK_SIZE} files`]);
  const files = value.map(validatePublishFile); const seen = new Set<string>();
  for (const file of files) {
    if (seen.has(file.path)) throw new AssetManifestError([`duplicate path: ${file.path}`]);
    seen.add(file.path);
  }
  return files;
}

export function publishTotals(fileCount: unknown, sizeBytes: unknown): { fileCount: number; sizeBytes: number } {
  if (typeof fileCount !== 'number') throw new AssetManifestError(['file_count must be a non-negative safe integer']);
  assertAssetFileCount(fileCount, MAX_PUBLISHED_FILES);
  if (fileCount === 0) throw new AssetManifestError(['file_count must include at least one entry HTML file']);
  if (typeof sizeBytes !== 'number' || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > MAX_PUBLISHED_FILES * MAX_PUBLISHED_FILE_BYTES) throw new AssetManifestError(['size_bytes must be a non-negative safe integer within the published file budget']);
  return { fileCount, sizeBytes };
}

export function publishChunkIndex(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= MAX_PUBLISHED_FILES) throw new AssetManifestError(['chunk_index must be a non-negative safe integer below 1000']);
  return value;
}

export async function chunkDigest(files: PublishFile[]): Promise<string> {
  const canonical = files.map(({ path, size, sha256, contentType, hash }) => ({ path, size, sha256, contentType, ...(hash ? { hash } : {}) })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return sha256(new TextEncoder().encode(JSON.stringify(canonical)));
}

export function manifestError(error: unknown): string { return error instanceof AssetManifestError ? error.message : 'Invalid published asset manifest'; }

export function assertEntryReferences(count: number): void {
  if (count > MAX_ENTRY_ASSETS) throw new AssetManifestError([`entry HTML references ${count} same-origin assets (maximum ${MAX_ENTRY_ASSETS})`]);
}
