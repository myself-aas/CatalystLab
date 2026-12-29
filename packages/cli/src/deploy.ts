import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MANIFEST_CHUNK_SIZE, validVersionId } from '../../../src/storage/publishManifest';
import { buildManifest, buildManifestFromFiles, type BuiltManifest, type CollectedFile } from './manifest';

export interface DeployOptions { source: string; api?: string; token?: string; appId?: string; subdomain?: string; versionId?: string; entry?: string; templateId?: string; manifest?: string; precompressDir?: string; dryRun?: boolean; concurrency?: number; fetch?: typeof fetch }
/** Everything except the source: the in-memory variant of deploy(). */
export type DeployTreeOptions = Omit<DeployOptions, 'source' | 'precompressDir'>;
export interface DeployResult { appId: string; versionId: string; status: string; requests: number; manifest: BuiltManifest['manifest'] }

interface ApiResult { ok?: boolean; error?: string; app?: { id: string }; version?: { id: string; status: string }; [key: string]: unknown }

function apiUrl(value: string): string {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('API URL must be HTTPS (HTTP is allowed only for localhost).');
  return url.origin;
}

function delay(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function call(fetcher: typeof fetch, url: string, init: RequestInit, onAttempt: () => void, attempts = 3): Promise<ApiResult> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    onAttempt();
    const response = await fetcher(url, init);
    let data: ApiResult;
    try { data = await response.json() as ApiResult; } catch { throw new Error(`API returned non-JSON HTTP ${response.status}`); }
    if (response.ok) return data;
    const retry = response.headers.get('retry-after'); const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : undefined;
    if (attempt + 1 < attempts && ([502, 503, 504].includes(response.status) || (response.status === 429 && seconds !== undefined && seconds <= 5))) { await delay(seconds !== undefined ? seconds * 1000 : 250 * 2 ** attempt); continue; }
    throw new Error(`HTTP ${response.status}: ${data.error ?? 'Publish request failed'}`);
  }
  throw new Error('Publish request failed');
}

function chunks<T>(values: T[], size: number): T[][] { const result: T[][] = []; for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size)); return result; }

export async function deploy(options: DeployOptions): Promise<DeployResult | BuiltManifest> {
  if (!options.source) throw new Error('A directory or archive is required.');
  const input = path.resolve(options.source);
  if (options.precompressDir && (path.resolve(options.precompressDir) === input || path.resolve(options.precompressDir).startsWith(`${input}${path.sep}`))) throw new Error('Precompression output must be outside the input directory.');
  if (options.manifest && (path.resolve(options.manifest) === input || path.resolve(options.manifest).startsWith(`${input}${path.sep}`))) throw new Error('Manifest output must be outside the input directory.');
  const built = await buildManifest(input, { entry: options.entry, precompressDir: options.precompressDir });
  return publishBuilt(built, options);
}

/** Publishes files already in memory (for example a rendered site). The same validation and API calls as deploy(). */
export async function deployTree(files: CollectedFile[], options: DeployTreeOptions): Promise<DeployResult | BuiltManifest> {
  const built = await buildManifestFromFiles(files, { entry: options.entry });
  return publishBuilt(built, options);
}

