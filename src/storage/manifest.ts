import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { MAX_PUBLISHED_FILE_BYTES, MAX_PUBLISHED_FILES, SUPABASE_LIST_CAP, assetKind, filenameHash, sha256 } from './utils';

export { MAX_PUBLISHED_FILES, SUPABASE_LIST_CAP } from './utils';

export const MAX_ENTRY_ASSETS = 40;
export const MAX_EXTERNAL_FETCHES = 50;
export const RESERVED_EXTERNAL_FETCHES = 10;
export const MAX_HTML_BYTES = 64 * 1024;
export const MAX_INLINE_PAYLOAD_BYTES = 1024;

export interface AssetManifestEntry {
  path: string;
  bytes?: Uint8Array | ArrayBuffer;
  body?: Uint8Array | ArrayBuffer;
  size?: number;
  sha256?: string;
  hash?: string;
  contentType?: string;
}

export interface AssetManifest {
  files?: AssetManifestEntry[];
  assets?: AssetManifestEntry[];
  fileCount?: number;
}

export interface AssetManifestOptions {
  entry?: string | null;
  origin?: string;
  maxEntryAssets?: number;
  maxHtmlBytes?: number;
  maxInlinePayloadBytes?: number;
  maxFiles?: number;
  fileCount?: number;
  verifyContentHashes?: boolean;
}

export interface EntryAssetReferences { sameOrigin: string[]; external: string[]; navigation: string[]; count: number }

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

/** Validate declared and actual counts before any file I/O or publishing work. */
export function assetManifestEntries(manifest: AssetManifestEntry[] | AssetManifest, maxFiles = MAX_PUBLISHED_FILES, declaredCount?: number): AssetManifestEntry[] {
  const entries = Array.isArray(manifest) ? manifest : manifest?.files ?? manifest?.assets;
  if (!Array.isArray(entries)) throw new AssetManifestError(['Asset manifest must be an array or contain files/assets']);
  const counts = [!Array.isArray(manifest) ? manifest?.fileCount : undefined, declaredCount].filter((count): count is number => count !== undefined);
  for (const count of counts) assertAssetFileCount(count, maxFiles);
  assertAssetFileCount(entries.length, maxFiles);
  for (const count of counts) if (count !== entries.length) throw new AssetManifestError([`file_count ${count} does not match manifest entries (${entries.length})`]);
  return entries;
}

function pathValid(path: string): boolean { return Boolean(path) && !path.startsWith('/') && !path.includes('\\') && !path.includes('\0') && path.split('/').every((part) => part && part !== '.' && part !== '..'); }
function bytes(entry: AssetManifestEntry): Uint8Array | ArrayBuffer | undefined { return entry.bytes ?? entry.body; }
function byteLength(value?: Uint8Array | ArrayBuffer): number | undefined { return value instanceof ArrayBuffer ? value.byteLength : value?.byteLength; }
function text(value?: Uint8Array | ArrayBuffer): string { return value ? new TextDecoder().decode(value instanceof ArrayBuffer ? new Uint8Array(value) : value) : ''; }

/** Insert a SHA-256 token before the final extension; identical bytes retain the same name. */
export async function hashedAssetPath(path: string, value: Uint8Array | ArrayBuffer, length = 12): Promise<string> {
  if (!Number.isSafeInteger(length) || length < 6 || length > 64) throw new Error('Content hash length must be between 6 and 64');
  if (!pathValid(path)) throw new Error(`Invalid published asset path: ${path}`);
  if (assetKind(path) === 'html') throw new Error('HTML routes must not be content-hashed');
  const hash = (await sha256(value)).slice(0, length);
  const slash = path.lastIndexOf('/'); const filename = path.slice(slash + 1); const dot = filename.lastIndexOf('.');
  const existing = filenameHash(path);
  if (existing && /^[a-f\d]{6,64}$/i.test(existing)) {
    const start = filename.lastIndexOf(existing);
    return `${path.slice(0, slash + 1)}${filename.slice(0, start)}${hash}${filename.slice(start + existing.length)}`;
  }
  return dot > 0 ? `${path.slice(0, slash + 1)}${filename.slice(0, dot)}.${hash}${filename.slice(dot)}` : `${path}.${hash}`;
}

export function validateAssetNames(entries: AssetManifestEntry[]): string[] {
  const issues: string[] = []; const seen = new Set<string>();
  for (const entry of entries) {
    if (!pathValid(entry.path)) { issues.push(`invalid path: ${entry.path}`); continue; }
    if (seen.has(entry.path)) issues.push(`duplicate path: ${entry.path}`); seen.add(entry.path);
    if (assetKind(entry.path, entry.contentType) === 'asset' && !filenameHash(entry.path)) issues.push(`unhashed non-HTML asset: ${entry.path}`);
  }
  return issues;
}

