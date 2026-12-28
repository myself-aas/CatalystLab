import type { AssetCache, AssetStore } from '../storage/types';
import { AssetManifestError, MAX_HTML_BYTES } from '../storage/limits';
import { validateEntryHtml } from './html';
import { AssetObjectMismatchError, AssetSubrequestLimitError, MAX_PUBLISHED_FILE_BYTES, assetKey, assetKind, bytesOf, countStoredObjects, sha256 } from '../storage/utils';
import { PublishBlocked, UNTEMPLATED_BUDGETS, assertPublishable, templateBudgets, type Tree } from '../gates';
import { cacheKey } from '../storage/cache';
import { DAILY_DEPLOY_LIMIT, MANIFEST_CHUNK_SIZE, MAX_MANIFEST_BODY_BYTES, chunkDigest, manifestError, publishChunk, publishChunkIndex, publishEntry, publishPath, publishTotals, validAppId, versionId } from '../storage/publishManifest';
import type { PublishFile } from '../storage/publishManifest';
import { dispatchPostdeploy, purgeHostname, type PostdeployQueue } from '../queue/postdeploy';
import { ZONE } from '../workers/routes';
import { bodyText, databaseQuotaError, json, uniqueConstraint, type D1Database, type D1Statement } from './apps';

export interface VersionRecord {
  id: string; app_id: string; asset_prefix: string; entry: string; file_count: number; size_bytes: number;
  status: string; created_at: number; manifest_count: number; manifest_size: number; uploaded_count: number; activated_at: number | null;
  template_id: string | null;
}
interface AppRow { id: string; subdomain: string; owner_id: string; status: string; current_version: string | null }
interface ManifestRow { path: string; sha256: string; size_bytes: number; content_type: string; chunk_index: number; uploaded_at: number | null }
export interface PublishDependencies { db?: D1Database; store?: AssetStore; queue?: PostdeployQueue; cache?: AssetCache; ownerId: string; now?: () => number; id?: () => string }
interface ChunkInput { index: number; files: PublishFile[]; digest: string }

const VERSION_COLUMNS = 'id, app_id, asset_prefix, entry, file_count, size_bytes, status, created_at, manifest_count, manifest_size, uploaded_count, activated_at, template_id';

function quotaDay(now: number): string { return new Date(now).toISOString().slice(0, 10); }
function nextUtc(now: number): number { const date = new Date(now); return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1); }
function retryAfter(now: number): string { return String(Math.max(1, Math.ceil((nextUtc(now) - now) / 1000))); }
function fail(status: number, error: string, headers?: HeadersInit): Response { return json(status, { ok: false, error }, headers); }
function dbError(error: unknown): string {
  if (typeof error === 'string') return error;
  const seen = new Set<unknown>(); const parts: string[] = [];
  while (error && typeof error === 'object' && !seen.has(error)) { seen.add(error); if ('message' in error) parts.push(String(error.message)); error = 'cause' in error ? error.cause : undefined; }
  return parts.join(' ');
}
function databaseFailure(error: unknown): Response {
  if (/manifest chunk conflict/i.test(dbError(error))) return fail(409, 'Manifest chunk index was already used with different contents.');
  if (/manifest exceeds declared/i.test(dbError(error))) return fail(400, 'Manifest exceeds declared file_count or size_bytes.');
  if (/entry HTML is missing/i.test(dbError(error))) return fail(400, 'entry HTML is missing from manifest.');
  if (/manifest size_bytes does not match/i.test(dbError(error))) return fail(400, 'Manifest size_bytes does not match declared size_bytes.');
  if (uniqueConstraint(error)) return fail(409, 'A manifest path or version ID conflicts with an existing value.');
  if (databaseQuotaError(error)) return fail(503, 'Control-plane capacity temporarily unavailable.', { 'Retry-After': '60' });
  return fail(500, 'Publish state could not be saved.');
}

