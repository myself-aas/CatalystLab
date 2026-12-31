import { strFromU8, strToU8, unzipSync, zipSync, type UnzipFileInfo } from 'fflate';
import type { ProjectFramework, WorkspaceProject } from './workspaceTypes';
import type { ProjectFiles } from './workspaceTemplates';
import { validateProjectFiles } from '../lib/projectFileValidation';

const MAX_ARCHIVE_BYTES = 1_000_000;
const MAX_ARCHIVE_ENTRIES = 41; // 40 project files plus the archive manifest.
const MAX_ENTRY_BYTES = 40_000;
const MAX_PROJECT_BYTES = 200_000;
const MAX_IMAGE_BYTES = 24_000;
const ALLOWED_TEXT_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.css', '.html', '.json', '.md', '.txt', '.yaml', '.yml', '.xml', '.svg']);
const IMAGE_TYPES: Record<string, { mime: string; signature: (bytes: Uint8Array) => boolean }> = {
  '.png': { mime: 'image/png', signature: (bytes) => bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a },
  '.jpg': { mime: 'image/jpeg', signature: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  '.jpeg': { mime: 'image/jpeg', signature: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  '.webp': { mime: 'image/webp', signature: (bytes) => bytes.length >= 12 && strFromU8(bytes.subarray(0, 4)) === 'RIFF' && strFromU8(bytes.subarray(8, 12)) === 'WEBP' },
  '.gif': { mime: 'image/gif', signature: (bytes) => bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(strFromU8(bytes.subarray(0, 6))) },
};
const RESERVED_MANIFEST = 'catalystlab.json';

export interface ArchiveEntryMetadata { name: string; size: number; originalSize: number; attrs: number }
export interface ImportedProjectArchive { name: string; framework: ProjectFramework; files: ProjectFiles }

function extensionOf(path: string): string {
  const base = path.split('/').at(-1) ?? '';
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot).toLowerCase();
}

function normalizeArchivePath(path: string): string {
  if (!path || path.length > 180 || path.startsWith('/') || path.includes('\\') || /[\u0000-\u001f\u007f:]/.test(path)) {
    throw new Error('Archive path is invalid.');
  }
  const segments = path.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.startsWith('.'))) {
    throw new Error('Archive path traversal or hidden files are not allowed.');
  }
  return segments.join('/');
}

export function validateArchiveEntries(entries: ArchiveEntryMetadata[]): void {
  if (entries.length === 0 || entries.length > MAX_ARCHIVE_ENTRIES) throw new Error('Archive has too many files or is empty.');
  const seen = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    const path = normalizeArchivePath(entry.name);
    const canonicalPath = path.toLocaleLowerCase('en-US');
    if (seen.has(canonicalPath)) throw new Error('Archive contains duplicate file paths.');
    seen.add(canonicalPath);
    const mode = (entry.attrs >>> 16) & 0o170000;
    if (mode === 0o120000) throw new Error('Archive symbolic links are not allowed.');
    if (mode !== 0 && mode !== 0o100000) throw new Error('Archive contains a non-regular file.');
    if (!Number.isSafeInteger(entry.size) || !Number.isSafeInteger(entry.originalSize) || entry.size < 0 || entry.originalSize < 0 || entry.originalSize > MAX_ENTRY_BYTES) throw new Error('Archive entry size exceeds the supported limit.');
    const extension = entry.name === RESERVED_MANIFEST ? '' : extensionOf(path);
    if (entry.name !== RESERVED_MANIFEST && !ALLOWED_TEXT_EXTENSIONS.has(extension) && !Object.hasOwn(IMAGE_TYPES, extension)) throw new Error(`File extension ${extension || '(none)'} is not allowed in project archives.`);
    if (Object.hasOwn(IMAGE_TYPES, extension) && entry.originalSize > MAX_IMAGE_BYTES) throw new Error('Image size exceeds the supported limit.');
    if (entry.size > 0 && entry.originalSize / entry.size > 200) throw new Error('Archive compression ratio is too high.');
    total += entry.originalSize;
    if (total > MAX_PROJECT_BYTES) throw new Error('Archive expands beyond the supported project size.');
  }
}

function dimensionsAreSafe(extension: string, bytes: Uint8Array): boolean {
  let width = 0;
  let height = 0;
  if (extension === '.png' && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    width = view.getUint32(16, false);
    height = view.getUint32(20, false);
  } else if (extension === '.gif' && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    width = view.getUint16(6, true);
    height = view.getUint16(8, true);
  } else if (extension === '.jpg' || extension === '.jpeg') {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1]!;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        height = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
        width = (bytes[offset + 7]! << 8) | bytes[offset + 8]!;
        break;
      }
      const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
      if (length < 2) return false;
      offset += length + 2;
    }
  } else if (extension === '.webp' && bytes.length >= 30 && strFromU8(bytes.subarray(12, 16)) === 'VP8X') {
    width = 1 + bytes[24]! + (bytes[25]! << 8) + (bytes[26]! << 16);
    height = 1 + bytes[27]! + (bytes[28]! << 8) + (bytes[29]! << 16);
  } else {
    return false;
  }
  return width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 16_000_000;
}

