import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { gunzipSync, unzipSync, type UnzipFileInfo } from 'fflate';
import { assertAssetFileCount, validateAssetManifest } from '../../../src/storage/manifest';
import { MAX_PUBLISHED_FILE_BYTES, MAX_PUBLISHED_FILES, SUPABASE_LIST_CAP, assetKind, contentTypeForKey, filenameHash } from '../../../src/storage/utils';
import { publishEntry, publishPath, validatePublishFile, type PublishFile, type PublishManifest } from '../../../src/storage/publishManifest';

export interface CollectedFile { path: string; bytes: Uint8Array<ArrayBuffer> }
export interface BuildManifestOptions { entry?: string; precompressDir?: string }
export interface BuiltManifest { manifest: PublishManifest; files: CollectedFile[]; compression: Record<string, { gzip?: number; brotli?: number }> }

function archivePath(name: string, directory = false): string | null {
  let normalized = name.replace(/^\.\//, '');
  if (directory && normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return publishPath(normalized);
}

function checkCount(count: number): void { assertAssetFileCount(count, MAX_PUBLISHED_FILES); }
function checkSize(name: string, size: number): void {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error(`Invalid file size: ${name}`);
  if (size > MAX_PUBLISHED_FILE_BYTES) throw new Error(`asset exceeds 5 MiB: ${name}`);
}

async function directoryFiles(root: string): Promise<CollectedFile[]> {
  const paths: string[] = [];
  async function walk(directory: string, prefix = ''): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      const stat = await lstat(absolute);
      if (stat.isSymbolicLink()) throw new Error(`Symlink is not allowed: ${relative}`);
      if (stat.isDirectory()) { await walk(absolute, relative); continue; }
      if (!stat.isFile()) throw new Error(`Unsupported file type: ${relative}`);
      if (!publishPath(relative)) throw new Error(`Invalid published asset path: ${relative}`);
      paths.push(relative);
      if (paths.length > SUPABASE_LIST_CAP) checkCount(paths.length);
    }
  }
  await walk(root); checkCount(paths.length);
  const files: CollectedFile[] = [];
  for (const relative of paths.sort()) {
    const absolute = path.join(root, ...relative.split('/'));
    const stat = await lstat(absolute); if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`Symlink or unsupported file: ${relative}`);
    checkSize(relative, stat.size);
    const bytes = await readFile(absolute); checkSize(relative, bytes.byteLength);
    files.push({ path: relative, bytes: new Uint8Array(bytes) });
  }
  return files;
}

function zipFiles(bytes: Uint8Array): CollectedFile[] {
  const names = new Set<string>(); let count = 0;
  const inspect = (file: UnzipFileInfo): boolean => {
    const mode = (file.attrs >>> 16) & 0o170000;
    if (mode === 0o120000) throw new Error(`Symlink is not allowed: ${file.name}`);
    if (mode && mode !== 0o100000 && mode !== 0o040000) throw new Error(`Unsupported archive file type: ${file.name}`);
    if (file.name.endsWith('/') || mode === 0o040000) { if (!archivePath(file.name, true)) throw new Error(`Invalid published asset path: ${file.name}`); return false; }
    const name = archivePath(file.name); if (!name) throw new Error(`Invalid published asset path: ${file.name}`);
    if (names.has(name)) throw new Error(`duplicate path: ${name}`); names.add(name);
    checkSize(name, file.originalSize); count++; if (count > SUPABASE_LIST_CAP) checkCount(count);
    return false;
  };
  unzipSync(bytes, { filter: inspect }); checkCount(count);
  const extracted = unzipSync(bytes, { filter: (file) => !file.name.endsWith('/') && ((file.attrs >>> 16) & 0o170000) !== 0o040000 });
  const files: CollectedFile[] = [];
  for (const [raw, value] of Object.entries(extracted)) {
    const name = archivePath(raw); if (!name) throw new Error(`Invalid published asset path: ${raw}`);
    checkSize(name, value.byteLength); files.push({ path: name, bytes: value });
  }
  return files.sort((a, b) => a.path < b.path ? -1 : 1);
}

function field(bytes: Uint8Array, start: number, length: number): string { return new TextDecoder().decode(bytes.subarray(start, start + length)).split('\0', 1)[0]; }
function octal(bytes: Uint8Array, start: number, length: number): number {
  const raw = field(bytes, start, length).trim(); if (!raw) return 0; if (!/^[0-7]+$/.test(raw)) throw new Error('Invalid tar numeric field'); return Number.parseInt(raw, 8);
}
function checksum(header: Uint8Array): boolean {
  const expected = octal(header, 148, 8); let sum = 0;
  for (let index = 0; index < 512; index++) sum += index >= 148 && index < 156 ? 32 : header[index];
  return sum === expected;
}
function pax(bytes: Uint8Array): Record<string, string> {
  const text = new TextDecoder().decode(bytes); const values: Record<string, string> = {}; let offset = 0;
  while (offset < text.length) {
    const space = text.indexOf(' ', offset); const length = Number(text.slice(offset, space));
    if (space < 0 || !Number.isSafeInteger(length) || length <= 0 || offset + length > text.length) throw new Error('Invalid tar PAX header');
    const record = text.slice(space + 1, offset + length - 1); const equals = record.indexOf('=');
    if (equals < 0) throw new Error('Invalid tar PAX record');
    values[record.slice(0, equals)] = record.slice(equals + 1); offset += length;
  }
  return values;
}