async function object(request: Request): Promise<Record<string, unknown> | Response> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') return fail(415, 'Send application/json.');
  let text: string | null;
  try { text = await bodyText(request, MAX_MANIFEST_BODY_BYTES); } catch { return fail(400, 'Request body could not be read.'); }
  if (text === null) return fail(413, 'Manifest request is too large.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { return fail(400, 'Request body must be valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(400, 'Request body must be a JSON object.');
  return value as Record<string, unknown>;
}

function publicVersion(version: VersionRecord) {
  return { id: version.id, appId: version.app_id, assetPrefix: version.asset_prefix, entry: version.entry, fileCount: version.file_count, sizeBytes: version.size_bytes, status: version.status, manifestCount: version.manifest_count, manifestSize: version.manifest_size, uploadedCount: version.uploaded_count, createdAt: version.created_at, activatedAt: version.activated_at, templateId: version.template_id };
}

async function app(db: D1Database, appId: string, ownerId: string): Promise<AppRow | null> {
  if (!validAppId(appId)) return null;
  return db.prepare('SELECT id, subdomain, owner_id, status, current_version FROM apps WHERE id = ? AND owner_id = ?').bind(appId, ownerId).first<AppRow>();
}
async function getVersion(db: D1Database, appId: string, id: string): Promise<VersionRecord | null> { return db.prepare(`SELECT ${VERSION_COLUMNS} FROM versions WHERE id = ? AND app_id = ?`).bind(id, appId).first<VersionRecord>(); }

function chunkStatements(db: D1Database, id: string, chunk: ChunkInput): D1Statement[] {
  const statements: D1Statement[] = [db.prepare('INSERT INTO manifest_chunks (version_id, chunk_index, digest, file_count, size_bytes) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM versions WHERE id = ?) ON CONFLICT(version_id, chunk_index) DO NOTHING').bind(id, chunk.index, chunk.digest, chunk.files.length, chunk.files.reduce((sum, file) => sum + file.size, 0), id)];
  for (const file of chunk.files) statements.push(db.prepare('INSERT INTO version_manifest (version_id, path, sha256, size_bytes, content_type, chunk_index) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM manifest_chunks WHERE version_id = ? AND chunk_index = ? AND digest = ?) AND NOT EXISTS (SELECT 1 FROM version_manifest WHERE version_id = ? AND path = ? AND chunk_index = ?)').bind(id, file.path, file.sha256, file.size, file.contentType, chunk.index, id, chunk.index, chunk.digest, id, file.path, chunk.index));
  statements.push(db.prepare('UPDATE versions SET manifest_count = manifest_count + ?, manifest_size = manifest_size + ? WHERE id = ? AND EXISTS (SELECT 1 FROM manifest_chunks WHERE version_id = ? AND chunk_index = ? AND digest = ? AND applied = 0)').bind(chunk.files.length, chunk.files.reduce((sum, file) => sum + file.size, 0), id, id, chunk.index, chunk.digest));
  statements.push(db.prepare('UPDATE manifest_chunks SET applied = 1 WHERE version_id = ? AND chunk_index = ? AND digest = ? AND applied = 0').bind(id, chunk.index, chunk.digest));
  return statements;
}