function attr(element: DefaultTreeAdapterTypes.Element, name: string): string | undefined { return element.attrs.find((item) => item.name === name)?.value; }
function children(node: DefaultTreeAdapterTypes.Node): DefaultTreeAdapterTypes.Node[] {
  if ('childNodes' in node) return node.childNodes;
  return [];
}
function walk(node: DefaultTreeAdapterTypes.Node, visit: (element: DefaultTreeAdapterTypes.Element) => void): void {
  if ('tagName' in node) visit(node);
  if ('content' in node) walk(node.content, visit);
  for (const child of children(node)) walk(child, visit);
}
function nodeText(node: DefaultTreeAdapterTypes.Node): string {
  if ('value' in node) return node.value;
  return children(node).map(nodeText).join('');
}

function srcset(value: string): string[] {
  const result: string[] = []; let index = 0;
  while (index < value.length) {
    while (index < value.length && /[\s,]/.test(value[index])) index++;
    const start = index;
    while (index < value.length && !/\s/.test(value[index])) index++;
    let url = value.slice(start, index);
    if (url.endsWith(',')) { url = url.replace(/,+$/, ''); if (url) result.push(url); continue; }
    if (url) result.push(url);
    let parentheses = 0;
    while (index < value.length) { const char = value[index++]; if (char === '(') parentheses++; else if (char === ')') parentheses--; else if (char === ',' && parentheses === 0) break; }
  }
  return result;
}

function cssUrls(value: string): string[] {
  return [...value.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)/gi)].map((match) => match[1] ?? match[2] ?? match[3]);
}

const ASSET_LINK_RELS = new Set(['stylesheet', 'modulepreload', 'preload', 'prefetch', 'icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon', 'manifest', 'image_src']);

/** Parse actual HTML, resolve against the entry URL, and deduplicate asset URLs (not navigation). */
export function entryAssetReferences(html: string, origin = 'https://tenant.example', entry = 'index.html'): EntryAssetReferences {
  const base = new URL(entry.startsWith('/') ? entry : `/${entry}`, origin);
  const sameOrigin = new Set<string>(); const external = new Set<string>(); const navigation = new Set<string>();
  const add = (raw: string | undefined, asset = true) => {
    if (!raw?.trim() || raw.trim().startsWith('#')) return;
    let url: URL;
    try { url = new URL(raw.trim(), base); } catch { return; }
    if (!['http:', 'https:'].includes(url.protocol)) return;
    url.hash = '';
    if (!asset) { navigation.add(url.href); return; }
    if (url.origin === base.origin) sameOrigin.add(url.href); else external.add(url.href);
  };
  const document = parse(html);
  walk(document, (element) => {
    const tag = element.tagName.toLowerCase();
    if (tag === 'script') add(attr(element, 'src'));
    if (tag === 'link') {
      const rel = (attr(element, 'rel') ?? '').toLowerCase().split(/\s+/);
      if (rel.some((item) => ASSET_LINK_RELS.has(item))) {
        if ((rel.includes('preload') || rel.includes('prefetch')) && attr(element, 'as')?.toLowerCase() === 'document') add(attr(element, 'href'), false);
        else add(attr(element, 'href'));
      } else if (rel.includes('canonical') || rel.includes('alternate')) add(attr(element, 'href'), false);
    }
    if (['img', 'source', 'video', 'audio', 'track', 'embed'].includes(tag)) add(attr(element, 'src'));
    if (['img', 'source'].includes(tag)) for (const url of srcset(attr(element, 'srcset') ?? '')) add(url);
    if (tag === 'video') add(attr(element, 'poster'));
    if (tag === 'input' && attr(element, 'type')?.toLowerCase() === 'image') add(attr(element, 'src'));
    if (tag === 'object') add(attr(element, 'data'));
    if (tag === 'image' || tag === 'use') add(attr(element, 'href') ?? attr(element, 'xlink:href'));
    if (tag === 'a' || tag === 'area') add(attr(element, 'href'), false);
    if (tag === 'style') for (const url of cssUrls(nodeText(element))) add(url);
    const style = attr(element, 'style'); if (style) for (const url of cssUrls(style)) add(url);
  });
  return { sameOrigin: [...sameOrigin], external: [...external], navigation: [...navigation], count: sameOrigin.size };
}