function tarFiles(bytes: Uint8Array): CollectedFile[] {
  const files: CollectedFile[] = []; const seen = new Set<string>(); let offset = 0; let pending: Record<string, string> = {}; const global: Record<string, string> = {};
  while (offset + 512 <= bytes.byteLength) {
    const header = bytes.subarray(offset, offset + 512); offset += 512;
    if (header.every((value) => value === 0)) break;
    if (!checksum(header)) throw new Error('Invalid tar header checksum');
    let name = field(header, 0, 100); const prefix = field(header, 345, 155); if (prefix) name = `${prefix}/${name}`;
    const type = field(header, 156, 1) || '0'; let size = octal(header, 124, 12);
    if (size < 0 || !Number.isSafeInteger(size) || offset + size > bytes.byteLength) throw new Error(`Invalid tar file size: ${name}`);
    const data = bytes.subarray(offset, offset + size); offset += Math.ceil(size / 512) * 512;
    if (type === 'x' || type === 'g') { const values = pax(data); if (type === 'g') Object.assign(global, values); else pending = { ...pending, ...values }; continue; }
    if (type === 'L') { pending.path = new TextDecoder().decode(data).replace(/\0+$/, ''); continue; }
    if (type === 'K') throw new Error(`Hardlink or symlink is not allowed: ${name}`);
    if (type === '1' || type === '2') throw new Error(`Hardlink or symlink is not allowed: ${name}`);
    if (type !== '0' && type !== '5') throw new Error(`Unsupported archive file type: ${name}`);
    const overrides = { ...global, ...pending }; pending = {};
    if (overrides.path) name = overrides.path;
    if (overrides.linkpath) throw new Error(`Hardlink or symlink is not allowed: ${name}`);
    if (overrides.size !== undefined) { const value = Number(overrides.size); if (!/^\d+$/.test(overrides.size) || !Number.isSafeInteger(value) || value !== size) throw new Error(`Invalid tar PAX size: ${name}`); }
    const normalized = archivePath(name, type === '5'); if (!normalized) throw new Error(`Invalid published asset path: ${name}`);
    if (type === '5') continue;
    if (seen.has(normalized)) throw new Error(`duplicate path: ${normalized}`); seen.add(normalized);
    checkSize(normalized, size); if (seen.size > SUPABASE_LIST_CAP) checkCount(seen.size);
    files.push({ path: normalized, bytes: data.slice() });
  }
  checkCount(files.length); return files.sort((a, b) => a.path < b.path ? -1 : 1);
}

export async function collectFiles(source: string): Promise<CollectedFile[]> {
  const stat = await lstat(source);
  if (stat.isSymbolicLink()) throw new Error(`Symlink is not allowed: ${source}`);
  if (stat.isDirectory()) return directoryFiles(source);
  if (!stat.isFile()) throw new Error(`Unsupported input: ${source}`);
  const bytes = new Uint8Array(await readFile(source));
  if (source.endsWith('.zip')) return zipFiles(bytes);
  if (source.endsWith('.tar.gz') || source.endsWith('.tgz')) return tarFiles(gunzipSync(bytes));
  if (source.endsWith('.tar')) return tarFiles(bytes);
  throw new Error('Input must be a directory, .zip, .tar, .tar.gz or .tgz.');
}

function compressible(type: string): boolean { return /^(?:text\/|application\/(?:javascript|json|xml|wasm)|image\/svg\+xml)/i.test(type); }

export async function buildManifest(source: string, options: BuildManifestOptions = {}): Promise<BuiltManifest> {
  return buildManifestFromFiles(await collectFiles(source), options);
}

/** Builds and validates the manifest for files already in memory. The directory path and the in-process publisher share this. */
export async function buildManifestFromFiles(input: CollectedFile[], options: BuildManifestOptions = {}): Promise<BuiltManifest> {
  const entry = publishEntry(options.entry);
  const files = [...input].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (new Set(files.map((file) => file.path)).size !== files.length) throw new Error('duplicate path in the files to publish');
  checkCount(files.length);
  if (!files.some((file) => file.path === entry)) throw new Error(`entry HTML is missing: ${entry}`);
  const compression: BuiltManifest['compression'] = {};
  const manifestFiles: PublishFile[] = [];
  for (const file of files) {
    const digest = createHash('sha256').update(file.bytes).digest('hex');
    const type = contentTypeForKey(file.path); const token = filenameHash(file.path);
    const entryFile = validatePublishFile({ path: file.path, size: file.bytes.byteLength, sha256: digest, contentType: type, ...(assetKind(file.path) !== 'html' && token ? { hash: token } : {}) });
    manifestFiles.push(entryFile);
    if (compressible(type) && file.bytes.byteLength) {
      const gzip = gzipSync(file.bytes, { level: 6 });
      const brotli = brotliCompressSync(file.bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
      const selected: { gzip?: number; brotli?: number } = {};
      if (gzip.byteLength < file.bytes.byteLength) selected.gzip = gzip.byteLength;
      if (brotli.byteLength < file.bytes.byteLength) selected.brotli = brotli.byteLength;
      if (Object.keys(selected).length) compression[file.path] = selected;
      if (options.precompressDir) {
        const target = path.join(options.precompressDir, ...file.path.split('/')); await mkdir(path.dirname(target), { recursive: true });
        if (selected.gzip !== undefined) await writeFile(`${target}.gz`, gzip);
        if (selected.brotli !== undefined) await writeFile(`${target}.br`, brotli);
      }
    }
  }
  const entryBytes = files.find((file) => file.path === entry)!.bytes;
  await validateAssetManifest(manifestFiles.map((file) => file.path === entry ? { ...file, bytes: entryBytes } : file), { entry });
  return { manifest: { entry, fileCount: files.length, sizeBytes: files.reduce((sum, file) => sum + file.bytes.byteLength, 0), files: manifestFiles }, files, compression };
}