async function registration(request: Request, appId: string, dependencies: PublishDependencies): Promise<Response> {
  if (!dependencies.db) return fail(503, 'Service misconfigured: DB is not bound (the control-plane database).');
  const ownerApp = await app(dependencies.db, appId, dependencies.ownerId);
  if (!ownerApp) return fail(404, 'App not found.');
  const body = await object(request); if (body instanceof Response) return body;
  try {
    if (Object.keys(body).some((key) => !['versionId', 'entry', 'fileCount', 'sizeBytes', 'files', 'chunkIndex', 'templateId'].includes(key))) return fail(400, 'Version request contains unsupported fields.');
    if (body.templateId !== undefined && (typeof body.templateId !== 'string' || !templateBudgets(body.templateId))) return fail(400, 'templateId is not a known template with valid budgets.');
    const templateId: string | null = typeof body.templateId === 'string' ? body.templateId : null;
    const { fileCount, sizeBytes } = publishTotals(body.fileCount, body.sizeBytes);
    const entry = publishEntry(body.entry);
    const requestedId = body.versionId === undefined ? dependencies.id?.() ?? crypto.randomUUID() : body.versionId;
    const id = versionId(requestedId);
    if (!id) return fail(400, 'versionId must be a UUID.');
    const files = body.files === undefined ? undefined : publishChunk(body.files);
    const index = body.chunkIndex === undefined ? 0 : publishChunkIndex(body.chunkIndex);
    if (files && index !== 0) return fail(400, 'Initial manifest files must use chunk_index 0.');
    if (files && files.length !== chunkSize(index, fileCount)) return fail(400, `Manifest chunk ${index} must contain ${chunkSize(index, fileCount)} files.`);
    if (files && files.length > fileCount) return fail(400, 'Manifest exceeds declared file_count.');
    if (files && files.reduce((sum, file) => sum + file.size, 0) > sizeBytes) return fail(400, 'Manifest exceeds declared size_bytes.');
    if (fileCount === 1 && files && !files.some((file) => file.path === entry)) return fail(400, `entry HTML is missing: ${entry}`);
    const chunk = files ? { index, files, digest: await chunkDigest(files) } : undefined;
    const now = dependencies.now?.() ?? Date.now(); const day = quotaDay(now); const db = dependencies.db;
    const prefix = `apps/${appId}/${id}/`;
    const existing = await getVersion(db, appId, id);
    if (existing) {
      if (existing.entry !== entry || existing.file_count !== fileCount || existing.size_bytes !== sizeBytes) return fail(409, 'Version ID already exists with different manifest totals.');
      if (existing.template_id !== templateId) return fail(409, 'Version ID already exists with a different template.');
      if (chunk) {
        const same = await db.prepare('SELECT digest FROM manifest_chunks WHERE version_id = ? AND chunk_index = ?').bind(id, 0).first<{ digest: string }>();
        if (same && same.digest !== chunk.digest) return fail(409, 'Manifest chunk index was already used with different contents.');
        if (!same && existing.status !== 'uploaded') return fail(409, 'An active or superseded manifest cannot be changed.');
        if (!same) await db.batch(chunkStatements(db, id, chunk));
      }
      const current = await getVersion(db, appId, id);
      return json(200, { ok: true, version: publicVersion(current!) });
    }
    const global = await db.prepare('SELECT id FROM versions WHERE id = ?').bind(id).first<{ id: string }>();
    if (global) return fail(409, 'Version ID is already in use.');
    const statements = [
      db.prepare("INSERT INTO versions (id, app_id, asset_prefix, entry, file_count, size_bytes, template_id, status, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, 'uploaded', ? WHERE NOT EXISTS (SELECT 1 FROM versions WHERE id = ?) AND EXISTS (SELECT 1 FROM apps WHERE id = ? AND owner_id = ?) AND (SELECT COUNT(*) FROM deploy_attempts WHERE owner_id = ? AND day = ?) < ?").bind(id, appId, prefix, entry, fileCount, sizeBytes, templateId, now, id, appId, dependencies.ownerId, dependencies.ownerId, day, DAILY_DEPLOY_LIMIT),
      db.prepare('INSERT INTO deploy_attempts (version_id, owner_id, day) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM versions WHERE id = ? AND app_id = ?) AND NOT EXISTS (SELECT 1 FROM deploy_attempts WHERE version_id = ?)').bind(id, dependencies.ownerId, day, id, appId, id),
    ];
    if (chunk) statements.push(...chunkStatements(db, id, chunk));
    await db.batch(statements);
    const created = await getVersion(db, appId, id);
    if (!created) {
      if (await db.prepare('SELECT id FROM versions WHERE id = ?').bind(id).first<{ id: string }>()) return fail(409, 'Version ID is already in use.');
      return fail(429, `Daily deploy quota exceeded (${DAILY_DEPLOY_LIMIT} per user, resets at 00:00 UTC).`, { 'Retry-After': retryAfter(now) });
    }
    return json(201, { ok: true, version: publicVersion(created) });
  } catch (error) {
    if (error instanceof AssetManifestError) return fail(400, manifestError(error));
    return databaseFailure(error);
  }
}