async function publishBuilt(built: BuiltManifest, options: DeployTreeOptions): Promise<DeployResult | BuiltManifest> {
  if (options.manifest) { await mkdir(path.dirname(path.resolve(options.manifest)), { recursive: true }); await writeFile(options.manifest, `${JSON.stringify(built.manifest, null, 2)}\n`); }
  if (options.dryRun) return built;
  if (!options.token) throw new Error('Set CATALYSTLAB_TOKEN to a Supabase user access token.');
  if (!options.appId && !options.subdomain) throw new Error('Provide --app-id or --subdomain.');
  if (options.versionId && !validVersionId(options.versionId)) throw new Error('--version-id must be a UUID.');
  const concurrency = options.concurrency ?? 6;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 16) throw new Error('--concurrency must be between 1 and 16.');
  const base = apiUrl(options.api ?? 'https://api.catalystlab.tech'); const fetcher = options.fetch ?? globalThis.fetch;
  const headers = { Authorization: `Bearer ${options.token}` }; let requests = 0;
  const request = async (pathname: string, init: RequestInit): Promise<ApiResult> => {
    const merged = new Headers(init.headers); merged.set('Authorization', headers.Authorization);
    return call(fetcher, `${base}${pathname}`, { ...init, headers: merged }, () => { requests++; });
  };
  let appId = options.appId;
  if (!appId) {
    const created = await request('/api/apps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subdomain: options.subdomain }) });
    if (!created.app?.id) throw new Error('App creation response did not include an ID.'); appId = created.app.id;
  }
  const versionId = options.versionId ?? randomUUID();
  const groups = chunks(built.manifest.files, MANIFEST_CHUNK_SIZE);
  const registration = await request(`/api/apps/${appId}/versions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versionId, entry: built.manifest.entry, ...(options.templateId ? { templateId: options.templateId } : {}), fileCount: built.manifest.fileCount, sizeBytes: built.manifest.sizeBytes, chunkIndex: 0, files: groups[0] }) });
  if (registration.version?.id !== versionId) throw new Error('Version registration response did not match the requested ID.');
  for (let index = 1; index < groups.length; index++) await request(`/api/apps/${appId}/versions/${versionId}/manifest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chunkIndex: index, files: groups[index] }) });
  let next = 0; let failure: unknown;
  const worker = async () => {
    while (next < built.files.length && !failure) {
      const index = next++; const file = built.files[index]; const meta = built.manifest.files[index];
      try {
        await request(`/api/apps/${appId}/files`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(file.bytes.byteLength), 'X-Version-Id': versionId, 'X-File-Path': encodeURIComponent(file.path), 'X-File-Sha256': meta.sha256, 'X-File-Size': String(meta.size) }, body: file.bytes });
      } catch (error) { failure ??= error; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, built.files.length) }, worker));
  if (failure) throw new Error(`${failure instanceof Error ? failure.message : String(failure)} (resume with --app-id ${appId} --version-id ${versionId})`);
  const activated = await request(`/api/apps/${appId}/versions/${versionId}/activate`, { method: 'POST' });
  if (!activated.version?.status) throw new Error('Activation response did not include a status.');
  return { appId, versionId, status: activated.version.status, requests, manifest: built.manifest };
}

const HELP = `CatalystLab publish CLI

Usage:
  npm run deploy:cli -- <directory|archive> [options]

Options:
  --app-id ID             Existing app ID (or --subdomain)
  --subdomain LABEL       Create a pending app before publishing
  --version-id UUID       Stable ID for idempotent retries
  --entry PATH            Entry HTML (default: index.html)
  --template-id ID        Template the site was built from; enables its contrast and budget gates
  --api URL               Default: https://api.catalystlab.tech
  --concurrency N         File uploads in parallel, 1–16 (default: 6)
  --manifest FILE         Write the validated manifest JSON outside the input
  --precompress-dir DIR   Write smaller gzip/brotli sidecars outside the input
  --dry-run               Extract, validate and emit; do not contact the API
  --help                  Show this help

Set CATALYSTLAB_TOKEN to a Supabase user access token; it is never written to Git.
`;

export function parseArgs(args: string[]): DeployOptions {
  const options: DeployOptions = { source: '' };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--help') { console.log(HELP); process.exit(0); }
    if (arg === '--dry-run') { options.dryRun = true; continue; }
    if (arg.startsWith('--')) {
      const key = arg.slice(2); const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      if (key === 'app-id') options.appId = value;
      else if (key === 'subdomain') options.subdomain = value;
      else if (key === 'version-id') options.versionId = value;
      else if (key === 'entry') options.entry = value;
      else if (key === 'template-id') options.templateId = value;
      else if (key === 'api') options.api = value;
      else if (key === 'manifest') options.manifest = value;
      else if (key === 'precompress-dir') options.precompressDir = value;
      else if (key === 'concurrency') options.concurrency = Number(value);
      else throw new Error(`Unknown option: ${arg}`);
    } else if (!options.source) options.source = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  options.token = process.env.CATALYSTLAB_TOKEN;
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArgs(process.argv.slice(2)); const result = await deploy(options);
    const output = 'compression' in result ? { manifest: result.manifest, compression: result.compression } : result;
    console.log(JSON.stringify(output, null, 2));
  }
  catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