function inlineIssues(html: string, limit: number): string[] {
  const issues: string[] = []; const document = parse(html);
  walk(document, (element) => {
    const tag = element.tagName.toLowerCase();
    if (tag === 'script') {
      const type = (attr(element, 'type') ?? '').toLowerCase();
      const code = nodeText(element).trim();
      if (attr(element, 'src') || type.startsWith('application/json') || type === 'application/ld+json' || type === 'importmap') return;
      if (new TextEncoder().encode(code).byteLength > limit || /sourceMappingURL|webpackChunk|__vite__mapDeps/i.test(code)) issues.push('inline bundled JavaScript payload');
    }
    if (tag === 'svg') issues.push('inline bundled image payload');
    if (tag === 'style' && new TextEncoder().encode(nodeText(element).trim()).byteLength > limit) issues.push('inline bundled CSS payload');
    const style = attr(element, 'style'); if (style && new TextEncoder().encode(style).byteLength > limit) issues.push('inline bundled CSS payload');
    for (const item of element.attrs) if (/data:(?:image|font|audio|video|application\/javascript|text\/javascript|text\/css)[;/]/i.test(item.value)) issues.push(`inline bundled asset payload in ${tag} ${item.name}`);
    if (tag === 'style' && /data:(?:image|font|audio|video|application\/javascript|text\/javascript|text\/css)[;/]/i.test(nodeText(element))) issues.push('inline bundled asset payload in style');
  });
  return [...new Set(issues)];
}

/** Hard publishing gate. Unreferenced assets are checked too; HTML is the only naming exception. */
export async function validateAssetManifest(manifest: AssetManifestEntry[] | AssetManifest, options: AssetManifestOptions = {}): Promise<{ references: EntryAssetReferences | null; issues: string[] }> {
  const entries = assetManifestEntries(manifest, options.maxFiles, options.fileCount);
  const issues = validateAssetNames(entries);
  const verify = options.verifyContentHashes ?? true;
  for (const entry of entries) {
    const value = bytes(entry); const size = byteLength(value) ?? entry.size;
    if (assetKind(entry.path, entry.contentType) === 'html') {
      if (size !== undefined && size > (options.maxHtmlBytes ?? MAX_HTML_BYTES)) issues.push(`HTML shell exceeds ${options.maxHtmlBytes ?? MAX_HTML_BYTES} bytes: ${entry.path}`);
      if (value) issues.push(...inlineIssues(text(value), options.maxInlinePayloadBytes ?? MAX_INLINE_PAYLOAD_BYTES).map((issue) => `${entry.path}: ${issue}`));
      continue;
    }
    if (size !== undefined && size > MAX_PUBLISHED_FILE_BYTES) issues.push(`asset exceeds 5 MiB: ${entry.path}`);
    const token = filenameHash(entry.path);
    if (!token) continue;
    if (entry.hash && entry.hash !== token && !(/^[a-f\d]{64}$/i.test(entry.hash) && entry.hash.toLowerCase().startsWith(token.toLowerCase()))) issues.push(`manifest hash does not match filename: ${entry.path}`);
    if (entry.sha256 && !/^[a-f\d]{64}$/i.test(entry.sha256)) issues.push(`invalid manifest SHA-256: ${entry.path}`);
    if (verify && entry.sha256 && /^[a-f\d]{6,64}$/i.test(token) && !entry.sha256.toLowerCase().startsWith(token.toLowerCase())) issues.push(`manifest SHA-256 does not match filename: ${entry.path}`);
    if (verify && value) {
      const digest = await sha256(value);
      if (entry.sha256 && entry.sha256.toLowerCase() !== digest) issues.push(`SHA-256 mismatch: ${entry.path}`);
      if (/^[a-f\d]{6,64}$/i.test(token) && !digest.startsWith(token.toLowerCase())) issues.push(`filename hash does not match bytes: ${entry.path}`);
      if (!/^[a-f\d]{6,64}$/i.test(token) && (!entry.hash || entry.hash !== token || !entry.sha256)) issues.push(`non-SHA filename token needs a matching manifest hash and SHA-256: ${entry.path}`);
    }
  }
  let references: EntryAssetReferences | null = null;
  const entry = options.entry === null ? null : options.entry ?? 'index.html';
  const html = entry ? entries.find((item) => item.path === entry) : undefined;
  if (html && entry) {
    const value = bytes(html);
    if (!value) issues.push(`entry HTML body is required: ${entry}`);
    else {
      references = entryAssetReferences(text(value), options.origin, entry);
      if (references.count > (options.maxEntryAssets ?? MAX_ENTRY_ASSETS)) issues.push(`entry HTML references ${references.count} same-origin assets (maximum ${options.maxEntryAssets ?? MAX_ENTRY_ASSETS})`);
    }
  } else if (entry) issues.push(`entry HTML is missing: ${entry}`);
  if (issues.length) throw new AssetManifestError(issues);
  return { references, issues };
}

export function assertExternalFetchBudget(assetFetches: number, otherFetches = 0): void {
  if (!Number.isSafeInteger(assetFetches) || !Number.isSafeInteger(otherFetches) || assetFetches < 0 || otherFetches < 0) throw new Error('Invalid external fetch counts');
  if (assetFetches > MAX_EXTERNAL_FETCHES - RESERVED_EXTERNAL_FETCHES || assetFetches + otherFetches > MAX_EXTERNAL_FETCHES) throw new AssetManifestError(['external fetch fan-out exceeds 50 total / 40 asset calls (10 reserved)']);
}