async function manifest(request: Request, appId: string, id: string, dependencies: PublishDependencies): Promise<Response> {
  if (!dependencies.db) return fail(503, 'Service misconfigured: DB is not bound (the control-plane database).');
  const ownerApp = await app(dependencies.db, appId, dependencies.ownerId); if (!ownerApp) return fail(404, 'App not found.');
  const current = await getVersion(dependencies.db, appId, id); if (!current) return fail(404, 'Version not found.');
  if (current.status !== 'uploaded') return fail(409, 'An active or superseded manifest cannot be changed.');
  const body = await object(request); if (body instanceof Response) return body;
  try {
    if (Object.keys(body).some((key) => !['chunkIndex', 'files'].includes(key))) return fail(400, 'Manifest request contains unsupported fields.');
    const index = publishChunkIndex(body.chunkIndex); const files = publishChunk(body.files);
    const expected = chunkSize(index, current.file_count);
    if (expected === null || files.length !== expected) return fail(400, `Manifest chunk ${index} must contain ${expected ?? 0} files.`);
    const digest = await chunkDigest(files);
    await dependencies.db.batch(chunkStatements(dependencies.db, id, { index, files, digest }));
    const result = await getVersion(dependencies.db, appId, id);
    return json(200, { ok: true, version: publicVersion(result!) });
  } catch (error) {
    if (error instanceof AssetManifestError) return fail(400, manifestError(error));
    return databaseFailure(error);
  }
}

function chunkSize(index: number, fileCount: number): number | null {
  if (index >= Math.ceil(fileCount / MANIFEST_CHUNK_SIZE)) return null;
  return Math.min(MANIFEST_CHUNK_SIZE, fileCount - index * MANIFEST_CHUNK_SIZE);
}

function complete(version: VersionRecord): boolean { return version.manifest_count === version.file_count && version.manifest_size === version.size_bytes && version.uploaded_count === version.file_count; }

function activationStatements(db: D1Database, appId: string, id: string, now: number): D1Statement[] {
  const ready = `status = 'uploaded' AND manifest_count = file_count AND manifest_size = size_bytes AND uploaded_count = file_count
    AND (SELECT COUNT(*) FROM version_manifest WHERE version_id = versions.id) = file_count
    AND (SELECT COUNT(*) FROM version_manifest WHERE version_id = versions.id AND uploaded_at IS NOT NULL) = file_count
    AND (SELECT COALESCE(SUM(size_bytes), 0) FROM version_manifest WHERE version_id = versions.id) = size_bytes
    AND EXISTS (SELECT 1 FROM version_manifest WHERE version_id = versions.id AND path = versions.entry AND uploaded_at IS NOT NULL)`;
  // versions has SQLite's implicit rowid; it breaks equal-millisecond ties in registration order, not random UUID order.
  const newer = 'EXISTS (SELECT 1 FROM apps a JOIN versions current ON current.id = a.current_version WHERE a.id = ? AND (current.created_at > (SELECT created_at FROM versions WHERE id = ?) OR (current.created_at = (SELECT created_at FROM versions WHERE id = ?) AND current.rowid > (SELECT rowid FROM versions WHERE id = ?))))';
  // A suspended app is never flipped live by an owner deploy: every statement repeats this guard inside the batch.
  const notSuspended = "NOT EXISTS (SELECT 1 FROM apps WHERE id = ? AND status = 'suspended')";
  return [
    db.prepare(`UPDATE versions SET status = 'active', activated_at = ? WHERE id = ? AND app_id = ? AND ${ready} AND NOT ${newer} AND ${notSuspended}`).bind(now, id, appId, appId, id, id, id, appId),
    db.prepare(`UPDATE versions SET status = 'superseded' WHERE id = ? AND app_id = ? AND ${ready} AND ${newer} AND ${notSuspended}`).bind(id, appId, appId, id, id, id, appId),
    db.prepare(`UPDATE versions SET status = 'superseded' WHERE id = (SELECT current_version FROM apps WHERE id = ?) AND id <> ? AND status = 'active' AND EXISTS (SELECT 1 FROM versions WHERE id = ? AND status = 'active') AND ${notSuspended}`).bind(appId, id, id, appId),
    db.prepare(`UPDATE apps SET current_version = ?, status = 'live', updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM versions WHERE id = ? AND app_id = ? AND status = 'active') AND (current_version IS NULL OR current_version <> ?) AND status <> 'suspended'`).bind(id, now, appId, id, appId, id),
    db.prepare('INSERT INTO postdeploy_jobs (version_id, app_id, hostname, created_at) SELECT ?, id, subdomain || ?, ? FROM apps WHERE id = ? AND current_version = ? ON CONFLICT(version_id) DO NOTHING').bind(id, `.${ZONE}`, now, appId, id),
  ];
}