function safeImageBytes(path: string, bytes: Uint8Array): string {
  const extension = extensionOf(path);
  const type = IMAGE_TYPES[extension];
  if (!type || bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('Image size exceeds the supported limit.');
  if (!type.signature(bytes) || !dimensionsAreSafe(extension, bytes)) throw new Error('Image format does not match its filename or dimensions.');
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return `data:${type.mime};base64,${btoa(binary)}`;
}

function decodeDataImage(contents: string): Uint8Array | null {
  const match = contents.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+=*)$/);
  if (!match) return null;
  const binary = atob(match[2]!);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const extension = match[1] === 'image/png' ? '.png' : match[1] === 'image/jpeg' ? '.jpg' : match[1] === 'image/webp' ? '.webp' : '.gif';
  if (bytes.length > MAX_IMAGE_BYTES || !IMAGE_TYPES[extension]!.signature(bytes) || !dimensionsAreSafe(extension, bytes)) throw new Error('Project contains an invalid image asset.');
  return bytes;
}

function ensureSafeSvg(contents: string): void {
  if (/<\s*(?:script|foreignObject|iframe|object|embed)\b|<!\s*(?:doctype|entity)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:|data:)|url\s*\(|@import/i.test(contents)) {
    throw new Error('SVG includes active content or external references.');
  }
}

export async function exportProjectArchive(project: WorkspaceProject): Promise<Blob> {
  if (project.framework !== 'react-vite' || !validateProjectFiles(project.files)) throw new Error('Only valid React + Vite projects can be exported.');
  const entries: Record<string, Uint8Array> = {};
  entries[RESERVED_MANIFEST] = strToU8(JSON.stringify({ name: project.name, framework: project.framework, version: 1 }));
  for (const [rawPath, contents] of Object.entries(project.files)) {
    const path = normalizeArchivePath(rawPath.replace(/^\//, ''));
    if (path.toLocaleLowerCase('en-US') === RESERVED_MANIFEST.toLocaleLowerCase('en-US')) {
      throw new Error('Project file conflicts with the reserved archive manifest. Rename it before exporting.');
    }
    const imageBytes = decodeDataImage(contents);
    if (imageBytes) entries[path] = imageBytes;
    else {
      if (extensionOf(path) === '.svg') ensureSafeSvg(contents);
      entries[path] = strToU8(contents);
    }
  }
  const archive = zipSync(entries, { level: 6 });
  if (archive.byteLength > MAX_ARCHIVE_BYTES) throw new Error('Export archive exceeds the supported compressed size.');
  return new Blob([archive], { type: 'application/zip' });
}

export async function importProjectArchive(file: File): Promise<ImportedProjectArchive> {
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_ARCHIVE_BYTES || (!file.name.toLowerCase().endsWith('.zip') && file.type !== 'application/zip')) {
    throw new Error('Choose a non-empty ZIP archive under 1 MB.');
  }
  const input = new Uint8Array(await file.arrayBuffer());
  if (input.byteLength < 4 || input[0] !== 0x50 || input[1] !== 0x4b) throw new Error('File is not a supported ZIP archive.');
  const metadata: ArchiveEntryMetadata[] = [];
  const unpacked = unzipSync(input, { filter: (entry: UnzipFileInfo) => {
    if (entry.name.endsWith('/')) return false;
    metadata.push({ name: entry.name, size: entry.size, originalSize: entry.originalSize, attrs: entry.attrs });
    validateArchiveEntries(metadata);
    return true;
  } });
  validateArchiveEntries(metadata);
  let name = file.name.replace(/\.zip$/i, '').slice(0, 80) || 'Imported project';
  let framework: ProjectFramework = 'react-vite';
  const files: ProjectFiles = {};
  for (const [archivePath, data] of Object.entries(unpacked)) {
    const path = normalizeArchivePath(archivePath);
    if (path === RESERVED_MANIFEST) {
      const manifest = JSON.parse(strFromU8(data)) as { name?: unknown; framework?: unknown; version?: unknown };
      if (manifest.version !== 1 || typeof manifest.name !== 'string' || manifest.name.trim().length === 0 || manifest.name.length > 80 || manifest.framework !== 'react-vite') throw new Error('Project archive manifest is invalid or unsupported.');
      name = manifest.name.trim();
      framework = manifest.framework;
      continue;
    }
    const extension = extensionOf(path);
    const assetPath = path.startsWith('public/assets/') ? `/${path}` : `/public/assets/${path.replace(/^assets\//, '')}`;
    const projectPath = Object.hasOwn(IMAGE_TYPES, extension) ? assetPath : `/${path}`;
    if (Object.hasOwn(IMAGE_TYPES, extension)) {
      const dataUri = safeImageBytes(path, data);
      files[projectPath] = dataUri;
    } else {
      const text = strFromU8(data);
      if (extension === '.svg') ensureSafeSvg(text);
      files[projectPath] = text;
    }
  }
  for (const [path, contents] of Object.entries(files)) {
    if (!path.startsWith('/public/assets/')) continue;
    const assetName = path.split('/').at(-1)!;
    const dataUri = contents;
    for (const sourcePath of Object.keys(files)) {
      if (sourcePath === path || sourcePath.startsWith('/public/assets/')) continue;
      const source = files[sourcePath]!;
      files[sourcePath] = source
        .split(`/assets/${assetName}`).join(dataUri)
        .split(`./assets/${assetName}`).join(dataUri)
        .split(`/${assetName}`).join(dataUri);
    }
  }
  if (!validateProjectFiles(files)) throw new Error('Imported project files exceed project limits or include an invalid path.');
  return { name, framework, files };
}

export function validateArchiveReferenceUrl(raw: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Reference must be a valid HTTPS URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Only public HTTPS reference URLs are supported.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const ipv4 = host.split('.');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.test') || host.includes(':') || (ipv4.length === 4 && ipv4.every((part) => /^\d+$/.test(part)))) {
    throw new Error('Local, private, and IP-address references are not allowed.');
  }
  return url.toString();
}