async function activate(db: D1Database, appId: string, id: string, now: number): Promise<VersionRecord> {
  await db.batch(activationStatements(db, appId, id, now));
  return (await getVersion(db, appId, id))!;
}

async function postdeploy(version: VersionRecord, dependencies: PublishDependencies): Promise<'completed' | 'queued' | 'pending'> {
  if (version.status !== 'active' || !dependencies.db) return 'pending';
  try { return await dispatchPostdeploy(dependencies.db, dependencies.queue, version.id, dependencies.now?.() ?? Date.now()); }
  catch { return 'pending'; }
}

/** Only the text types the static gates read are loaded at activation. */
const GATED_TEXT = /\.(?:html?|css|m?js)$/i;
function oversize(bytes: number): GateReport {
  return { gate: 'gated-bytes', value: bytes, limit: MAX_GATED_BYTES, detail: 'text and script bytes exceed the gate read bound; the version was refused before its bundle was read in full' };
}
/** Bound on bytes read per gated activation: each read is storage egress, the first budget ceiling. Oversize is refused, never partly gated. */
export const MAX_GATED_BYTES = 2 * 1024 * 1024;

/** A refusal report. `gated-bytes` is a read bound, not a static gate, so it is not in the GateResult union. */
type GateReport = { gate: string; value: number | string; limit: number | string; detail: string };

function gatesBlocked(failing: readonly GateReport[]): Response {
  return json(422, { ok: false, error: 'Publish blocked by quality gates.', gates: failing.map((g) => ({ gate: g.gate, value: g.value, limit: g.limit, detail: g.detail })) });
}

async function gateTree(store: AssetStore | undefined, appId: string, versionId: string, paths: string[]): Promise<{ ok: true; tree: Tree } | { ok: false; response: Response }> {
  if (!store) return { ok: false, response: fail(503, 'Service misconfigured: the asset store binding is not configured.') };
  const tree = new Map<string, Uint8Array>();
  let total = 0;
  try {
    for (const path of paths.filter((item) => GATED_TEXT.test(item))) {
      const got = await store.get(assetKey(appId, versionId, path));
      if (!got || got.body === null || !('body' in got)) return { ok: false, response: fail(502, 'Asset storage could not read the version for quality gating.') };
      const bytes = await bytesOf(got.body);
      total += bytes.byteLength;
      if (total > MAX_GATED_BYTES) return { ok: false, response: gatesBlocked([oversize(total)]) };
      tree.set(path, bytes);
    }
  } catch {
    return { ok: false, response: fail(502, 'Asset storage could not read the version for quality gating.') };
  }
  return { ok: true, tree };
}

async function activation(request: Request, appId: string, id: string, dependencies: PublishDependencies): Promise<Response> {
  if (!dependencies.db) return fail(503, 'Service misconfigured: DB is not bound (the control-plane database).');
  const ownerApp = await app(dependencies.db, appId, dependencies.ownerId); if (!ownerApp) return fail(404, 'App not found.');
  const current = await getVersion(dependencies.db, appId, id); if (!current) return fail(404, 'Version not found.');
  if (request.method === 'GET') return json(200, { ok: true, version: publicVersion(current) });
  if (ownerApp.status === 'suspended') return fail(409, 'App is suspended.');
  if (current.status === 'superseded') return fail(409, 'A newer version is already active.');
  if (current.status === 'active') return json(200, { ok: true, version: publicVersion(current), postdeploy: await postdeploy(current, dependencies) });
  if (!complete(current)) return fail(409, 'Version is not ready: declared file_count, size_bytes, manifest entries and verified uploads must all match.');
  const files = (await dependencies.db.prepare('SELECT path, size_bytes, uploaded_at FROM version_manifest WHERE version_id = ? ORDER BY path').bind(id).all<{ path: string; size_bytes: number; uploaded_at: number | null }>()).results;
  if (!files.some((file) => file.path === current.entry)) return fail(400, `entry HTML is missing: ${current.entry}`);
  if (files.length !== current.file_count || files.some((file) => file.uploaded_at === null) || files.reduce((sum, file) => sum + file.size_bytes, 0) !== current.size_bytes) return fail(409, 'Version is not ready: declared file_count, size_bytes, manifest entries and verified uploads must all match.');
  if (!dependencies.store) return fail(503, 'Service misconfigured: the asset store binding is not configured.');
  try {
    const present = await countStoredObjects(dependencies.store, current.asset_prefix, files.map((file) => file.path));
    if (present !== current.file_count) return fail(409, `Incomplete: ${present}/${current.file_count} objects are present in asset storage.`);
  } catch (error) {
    if (error instanceof AssetObjectMismatchError) return fail(409, 'Stored objects do not match the registered manifest.');
    if (error instanceof AssetSubrequestLimitError) return fail(503, 'Asset storage listing allowance exceeded.', { 'Retry-After': '60' });
    return fail(502, 'Asset storage could not verify version completeness.');
  }
  // Phase 13 publish gate, for every version. Budget and asset-count gates protect egress and need no tokens. Contrast
  // needs the design tokens a template declares, so it runs only for template-built versions.
  const templated = current.template_id !== null;
  const budgets = templated ? templateBudgets(current.template_id!) : UNTEMPLATED_BUDGETS;
  if (!budgets) return fail(409, 'The version template is no longer valid; the version cannot be gated.');
  // Refuse from declared sizes before reading anything, so an oversize upload costs no storage egress.
  const gatedFiles = files.filter((file) => GATED_TEXT.test(file.path));
  const declaredBytes = gatedFiles.reduce((sum, file) => sum + file.size_bytes, 0);
  if (declaredBytes > MAX_GATED_BYTES) return gatesBlocked([oversize(declaredBytes)]);
  const loaded = await gateTree(dependencies.store, appId, id, gatedFiles.map((file) => file.path));
  if (!loaded.ok) return loaded.response;
  try {
    assertPublishable(loaded.tree, { budgets, contrast: templated });
  } catch (error) {
    if (error instanceof PublishBlocked) return gatesBlocked(error.failing);
    throw error;
  }
  try {
    // Capture the outgoing live version first: its cached entry document must be purged along with the new one.
    const previous = await dependencies.db.prepare('SELECT current_version FROM apps WHERE id = ?').bind(appId).first<{ current_version: string | null }>();
    const version = await activate(dependencies.db, appId, id, dependencies.now?.() ?? Date.now());
    if (version.status === 'superseded') return fail(409, 'A newer version is already active.');
    if (version.status !== 'active') {
      // Suspension can land between the precheck and the batch; the batch guard then leaves the version unflipped.
      const latest = await app(dependencies.db, appId, dependencies.ownerId);
      if (latest?.status === 'suspended') return fail(409, 'App is suspended.');
      return fail(409, 'Version is not ready: declared file_count, size_bytes, manifest entries and verified uploads must all match.');
    }
    await purgeRouteAfterActivation(dependencies, appId, [previous?.current_version ?? null, id]);
    return json(200, { ok: true, version: publicVersion(version), postdeploy: await postdeploy(version, dependencies) });
  } catch (error) { return databaseFailure(error); }
}

/**
 * Drops the route cache and the cached entry documents (HTML) of the outgoing and incoming versions in this data center.
 * Other data centers expire within the 10 s HTML/route bound. Best effort: a failed purge leaves at most that bound of staleness.
 */
async function purgeRouteAfterActivation(dependencies: PublishDependencies, appId: string, versionIds: (string | null)[]): Promise<void> {
  if (!dependencies.cache?.delete || !dependencies.db) return;
  try {
    const row = await dependencies.db.prepare('SELECT subdomain FROM apps WHERE id = ?').bind(appId).first<{ subdomain: string }>();
    if (row?.subdomain) await purgeHostname(dependencies.cache, `${row.subdomain}.${ZONE}`);
  } catch { /* the route cache expires within 10 seconds */ }
  for (const versionId of new Set(versionIds.filter((value): value is string => typeof value === 'string'))) {
    try {
      const version = await dependencies.db.prepare('SELECT entry FROM versions WHERE id = ? AND app_id = ?').bind(versionId, appId).first<{ entry: string }>();
      if (version?.entry) await dependencies.cache.delete(cacheKey(assetKey(appId, versionId, version.entry)));
    } catch { /* the entry document expires within its 10 s TTL */ }
  }
}

function filePath(request: Request): string | null {
  const raw = request.headers.get('x-file-path'); if (!raw) return null;
  try { return publishPath(decodeURIComponent(raw)); } catch { return null; }
}
function numericHeader(request: Request, name: string): number | null | undefined {
  const value = request.headers.get(name); if (value === null) return undefined;
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

async function fileBytes(request: Request, maximum: number): Promise<ArrayBuffer | null> {
  const length = numericHeader(request, 'content-length');
  if (length !== undefined && length !== null && length > maximum) return null;
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const item = await reader.read(); if (item.done) break;
      size += item.value.byteLength;
      if (size > maximum) { await reader.cancel().catch(() => undefined); return null; }
      chunks.push(item.value);
    }
    if (chunks.length === 1) return chunks[0].byteOffset === 0 && chunks[0].buffer.byteLength === chunks[0].byteLength ? chunks[0].buffer as ArrayBuffer : chunks[0].slice().buffer;
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes.buffer;
  } finally { reader.releaseLock(); }
}

async function validateHtml(file: ManifestRow, bytes: ArrayBuffer, entry: string): Promise<void> {
  if (assetKind(file.path) !== 'html') return;
  if (bytes.byteLength > MAX_HTML_BYTES) throw new AssetManifestError([`HTML shell exceeds ${MAX_HTML_BYTES} bytes: ${file.path}`]);
  // Keep HTML parsing bounded to the declared entry shell; other HTML remains size-capped.
  if (file.path === entry) validateEntryHtml(file.path, bytes);
}

async function upload(request: Request, appId: string, dependencies: PublishDependencies): Promise<Response> {
  if (!dependencies.db) return fail(503, 'Service misconfigured: DB is not bound (the control-plane database).');
  if (!dependencies.store) return fail(503, 'Service misconfigured: the asset store binding is not configured.');
  const ownerApp = await app(dependencies.db, appId, dependencies.ownerId); if (!ownerApp) return fail(404, 'App not found.');
  const id = versionId(request.headers.get('x-version-id')); if (!id) return fail(400, 'X-Version-Id must be a UUID.');
  const path = filePath(request); if (!path) return fail(400, 'X-File-Path must be a safe relative path.');
  const current = await getVersion(dependencies.db, appId, id); if (!current) return fail(404, 'Version not found.');
  const file = await dependencies.db.prepare('SELECT path, sha256, size_bytes, content_type, chunk_index, uploaded_at FROM version_manifest WHERE version_id = ? AND path = ?').bind(id, path).first<ManifestRow>();
  if (!file) return fail(404, 'File is not in the registered manifest.');
  const claimed = request.headers.get('x-file-sha256');
  if (claimed !== null && (!/^[a-f\d]{64}$/i.test(claimed) || claimed.toLowerCase() !== file.sha256)) return fail(422, `SHA-256 mismatch: ${path}`);
  const size = numericHeader(request, 'x-file-size');
  if (size === null || (size !== undefined && size !== file.size_bytes)) return fail(422, `Declared size mismatch: ${path}`);
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/octet-stream') return fail(415, 'Send application/octet-stream.');
  const declaredLength = numericHeader(request, 'content-length');
  if (declaredLength !== undefined && declaredLength !== null && declaredLength !== file.size_bytes) return fail(422, `Declared size mismatch: ${path}`);
  if (file.size_bytes > MAX_PUBLISHED_FILE_BYTES) return fail(413, `asset exceeds 5 MiB: ${path}`);
  let bytes: ArrayBuffer | null;
  try { bytes = await fileBytes(request, file.size_bytes); } catch { return fail(400, 'Upload body could not be read.'); }
  if (bytes === null || bytes.byteLength !== file.size_bytes) return fail(422, `Actual size mismatch: ${path}`);
  const digest = await sha256(bytes);
  if (digest !== file.sha256) return fail(422, `SHA-256 mismatch: ${path}`);
  if (file.uploaded_at !== null) return json(200, { ok: true, version: publicVersion(current), file: { path, sha256: digest, size: bytes.byteLength, alreadyUploaded: true } });
  if (current.status !== 'uploaded') return fail(409, 'An active or superseded version cannot accept new files.');
  try { await validateHtml(file, bytes, current.entry); } catch (error) { if (error instanceof AssetManifestError) return fail(400, manifestError(error)); throw error; }
  try { await dependencies.store.put(assetKey(appId, id, path), bytes, { contentType: file.content_type }); }
  catch { return fail(502, 'Asset storage write failed; retry the same file.'); }
  const now = dependencies.now?.() ?? Date.now(); const db = dependencies.db;
  try {
    // Uploads record verified files only; explicit activation is the sole app-state writer.
    await db.batch([
      db.prepare("UPDATE versions SET uploaded_count = uploaded_count + 1 WHERE id = ? AND status = 'uploaded' AND EXISTS (SELECT 1 FROM version_manifest WHERE version_id = ? AND path = ? AND uploaded_at IS NULL)").bind(id, id, path),
      db.prepare('UPDATE version_manifest SET uploaded_at = ? WHERE version_id = ? AND path = ? AND uploaded_at IS NULL').bind(now, id, path),
    ]);
    const verified = await getVersion(db, appId, id);
    if (!verified) return fail(404, 'Version not found.');
    return json(200, { ok: true, version: publicVersion(verified), file: { path, sha256: digest, size: bytes.byteLength, alreadyUploaded: false } });
  } catch (error) { return databaseFailure(error); }
}

export async function versionRequest(request: Request, appId: string, versionPart: string | undefined, action: string | undefined, dependencies: PublishDependencies): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: versionPart === undefined || action ? 'POST, OPTIONS' : 'GET, OPTIONS', 'Cache-Control': 'private, no-store' } });
  if (versionPart === undefined) return request.method === 'POST' ? registration(request, appId, dependencies) : fail(405, 'Method not allowed.', { Allow: 'POST, OPTIONS' });
  const id = versionId(versionPart); if (!id) return fail(400, 'Version ID must be a UUID.');
  if (action === 'manifest') return request.method === 'POST' ? manifest(request, appId, id, dependencies) : fail(405, 'Method not allowed.', { Allow: 'POST, OPTIONS' });
  if (action === 'activate') return request.method === 'POST' ? activation(request, appId, id, dependencies) : fail(405, 'Method not allowed.', { Allow: 'POST, OPTIONS' });
  if (action === undefined) return request.method === 'GET' ? activation(request, appId, id, dependencies) : fail(405, 'Method not allowed.', { Allow: 'GET, OPTIONS' });
  return fail(404, 'Not found.');
}

export async function filesRequest(request: Request, appId: string, dependencies: PublishDependencies): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS', 'Cache-Control': 'private, no-store' } });
  if (request.method !== 'POST') return fail(405, 'Method not allowed.', { Allow: 'POST, OPTIONS' });
  return upload(request, appId, dependencies);
}

export { MANIFEST_CHUNK_SIZE };
