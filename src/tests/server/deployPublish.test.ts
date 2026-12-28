// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Log, LogLevel, Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1Database } from '../../api/apps';
import { createDeployApi } from '../../workers/deploy-api';
import { suspendApp } from '../../api/suspension';
import { createTenantRouter } from '../../workers/tenant-router';
import { MemoryAssetCache, MemoryAssetStore, NOOP_ASSET_EGRESS } from '../../storage/memory';
import type { AssetStore } from '../../storage/types';
import { CachedAssetStore, assetKey, cacheKey } from '../../storage';
import { createAssetStore } from '../../storage/factory';
import type { PublishFile } from '../../storage/publishManifest';
import { DAILY_DEPLOY_LIMIT, MANIFEST_CHUNK_SIZE } from '../../storage/publishManifest';
import { processPostdeploy, purgeHostname, rootCacheKey, routeCacheKey, type PostdeployMessage } from '../../queue/postdeploy';
import { deploy } from '../../../packages/cli/src/deploy';
import palettes from '../../../design-system/palettes.json';
import recordings from '../fixtures/model-recordings.json';
import { generate, normalizePrompt, type ModelStages } from '../../generate/pipeline';
import { publishGeneration, type PublishOutcome } from '../../publish/site';
import { d1IngestStore, bodyKey } from '../../library/d1Ingest';
import { hashingEmbedder } from '../../library/embed';
import { productionRegistry } from '../../templates/registry';
import { readTemplate } from '../helpers/templates';

let mf: Miniflare; let raw: Awaited<ReturnType<Miniflare['getD1Database']>>; let db: D1Database; 
let now = 1_800_000_000_000; const cache = new MemoryAssetCache(); const messages: PostdeployMessage[] = [];
const verifier = async (token: string) => token.startsWith('user-') ? `supabase:${token.slice(5)}` : null;
const queue = { send: vi.fn(async (message: PostdeployMessage) => { messages.push(message); }) };
const memory = new MemoryAssetStore();
const worker = createDeployApi({ verifyToken: verifier, now: () => now, store: memory, queue, cache });
const tenant = createTenantRouter({ store: memory, cache });
const jsonRequest = (pathname: string, body?: unknown, token = 'user-owner', method = 'POST') => new Request(`https://api.catalystlab.tech${pathname}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const uploadRequest = (appId: string, versionId: string, file: PublishFile, body: Uint8Array<ArrayBuffer> | string, token = 'user-owner') => new Request(`https://api.catalystlab.tech/api/apps/${appId}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'X-Version-Id': versionId, 'X-File-Path': encodeURIComponent(file.path), 'X-File-Sha256': file.sha256, 'X-File-Size': String(file.size) }, body: typeof body === 'string' ? body : body });
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
function file(name: string, body: string): { meta: PublishFile; bytes: Uint8Array<ArrayBuffer> } { const bytes = new TextEncoder().encode(body); const digest = hash(bytes); return { meta: { path: name, size: bytes.byteLength, sha256: digest, contentType: name.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/javascript' }, bytes }; }
function asset(index: number) { const body = `console.log(${index});`; const digest = hash(body); return file(`assets/app-${index}.${digest.slice(0, 12)}.js`, body); }
const entry = (body = '<!doctype html><html><body>hello</body></html>') => file('index.html', body);
const totals = (files: ReturnType<typeof file>[]) => ({ fileCount: files.length, sizeBytes: files.reduce((sum, item) => sum + item.bytes.byteLength, 0) });
async function app(label = 'publish', token = 'user-owner'): Promise<string> { const response = await worker.fetch(jsonRequest('/api/apps', { subdomain: label }, token), { DB: db }); expect(response.status).toBe(201); return ((await response.json()) as { app: { id: string } }).app.id; }
async function register(appId: string, files: ReturnType<typeof file>[], id = randomUUID(), token = 'user-owner') {
  const response = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { versionId: id, entry: 'index.html', ...totals(files), files: files.slice(0, MANIFEST_CHUNK_SIZE).map((item) => item.meta) }, token), { DB: db });
  expect(response.status).toBe(201);
  for (let index = MANIFEST_CHUNK_SIZE; index < files.length; index += MANIFEST_CHUNK_SIZE) {
    const chunk = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/manifest`, { chunkIndex: index / MANIFEST_CHUNK_SIZE, files: files.slice(index, index + MANIFEST_CHUNK_SIZE).map((item) => item.meta) }, token), { DB: db });
    expect(chunk.status).toBe(200);
  }
  return id;
}
async function upload(appId: string, id: string, item: ReturnType<typeof file>, token = 'user-owner') { return worker.fetch(uploadRequest(appId, id, item.meta, item.bytes, token), { DB: db }); }
async function activate(appId: string, id: string, token = 'user-owner') { return worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/activate`, undefined, token), { DB: db }); }
async function uploadMany(appId: string, id: string, items: ReturnType<typeof file>[]) { for (let index = 0; index < items.length; index += 8) await Promise.all(items.slice(index, index + 8).map(async (item) => expect((await upload(appId, id, item)).status).toBe(200))); }
async function state(id: string) { return raw.prepare('SELECT status, manifest_count, manifest_size, uploaded_count FROM versions WHERE id = ?').bind(id).first(); }
async function migration(file: string) {
  const sql = (await readFile(file, 'utf8')).replace(/^--.*$/gm, '');
  for (const statement of sql.split(/;(?=\s*(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|$))/i).map((item) => item.trim()).filter(Boolean)) await raw.prepare(statement).run();
}

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("ok"); } }', compatibilityDate: '2026-12-08', d1Databases: ['DB'], log: new Log(LogLevel.NONE), telemetry: { enabled: false } }));
  raw = await mf.getD1Database('DB'); db = raw as unknown as D1Database;
  await migration('migrations/0001_init.sql'); await migration('migrations/0006_publish.sql'); await migration('migrations/0007_app_flags.sql'); await migration('migrations/0008_version_template.sql'); await migration('migrations/0009_gate_facts.sql'); await migration('migrations/0004_library.sql'); await migration('migrations/0010_form_submissions.sql'); await migration('migrations/0011_app_form_cap.sql'); await migration('migrations/0012_asset_prefix.sql'); await migration('migrations/0013_refusals.sql');
}, 30_000);
beforeEach(async () => {
  now = 1_800_000_000_000; messages.length = 0; queue.send.mockClear(); cache.clear();
  await raw.batch(['postdeploy_jobs', 'version_manifest', 'manifest_chunks', 'deploy_attempts', 'versions', 'reservations', 'form_submissions', 'generations', 'artifacts', 'apps'].map((table) => raw.prepare(`DELETE FROM ${table}`)));
});
afterAll(async () => { await mf?.dispose(); });

describe('Phase 4 manifest and verified uploads', () => {
  it('revalidates declared and actual counts, paths, hashes and per-file limits', async () => {
    const appId = await app(); const one = entry();
    for (const count of [1500, 1501]) {
      const response = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: count, sizeBytes: 0 }), { DB: db });
      expect(response.status).toBe(400); expect(await response.text()).toContain(`file_count ${count} >= Supabase list cap 1500`);
    }
    const defaultCap = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: 1001, sizeBytes: 0 }), { DB: db });
    expect(await defaultCap.text()).toContain('file_count 1001 exceeds maximum 1000');
    const actualCap = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: 1000, sizeBytes: 0, files: Array.from({ length: 1500 }, () => ({})) }), { DB: db });
    expect(await actualCap.text()).toContain('file_count 1500 >= Supabase list cap 1500');
    const badPath = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: 1, sizeBytes: one.bytes.byteLength, files: [{ ...one.meta, path: '../index.html' }] }), { DB: db });
    expect(badPath.status).toBe(400); expect(await badPath.text()).toContain('invalid path');
    const badHash = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: 1, sizeBytes: one.bytes.byteLength, files: [{ ...one.meta, sha256: 'bad' }] }), { DB: db });
    expect(badHash.status).toBe(400); expect(await badHash.text()).toContain('SHA-256');
    const wrongTotal = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: 1, sizeBytes: one.bytes.byteLength + 1, files: [one.meta] }), { DB: db });
    expect(wrongTotal.status).toBe(400); expect(await wrongTotal.text()).toContain('size_bytes');
    const oversized = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { fileCount: 1, sizeBytes: 5 * 1024 * 1024 + 1, files: [{ ...one.meta, size: 5 * 1024 * 1024 + 1 }] }), { DB: db });
    expect(oversized.status).toBe(400); expect(await oversized.text()).toContain('5 MiB');
  });

  it('rejects mismatched bytes before storage and never activates a partial version', async () => {
    const appId = await app(); const html = entry(); const js = asset(1); const id = await register(appId, [html, js]);
    expect((await upload(appId, id, html)).status).toBe(200);
    const wrong = await worker.fetch(uploadRequest(appId, id, js.meta, 'wrong'), { DB: db });
    expect(wrong.status).toBe(422); expect(await wrong.text()).toContain('size mismatch');
    const sameLength = 'x'.repeat(js.bytes.byteLength); const mismatch = await worker.fetch(uploadRequest(appId, id, js.meta, sameLength), { DB: db });
    expect(mismatch.status).toBe(422); expect(await mismatch.text()).toContain('SHA-256 mismatch');
    expect(await memory.get(`apps/${appId}/${id}/${js.meta.path}`)).toBeNull();
    expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 1 });
    const incomplete = await activate(appId, id);
    expect(incomplete.status).toBe(409); expect(await state(id)).toMatchObject({ status: 'uploaded' });
    expect((await upload(appId, id, js)).status).toBe(200); expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 2 });
    expect((await activate(appId, id)).status).toBe(200); expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 2 });
    expect((await upload(appId, id, js)).status).toBe(200); expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 2 });
  });

  it('does not serve the tenant until explicit activation, even if an upload claims to be last', async () => {
    const appId = await app('explicit'); const html = entry(); const js = asset(1); const id = await register(appId, [html, js]);
    const last = uploadRequest(appId, id, html.meta, html.bytes); last.headers.set('X-Last-File', 'true');
    expect((await worker.fetch(last, { DB: db })).status).toBe(200);
    expect((await activate(appId, id)).status).toBe(409);
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: null, status: 'pending' });
    expect((await tenant.fetch(new Request('https://explicit.catalystlab.tech/'), { DB: db })).status).toBe(404);
    const response = await upload(appId, id, js); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ version: { status: 'uploaded', uploadedCount: 2 } });
    const status = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}`, undefined, 'user-owner', 'GET'), { DB: db }); expect(await status.json()).toMatchObject({ version: { status: 'uploaded' } });
    expect((await tenant.fetch(new Request('https://explicit.catalystlab.tech/'), { DB: db })).status).toBe(404);
    expect(messages).toHaveLength(0);
    expect((await activate(appId, id)).status).toBe(200);
    expect((await tenant.fetch(new Request('https://explicit.catalystlab.tech/'), { DB: db })).status).toBe(200);
    expect(messages).toHaveLength(1);
  });

  it('keeps the upload handler free of apps writes and activation calls', async () => {
    const source = await readFile('src/api/files.ts', 'utf8');
    const uploadHandler = source.slice(source.indexOf('async function upload('), source.indexOf('export async function versionRequest('));
    expect(uploadHandler).toContain('UPDATE versions');
    expect(uploadHandler).not.toMatch(/\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+apps\b/i);
    expect(uploadHandler).not.toMatch(/\b(?:activate|activationStatements|postdeploy)\s*\(/i);
    expect(source.match(/UPDATE\s+apps\b/gi)).toHaveLength(1);
  });

  it('preserves an existing live version while a complete replacement is only uploaded', async () => {
    const appId = await app('replace'); const first = entry('<html>first</html>'); const firstId = await register(appId, [first], 'ffffffff-ffff-4fff-8fff-ffffffffffff');
    await upload(appId, firstId, first); expect((await activate(appId, firstId)).status).toBe(200);
    const second = entry('<html>second</html>'); const secondId = await register(appId, [second], '00000000-0000-4000-8000-000000000000'); await upload(appId, secondId, second);
    expect(await state(secondId)).toMatchObject({ status: 'uploaded' });
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: firstId, status: 'live' });
    const root = await tenant.fetch(new Request('https://replace.catalystlab.tech/'), { DB: db }); expect(await root.text()).toContain('first'); expect(messages).toHaveLength(1);
    expect((await activate(appId, secondId)).status).toBe(200);
    const updated = await tenant.fetch(new Request('https://replace.catalystlab.tech/'), { DB: db }); expect(await updated.text()).toContain('second'); expect(messages).toHaveLength(2);
  });

  it('checks actual verified manifest rows before flipping even if a counter is inconsistent', async () => {
    const appId = await app('counter'); const html = entry(); const js = asset(1); const id = await register(appId, [html, js]);
    await uploadMany(appId, id, [html, js]);
    await raw.prepare('UPDATE version_manifest SET uploaded_at = NULL WHERE version_id = ? AND path = ?').bind(id, js.meta.path).run();
    const response = await activate(appId, id); expect(response.status).toBe(409); expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 2 });
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: null, status: 'pending' });
    expect(messages).toHaveLength(0);
  });

  it('refuses to activate when origin objects are missing, extra or mismatched', async () => {
    const appId = await app('origin-gate'); const html = entry(); const js = asset(1); const id = await register(appId, [html, js]);
    await uploadMany(appId, id, [html, js]);
    const jsKey = `apps/${appId}/${id}/${js.meta.path}`; const extra = `apps/${appId}/${id}/extra.js`;
    await memory.deletePrefix(`apps/${appId}/${id}/`);
    await memory.put(`apps/${appId}/${id}/${html.meta.path}`, html.bytes.buffer, { contentType: html.meta.contentType });
    const missing = await activate(appId, id); expect(missing.status).toBe(409); expect(await missing.text()).toContain('Incomplete: 1/2');
    await memory.put(extra, js.bytes.buffer, { contentType: js.meta.contentType });
    const mismatch = await activate(appId, id); expect(mismatch.status).toBe(409); expect(await mismatch.text()).toContain('Stored objects do not match');
    await memory.deletePrefix(`apps/${appId}/${id}/`);
    await memory.put(`apps/${appId}/${id}/${html.meta.path}`, html.bytes.buffer, { contentType: html.meta.contentType });
    await memory.put(jsKey, js.bytes.buffer, { contentType: js.meta.contentType });
    await memory.put(extra, js.bytes.buffer, { contentType: js.meta.contentType });
    const count = vi.spyOn(memory, 'countObjects').mockResolvedValueOnce(3); try {
      const tooMany = await activate(appId, id); expect(tooMany.status).toBe(409); expect(await tooMany.text()).toContain('Incomplete: 3/2');
    } finally { count.mockRestore(); }
    const extraResponse = await activate(appId, id); expect(extraResponse.status).toBe(409);
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: null, status: 'pending' });
    expect(messages).toHaveLength(0);
  });

  it('makes manifest chunks idempotent and rolls back cross-chunk path conflicts', async () => {
    const appId = await app(); const files = [entry(), ...Array.from({ length: 40 }, (_, index) => asset(index))]; const id = randomUUID();
    const body = { versionId: id, entry: 'index.html', ...totals(files), files: files.slice(0, 40).map((item) => item.meta) };
    expect((await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, body), { DB: db })).status).toBe(201);
    expect((await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, body), { DB: db })).status).toBe(200);
    expect(await state(id)).toMatchObject({ manifest_count: 40 });
    const changed = { ...body, files: files.slice(0, 39).map((item) => item.meta).concat(asset(99).meta) };
    expect((await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, changed), { DB: db })).status).toBe(409);
    const conflict = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/manifest`, { chunkIndex: 1, files: [files[1].meta] }), { DB: db });
    expect(conflict.status).toBe(409); expect(await state(id)).toMatchObject({ manifest_count: 40 });
    expect((await worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/manifest`, { chunkIndex: 1, files: [files[40].meta] }), { DB: db })).status).toBe(200);
    expect(await state(id)).toMatchObject({ manifest_count: 41 });
  });

  it('bounds entry HTML references and inline payloads on the server', async () => {
    const appId = await app('html-gate'); const refs = (count: number) => `<html><body>${Array.from({ length: count }, (_, index) => `<img src="/asset-${index}.png">`).join('')}</body></html>`;
    const forty = entry(refs(40)); const id = await register(appId, [forty]); expect((await upload(appId, id, forty)).status).toBe(200);
    const fortyOne = entry(refs(41)); const second = await register(appId, [fortyOne]); const response = await upload(appId, second, fortyOne); expect(response.status).toBe(400); expect(await response.text()).toContain('maximum 40'); expect(await state(second)).toMatchObject({ status: 'uploaded' });
  });

  it('enforces a five-deploy UTC quota atomically across apps and permits idempotent retries', async () => {
    const appA = await app('quota-a', 'user-quota'); const appB = await app('quota-b', 'user-quota');
    const ids = Array.from({ length: DAILY_DEPLOY_LIMIT + 1 }, () => randomUUID());
    const responses = await Promise.all(ids.map((id, index) => worker.fetch(jsonRequest(`/api/apps/${index % 2 ? appA : appB}/versions`, { versionId: id, fileCount: 1, sizeBytes: 1 }, 'user-quota'), { DB: db })));
    expect(responses.filter((response) => response.status === 201)).toHaveLength(DAILY_DEPLOY_LIMIT);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
    const limited = responses.find((response) => response.status === 429)!; expect(limited.headers.get('retry-after')).toBeTruthy();
    const winner = responses.findIndex((response) => response.status === 201); const retry = await worker.fetch(jsonRequest(`/api/apps/${winner % 2 ? appA : appB}/versions`, { versionId: ids[winner], fileCount: 1, sizeBytes: 1 }, 'user-quota'), { DB: db }); expect(retry.status).toBe(200);
    expect(await raw.prepare("SELECT COUNT(*) AS count FROM deploy_attempts WHERE owner_id = 'supabase:quota'").first()).toEqual({ count: 5 });
    now += 24 * 60 * 60 * 1000;
    expect((await worker.fetch(jsonRequest(`/api/apps/${appA}/versions`, { fileCount: 1, sizeBytes: 1 }, 'user-quota'), { DB: db })).status).toBe(201);
  });
});

describe('Phase 4 queue and end-to-end local publishing', () => {
  it('leaves upload #47 failed in uploaded state, then activates atomically only on explicit request', async () => {
    const appId = await app(); const files = [entry(), ...Array.from({ length: 199 }, (_, index) => asset(index))]; const id = await register(appId, files);
    const original = memory.put.bind(memory); const put = vi.spyOn(memory, 'put').mockImplementation(async (key, body, opts) => { if (key.endsWith(files[46].meta.path)) throw new Error('simulated upload failure'); return original(key, body, opts); });
    await uploadMany(appId, id, files.slice(0, 46));
    expect((await upload(appId, id, files[46])).status).toBe(502);
    expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 46 });
    expect((await activate(appId, id)).status).toBe(409);
    expect(await raw.prepare('SELECT current_version FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: null });
    expect(await raw.prepare('SELECT COUNT(*) AS count FROM postdeploy_jobs').first()).toEqual({ count: 0 });
    put.mockRestore();
    await uploadMany(appId, id, files.slice(46));
    expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 200 });
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: null, status: 'pending' });
    expect((await tenant.fetch(new Request('https://publish.catalystlab.tech/'), { DB: db })).status).toBe(404);
    expect(await raw.prepare('SELECT COUNT(*) AS count FROM postdeploy_jobs').first()).toEqual({ count: 0 });
    expect((await activate(appId, id)).status).toBe(200);
    expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 200 });
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: id, status: 'live' });
    expect(messages).toHaveLength(1);
    const root = await tenant.fetch(new Request('https://publish.catalystlab.tech/'), { DB: db }); expect(root.status).toBe(200); expect(await root.text()).toContain('hello');
    const head = await tenant.fetch(new Request('https://publish.catalystlab.tech/index.html', { method: 'HEAD' }), { DB: db }); expect(head.status).toBe(200); expect(await head.text()).toBe('');
  }, 60_000);

  it('does not let an older explicit activation overwrite a newer active version', async () => {
    const appId = await app('ordering'); const first = entry('<html>first</html>'); const firstId = await register(appId, [first]); now++;
    const second = entry('<html>second</html>'); const secondId = await register(appId, [second]);
    expect((await upload(appId, secondId, second)).status).toBe(200); expect((await upload(appId, firstId, first)).status).toBe(200);
    expect(await state(firstId)).toMatchObject({ status: 'uploaded' }); expect(await state(secondId)).toMatchObject({ status: 'uploaded' });
    expect((await activate(appId, secondId)).status).toBe(200);
    expect((await activate(appId, firstId)).status).toBe(409);
    expect(await state(firstId)).toMatchObject({ status: 'superseded' }); expect(await state(secondId)).toMatchObject({ status: 'active' });
    expect(await raw.prepare('SELECT current_version FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: secondId });
  });

  it('serializes concurrent explicit activations and dispatches only once', async () => {
    const appId = await app('concurrent-activation'); const html = entry(); const id = await register(appId, [html]); await upload(appId, id, html);
    const responses = await Promise.all([activate(appId, id), activate(appId, id)]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 1 });
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: id, status: 'live' });
    expect(messages).toHaveLength(1);
  });

  it('purges and warms safely twice, retries failed warm, and ignores a completed duplicate', async () => {
    const appId = await app('queue-test'); const html = entry(); const id = await register(appId, [html]); expect((await upload(appId, id, html)).status).toBe(200);
    expect(messages).toHaveLength(0); expect((await activate(appId, id)).status).toBe(200);
    const job = messages[0]; const hostname = 'queue-test.catalystlab.tech';
    await cache.put(routeCacheKey(hostname), new Response('stale')); await cache.put(rootCacheKey(hostname), new Response('stale'));
    await purgeHostname(cache, hostname); await purgeHostname(cache, hostname);
    expect(await cache.match(routeCacheKey(hostname))).toBeUndefined(); expect(await cache.match(rootCacheKey(hostname))).toBeUndefined();
    const warm = vi.fn().mockResolvedValueOnce(new Response('retry', { status: 503 })).mockResolvedValue(new Response('warm'));
    await expect(processPostdeploy(job, { db, cache, fetch: warm, now: () => now })).rejects.toThrow('503');
    expect(await raw.prepare('SELECT completed_at FROM postdeploy_jobs WHERE version_id = ?').bind(id).first()).toEqual({ completed_at: null });
    await processPostdeploy(job, { db, cache, fetch: warm, now: () => now }); await processPostdeploy(job, { db, cache, fetch: warm, now: () => now });
    expect(warm).toHaveBeenCalledTimes(2); expect(await raw.prepare('SELECT completed_at FROM postdeploy_jobs WHERE version_id = ?').bind(id).first()).toEqual({ completed_at: now });
  });

  it('drops the cached entry document of the outgoing version at activation, and the new version serves', async () => {
    const appId = await app('html-purge');
    const v1 = entry('<html>version one</html>'); const v1Id = await register(appId, [v1]); expect((await upload(appId, v1Id, v1)).status).toBe(200);
    expect((await activate(appId, v1Id)).status).toBe(200);
    const v1Doc = cacheKey(assetKey(appId, v1Id, 'index.html'));
    // Production wiring: the router reads through the caching decorator over the same cache the deploy API purges.
    const cachedTenant = createTenantRouter({ store: new CachedAssetStore(memory, { cache, egress: NOOP_ASSET_EGRESS }), cache });
    expect(await (await cachedTenant.fetch(new Request('https://html-purge.catalystlab.tech/'), { DB: db })).text()).toContain('version one');
    expect(await cache.match(v1Doc)).toBeDefined();
    now++;
    const v2 = entry('<html>version two</html>'); const v2Id = await register(appId, [v2]); expect((await upload(appId, v2Id, v2)).status).toBe(200);
    expect((await activate(appId, v2Id)).status).toBe(200);
    // The activation purge must have removed the outgoing HTML key; otherwise the old document lives on for up to 10 s after success.
    expect(await cache.match(v1Doc)).toBeUndefined();
    expect(await (await cachedTenant.fetch(new Request('https://html-purge.catalystlab.tech/'), { DB: db })).text()).toContain('version two');
  });

  it('retains a failed queue dispatch in the outbox and retries it idempotently', async () => {
    const appId = await app('queue-failure'); const html = entry(); const id = await register(appId, [html]); queue.send.mockRejectedValueOnce(new Error('queue unavailable'));
    expect((await upload(appId, id, html)).status).toBe(200); expect(messages).toHaveLength(0);
    const response = await activate(appId, id); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ version: { status: 'active' }, postdeploy: 'pending' });
    expect(await raw.prepare('SELECT sent_at FROM postdeploy_jobs WHERE version_id = ?').bind(id).first()).toEqual({ sent_at: null });
    expect((await upload(appId, id, html)).status).toBe(200); expect(messages).toHaveLength(0);
    const retry = await activate(appId, id); expect(retry.status).toBe(200); expect(await retry.json()).toMatchObject({ postdeploy: 'queued' });
    expect(messages).toHaveLength(1);
  });

  it('runs the CLI through real local D1 with an in-memory asset store, 200 files and fewer than 250 requests', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'clab-publish-')); try {
      await mkdir(path.join(directory, 'assets')); const files = [entry(), ...Array.from({ length: 199 }, (_, index) => asset(index))];
      for (const item of files) await writeFile(path.join(directory, ...item.meta.path.split('/')), item.bytes);
      const origin = new MemoryAssetStore(); const store = createAssetStore({ ASSET_STORE: 'memory' }, { cache, memory: origin, egress: NOOP_ASSET_EGRESS }); const count = vi.spyOn(store, 'countObjects');
      const api = createDeployApi({ verifyToken: verifier, now: () => now, store, queue, cache }); const router = createTenantRouter({ store, cache });
      let lastUploadAt = 0; let liveAfterFinalUpload = Infinity; let beforeActivation: number | undefined; let activationStatus: number | undefined; let lastUploadStatus: string | undefined;
      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init); const pathname = new URL(request.url).pathname;
        if (pathname.endsWith('/activate')) {
          const id = pathname.split('/').at(-2)!;
          expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 200 });
          expect(await raw.prepare('SELECT current_version, status FROM apps WHERE subdomain = ?').bind('cli-local').first()).toEqual({ current_version: null, status: 'pending' });
          expect(messages).toHaveLength(0); expect(count).not.toHaveBeenCalled();
          beforeActivation = (await router.fetch(new Request('https://cli-local.catalystlab.tech/'), { DB: db })).status;
          expect(beforeActivation).toBe(404);
        }
        const response = await api.fetch(request, { DB: db });
        if (pathname.endsWith('/files')) {
          lastUploadAt = performance.now();
          if (response.ok) lastUploadStatus = ((await response.clone().json()) as { version: { status: string } }).version.status;
        }
        if (pathname.endsWith('/activate')) {
          activationStatus = response.status;
          expect(activationStatus).toBe(200);
          const root = await router.fetch(new Request('https://cli-local.catalystlab.tech/'), { DB: db });
          if (root.status === 200) liveAfterFinalUpload = performance.now() - lastUploadAt;
        }
        return response;
      });
      const result = await deploy({ source: directory, subdomain: 'cli-local', token: 'user-cli', fetch: fetcher, concurrency: 8 });
      expect('requests' in result && result.requests).toBe(207); expect('status' in result && result.status).toBe('active');
      if (!('appId' in result)) throw new Error('Expected deploy result');
      expect(lastUploadStatus).toBe('uploaded'); expect(beforeActivation).toBe(404); expect(activationStatus).toBe(200);
      expect(count).toHaveBeenCalledOnce(); expect(count).toHaveBeenCalledWith(`apps/${result.appId}/${result.versionId}/`, files.map((item) => item.meta.path).sort());
      expect(await state(result.versionId)).toMatchObject({ status: 'active', uploaded_count: 200 });
      const root = await router.fetch(new Request('https://cli-local.catalystlab.tech/'), { DB: db }); expect(root.status).toBe(200); expect(await root.text()).toContain('hello');
      expect(liveAfterFinalUpload).toBeLessThan(5000); // Local Miniflare timing only; not edge propagation or CPU proof.
      expect(await origin.head(`apps/${result.appId}/${result.versionId}/index.html`)).not.toBeNull();
      expect(messages).toHaveLength(1);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 60_000);
});

describe('Phase 5 suspension', () => {
  it('returns 451 after a cache purge, and an owner deploy cannot flip a suspended app live', async () => {
    const appId = await app('suspendme'); const html = entry('<html>live</html>'); const id = await register(appId, [html]);
    await upload(appId, id, html); expect((await activate(appId, id)).status).toBe(200);
    expect((await tenant.fetch(new Request('https://suspendme.catalystlab.tech/'), { DB: db })).status).toBe(200);
    expect(await suspendApp(db, cache, 'suspendme', now)).toEqual({ suspended: true, purged: true });
    const blocked = await tenant.fetch(new Request('https://suspendme.catalystlab.tech/'), { DB: db });
    expect(blocked.status).toBe(451);
    expect(blocked.headers.get('x-robots-tag')).toContain('noindex');
    const newer = entry('<html>v2</html>'); const v2 = await register(appId, [newer]); await uploadMany(appId, v2, [newer]);
    expect((await activate(appId, v2)).status).toBe(409);
    expect(await raw.prepare('SELECT status, current_version FROM apps WHERE id = ?').bind(appId).first()).toEqual({ status: 'suspended', current_version: id });
    expect((await tenant.fetch(new Request('https://suspendme.catalystlab.tech/'), { DB: db })).status).toBe(451);
  });

  it('does not flip to live when suspension lands between precheck and batch', async () => {
    const appId = await app('racegate');
    const first = entry('<html>one</html>'); const v1 = await register(appId, [first]); await upload(appId, v1, first);
    expect((await activate(appId, v1)).status).toBe(200);
    const second = entry('<html>two</html>'); const v2 = await register(appId, [second]); await upload(appId, v2, second);
    // countObjects runs after the precheck and before the activation batch: the suspension lands exactly in that window.
    const racingStore = Object.assign(Object.create(memory) as MemoryAssetStore, {
      countObjects: async (prefix: string, paths?: readonly string[]) => { expect((await suspendApp(db, cache, 'racegate', now)).suspended).toBe(true); return memory.countObjects(prefix, paths); },
    });
    const racing = createDeployApi({ verifyToken: verifier, now: () => now, store: racingStore, queue, cache });
    const response = await racing.fetch(jsonRequest(`/api/apps/${appId}/versions/${v2}/activate`, undefined, 'user-owner'), { DB: db });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'App is suspended.' });
    expect(await raw.prepare('SELECT status, current_version FROM apps WHERE id = ?').bind(appId).first()).toEqual({ status: 'suspended', current_version: v1 });
    expect(await raw.prepare('SELECT status FROM versions WHERE id = ?').bind(v1).first()).toEqual({ status: 'active' });
    expect(await state(v2)).toMatchObject({ status: 'uploaded' });
  });

  it('is a no-op for an app that is not live', async () => {
    await app('neverlive');
    expect(await suspendApp(db, cache, 'neverlive', now)).toEqual({ suspended: false, purged: true });
  });
});

describe('Phase 13 publish gate at activation', () => {
  // Shared fixtures with the static gate unit tests: GOOD passes contrast, BAD fails it.
  const G = palettes.gateFixtures;
  const root = (bg: string, text: string, muted: string, brand: string) => `:root{--color-bg:${bg};--color-text:${text};--color-muted:${muted};--color-brand:${brand}}`;
  const GOOD = root(G.paper, G.body, G.muted, G.navy);
  const BAD = root(G.paper, G.faint, G.faint, G.navy);
  const page = (head: string) => `<!doctype html><html><head>${head}</head><body>hello</body></html>`;
  // Non-HTML assets must carry a content hash in their name, as the manifest rules require.
  const hashed = (stem: string, ext: string, body: string) => file(`assets/${stem}.${hash(body).slice(0, 12)}.${ext}`, body);
  // Distinct SHA-256 blocks, base64-encoded: no repeats to gzip away. Each 1000 blocks is about 43 KB of gzipped text.
  const incompressible = (blocks: number) => Buffer.concat(Array.from({ length: blocks }, (_, block) => createHash('sha256').update(String(block)).digest())).toString('base64');

  async function registerWithTemplate(appId: string, files: ReturnType<typeof file>[], templateId: string | undefined) {
    const id = randomUUID();
    const body: Record<string, unknown> = { versionId: id, entry: 'index.html', ...totals(files), files: files.map((item) => item.meta) };
    if (templateId !== undefined) body.templateId = templateId;
    const response = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, body), { DB: db });
    return { id, response };
  }

  async function blockedGates(response: Response): Promise<string[]> {
    expect(response.status).toBe(422);
    return ((await response.json()) as { gates: { gate: string }[] }).gates.map((gate) => gate.gate);
  }

  it('activates a template-built version whose text and budgets pass', async () => {
    const appId = await app('gate-pass');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    const style = hashed('style', 'css', GOOD);
    const { id, response } = await registerWithTemplate(appId, [html, style], 'static.blog.v1');
    expect(response.status, await response.clone().text()).toBe(201);
    await uploadMany(appId, id, [html, style]);
    const activated = await activate(appId, id);
    expect(activated.status).toBe(200);
    expect(((await activated.json()) as { version: { status: string; templateId: string } }).version).toMatchObject({ status: 'active', templateId: 'static.blog.v1' });
  });

  it('refuses a template-built version that fails contrast, and never flips it live', async () => {
    const appId = await app('gate-fail');
    const html = file('index.html', page(`<link rel="stylesheet" href="x">`));
    const style = hashed('style', 'css', BAD);
    const { id } = await registerWithTemplate(appId, [html, style], 'static.blog.v1');
    await uploadMany(appId, id, [html, style]);
    const gates = await blockedGates(await activate(appId, id));
    expect(gates).toContain('contrast');
    expect(((await state(id)) as { status?: string } | null)?.status).not.toBe('active');
  });

  it('enforces the declared JS budget of the template at publish, not a fixed default', async () => {
    const appId = await app('gate-budget');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    const script = hashed('app', 'js', incompressible(2000));
    const { id, response } = await registerWithTemplate(appId, [html, script], 'static.blog.v1');
    expect(response.status, await response.clone().text()).toBe(201);
    await uploadMany(appId, id, [html, script]);
    expect(await blockedGates(await activate(appId, id))).toEqual(['js-budget']);
  });

  it('runs no contrast gate on versions that were not built from a template', async () => {
    const appId = await app('gate-none');
    const html = file('index.html', page(`<link rel="stylesheet" href="x">`));
    const style = hashed('style', 'css', BAD);
    const { id, response } = await registerWithTemplate(appId, [html, style], undefined);
    expect(response.status).toBe(201);
    await uploadMany(appId, id, [html, style]);
    expect((await activate(appId, id)).status).toBe(200);
  });

  it('budget-gates an untemplated upload: a bundle over the 200 KiB platform ceiling is refused by name', async () => {
    const appId = await app('gate-untemplated-js');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    // About 340 KB of incompressible base64 text, which gzips above the 200 KiB ceiling.
    const script = hashed('app', 'js', incompressible(8000));
    const { id, response } = await registerWithTemplate(appId, [html, script], undefined);
    expect(response.status, await response.clone().text()).toBe(201);
    await uploadMany(appId, id, [html, script]);
    expect(await blockedGates(await activate(appId, id))).toEqual(['js-budget']);
  });

  it('measures weight, not size: a large but compressible untemplated data file is not refused', async () => {
    const appId = await app('gate-untemplated-data');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    // 3 MB of repeated text. It is a non-script asset, and its gzip size is tiny, so no budget applies to it.
    const data = hashed('data', 'json', '{"row":1},'.repeat(300_000));
    const { id, response } = await registerWithTemplate(appId, [html, data], undefined);
    expect(response.status, await response.clone().text()).toBe(201);
    await uploadMany(appId, id, [html, data]);
    expect((await activate(appId, id)).status).toBe(200);
  });

  it('records measured facts with uploaded_at, so activation has something to decide from', async () => {
    const appId = await app('gate-facts');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    const { id } = await registerWithTemplate(appId, [html], undefined);
    await uploadMany(appId, id, [html]);
    const row = await raw.prepare('SELECT gate_facts FROM version_manifest WHERE version_id = ? AND path = ?').bind(id, 'index.html').first<{ gate_facts: string | null }>();
    expect(JSON.parse(row!.gate_facts!)).toMatchObject({ js: 0, colours: { '--color-bg': [G.paper] } });
  });

  it('refuses a version whose files were uploaded before measurement existed, rather than guessing', async () => {
    const appId = await app('gate-legacy');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    const { id } = await registerWithTemplate(appId, [html], undefined);
    await uploadMany(appId, id, [html]);
    await raw.prepare('UPDATE version_manifest SET gate_facts = NULL WHERE version_id = ?').bind(id).run();
    expect((await activate(appId, id)).status).toBe(409);
  });

  it('activation reads nothing from asset storage, for templated and untemplated versions alike', async () => {
    const reads = { count: 0 };
    const counting: AssetStore = {
      put: (key, body, opts) => memory.put(key, body, opts),
      get: (key, range, options) => { reads.count += 1; return memory.get(key, range, options); },
      head: (key, options) => memory.head(key, options),
      countObjects: (prefix, expected) => memory.countObjects!(prefix, expected),
      deletePrefix: (prefix) => memory.deletePrefix(prefix),
    };
    const countingWorker = createDeployApi({ verifyToken: verifier, now: () => now, store: counting, queue, cache });
    const appId = await app('gate-no-reads');
    const html = file('index.html', page(`<style>${GOOD}</style>`));
    const style = hashed('style', 'css', GOOD);
    const id = randomUUID();
    const created = await countingWorker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { versionId: id, entry: 'index.html', templateId: 'static.blog.v1', ...totals([html, style]), files: [html.meta, style.meta] }), { DB: db });
    expect(created.status, await created.clone().text()).toBe(201);
    for (const item of [html, style]) expect((await countingWorker.fetch(uploadRequest(appId, id, item.meta, item.bytes), { DB: db })).status).toBe(200);
    reads.count = 0;
    const activated = await countingWorker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/activate`), { DB: db });
    expect(activated.status).toBe(200);
    expect(reads.count).toBe(0);
  });

  it('rejects an unknown template at registration', async () => {
    const appId = await app('gate-unknown');
    const { response } = await registerWithTemplate(appId, [file('index.html', page(''))], 'static.nope.v1');
    expect(response.status).toBe(400);
  });

  it('refuses to re-register an existing version under a different template', async () => {
    const appId = await app('gate-switch');
    const html = file('index.html', page(''));
    const id = randomUUID();
    const first = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { versionId: id, entry: 'index.html', ...totals([html]), templateId: 'static.blog.v1', files: [html.meta] }), { DB: db });
    expect(first.status).toBe(201);
    const second = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions`, { versionId: id, entry: 'index.html', ...totals([html]), templateId: 'static.landing.v1', files: [html.meta] }), { DB: db });
    expect(second.status).toBe(409);
  });
});

describe('Generated site: generate, render, gate, publish, serve, form', () => {
  it('publishes a recorded portfolio through the real API and serves it, and the contact form stores one submission', async () => {
    const rec = (recordings as any)[normalizePrompt('portfolio for a photographer')];
    const models: ModelStages = {
      intent: async () => ({ raw: rec.intent.raw, tokensIn: 10, tokensOut: 5 }),
      content: async () => ({ slots: rec.content.slots, lists: rec.content.lists, tokensIn: 20, tokensOut: 8 }),
      polish: async () => ({ replacements: rec.polish.replacements, tokensIn: 3, tokensOut: 2 }),
    };
    const generated = await generate('portfolio for a photographer', models);
    if (generated.status !== 'generated') throw new Error(`expected a generation, got ${generated.status}`);
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return worker.fetch(request, { DB: db });
    });
    const outcome = await publishGeneration({
      generation: generated.generation,
      template: readTemplate('static.portfolio.v1').render,
      assets: {
        urls: { image: 'https://images.example/hero.jpg', portrait: 'https://images.example/ana.jpg' },
        listUrls: { projects: [1, 2, 3].map((n) => ({ src: `https://images.example/work-${n}.jpg` })), links: [{ href: '#projects' }, { href: '#contact' }] },
      },
      ownerId: 'supabase:owner', token: 'user-owner', subdomain: 'ana-e2e', fetch: fetcher as unknown as typeof globalThis.fetch,
      db: raw as unknown as D1Database,
      library: { store: d1IngestStore(raw as unknown as D1Database, memory, () => now), embedder: hashingEmbedder(256), brief: 'portfolio for a photographer', projectName: 'Ana Studio' },
    });
    expect(outcome).toMatchObject({ status: 'published' });
    if (outcome.status !== 'published') throw new Error(JSON.stringify(outcome));
    expect(outcome.ratio).toEqual({ touched: 1, rewritten: 0, ratio: 0 });
    expect(await state(outcome.versionId)).toMatchObject({ status: 'active' });
    expect(await raw.prepare('SELECT template_id FROM versions WHERE id = ?').bind(outcome.versionId).first()).toEqual({ template_id: 'static.portfolio.v1' });
    expect(await raw.prepare('SELECT status, rewrite_ratio FROM generations ORDER BY created_at DESC LIMIT 1').first()).toEqual({ status: 'published', rewrite_ratio: 0 });

    const page = await tenant.fetch(new Request('https://ana-e2e.catalystlab.tech/'), { DB: db });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('action="/__forms/contact"');
    expect(html).toContain('https://images.example/hero.jpg');

    // Capture ran after activation: one staging row per section, none a variant of another.
    if (outcome.captured === null || 'error' in outcome.captured) throw new Error(`capture did not run: ${JSON.stringify(outcome.captured)}`);
    const sectionCount = outcome.captured.inserted.length;
    expect(sectionCount).toBeGreaterThanOrEqual(5);
    expect(outcome.captured.variants).toEqual([]);
    const firstRows = await raw.prepare("SELECT id, parent_id, status, json_extract(provenance, '$.embedder') AS embedder FROM artifacts ORDER BY id").all<{ id: string; parent_id: string | null; status: string; embedder: string }>();
    expect(firstRows.results).toHaveLength(sectionCount);
    expect(firstRows.results.every((row) => row.status === 'staging' && row.parent_id === null && row.embedder === 'hashing-256')).toBe(true);

    // The same generation published again: every section is near-exact to the first, so each is a variant, not a sibling.
    const again = await publishGeneration({
      generation: generated.generation,
      template: readTemplate('static.portfolio.v1').render,
      assets: {
        urls: { image: 'https://images.example/hero.jpg', portrait: 'https://images.example/ana.jpg' },
        listUrls: { projects: [1, 2, 3].map((n) => ({ src: `https://images.example/work-${n}.jpg` })), links: [{ href: '#projects' }, { href: '#contact' }] },
      },
      ownerId: 'supabase:owner', token: 'user-owner', subdomain: 'ana-e2e-2', fetch: fetcher as unknown as typeof globalThis.fetch,
      db: raw as unknown as D1Database,
      library: { store: d1IngestStore(raw as unknown as D1Database, memory, () => now), embedder: hashingEmbedder(256), brief: 'portfolio for a photographer', projectName: 'Ana Studio' },
    });
    expect(again.status).toBe('published');
    const second = (again as Extract<PublishOutcome, { status: 'published' }>).captured;
    if (second === null || 'error' in second) throw new Error(`second capture did not run: ${JSON.stringify(second)}`);
    expect(second.inserted).toEqual([]);
    expect(second.variants).toHaveLength(sectionCount);
    const firstIds = new Set(firstRows.results.map((row) => row.id));
    expect(second.variants.every((variant) => firstIds.has(variant.parentId))).toBe(true);
    const total = await raw.prepare('SELECT COUNT(*) AS n FROM artifacts WHERE parent_id IS NOT NULL').first<{ n: number }>();
    expect(total?.n).toBe(sectionCount);

    // A different embedder (64 dimensions, another name) sees none of the 256-dimension rows: no variants, all siblings.
    const other = await publishGeneration({
      generation: generated.generation,
      template: readTemplate('static.portfolio.v1').render,
      assets: {
        urls: { image: 'https://images.example/hero.jpg', portrait: 'https://images.example/ana.jpg' },
        listUrls: { projects: [1, 2, 3].map((n) => ({ src: `https://images.example/work-${n}.jpg` })), links: [{ href: '#projects' }, { href: '#contact' }] },
      },
      ownerId: 'supabase:owner', token: 'user-owner', subdomain: 'ana-e2e-3', fetch: fetcher as unknown as typeof globalThis.fetch,
      db: raw as unknown as D1Database,
      library: { store: d1IngestStore(raw as unknown as D1Database, memory, () => now), embedder: hashingEmbedder(64), brief: 'portfolio for a photographer', projectName: 'Ana Studio' },
    });
    const third = (other as Extract<PublishOutcome, { status: 'published' }>).captured;
    if (third === null || 'error' in third) throw new Error(`third capture did not run: ${JSON.stringify(third)}`);
    expect(third.variants).toEqual([]);
    expect(third.inserted).toHaveLength(sectionCount);

    const token = `e2e-${randomUUID()}`;
    const post = await tenant.fetch(new Request('https://ana-e2e.catalystlab.tech/__forms/contact', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'Rafi', email: 'rafi@example.com', message: token, next: '/#contact' }),
    }), { DB: db });
    expect(post.status).toBe(303);
    expect(post.headers.get('Location')).toBe('/#contact?sent=1');
    const stored = await raw.prepare('SELECT COUNT(*) AS n FROM form_submissions WHERE payload LIKE ?').bind(`%${token}%`).first<{ n: number }>();
    expect(stored?.n).toBe(1);
  }, 60_000);
});

describe('POST /api/generate through the worker: the whole flow', () => {
  const assets = {
    urls: { image: 'https://images.example/hero.jpg', portrait: 'https://images.example/ana.jpg' },
    listUrls: { projects: [1, 2, 3].map((n) => ({ src: `https://images.example/work-${n}.jpg` })), links: [{ href: '#projects' }, { href: '#contact' }] },
  };
  const recordedModels = (): ModelStages => {
    const rec = (recordings as any)[normalizePrompt('portfolio for a photographer')];
    return {
      intent: async () => ({ raw: rec.intent.raw, tokensIn: 10, tokensOut: 5 }),
      content: async () => ({ slots: rec.content.slots, lists: rec.content.lists, tokensIn: 20, tokensOut: 8 }),
      polish: async () => ({ replacements: rec.polish.replacements, tokensIn: 3, tokensOut: 2 }),
    };
  };
  const generator = (models: ModelStages | null) => createDeployApi({
    verifyToken: verifier, now: () => now, store: memory, queue, cache, models,
    registry: productionRegistry,
    embedder: hashingEmbedder(256),
  });
  const generateRequestFor = (subdomain: string, token = 'user-owner') => new Request('https://api.catalystlab.tech/api/generate', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ prompt: 'portfolio for a photographer', subdomain, assets }),
  });

  it('answers 503 naming the model binding when no model is configured, and publishes nothing', async () => {
    const response = await generator(null).fetch(generateRequestFor('ana-unmodelled'), { DB: db });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the generation model binding (AI) is not bound');
    expect(await raw.prepare('SELECT COUNT(*) AS n FROM apps WHERE subdomain = ?').bind('ana-unmodelled').first()).toEqual({ n: 0 });
  });

  it('a prompt no template can serve is refused with 422 and recorded with its stage, not discarded', async () => {
    const request = new Request('https://api.catalystlab.tech/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-owner' },
      body: JSON.stringify({ prompt: 'a single page app with login and a database', subdomain: 'ana-refused' }),
    });
    const models = { intent: vi.fn(), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages;
    const response = await generator(models).fetch(request, { DB: db });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ status: 'refused', stage: 'select' });
    const row = await raw.prepare("SELECT status, refusal_stage, refusal_reason, owner_id, prompt_hash FROM generations WHERE owner_id = 'supabase:owner' AND status = 'refused'").first<{ status: string; refusal_stage: string; refusal_reason: string; owner_id: string; prompt_hash: string }>();
    expect(row).toMatchObject({ status: 'refused', refusal_stage: 'select', owner_id: 'supabase:owner' });
    expect(row?.prompt_hash).not.toContain('single page');
    expect(row?.refusal_reason).toBeTruthy();
  });

  it('answers 401 without a token, before any model is called', async () => {
    const models = { intent: vi.fn(), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages;
    const request = new Request('https://api.catalystlab.tech/api/generate', { method: 'POST', body: '{}' });
    const response = await generator(models).fetch(request, { DB: db });
    expect(response.status).toBe(401);
    expect(models.intent).not.toHaveBeenCalled();
  });

  it('generates, renders, gates, publishes, captures; the page is served and the captured bodies are in storage', async () => {
    const response = await generator(recordedModels()).fetch(generateRequestFor('ana-gen'), { DB: db });
    const body = await response.json() as { ok: boolean; url: string; generationId: string; rewriteRatio: number; captured: { status: string; inserted: number; variants: number } };
    expect(response.status).toBe(201);
    expect(body).toMatchObject({ ok: true, url: 'https://ana-gen.catalystlab.tech', rewriteRatio: 0, captured: { status: 'captured', variants: 0 } });
    expect(body.generationId).toMatch(/^[0-9a-f-]{36}$/);

    const page = await tenant.fetch(new Request('https://ana-gen.catalystlab.tech/'), { DB: db });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('https://images.example/hero.jpg');

    const rows = await raw.prepare('SELECT id, asset_prefix FROM artifacts WHERE status = ? ORDER BY id').bind('staging').all<{ id: string; asset_prefix: string }>();
    expect(rows.results).toHaveLength(body.captured.inserted);
    for (const row of rows.results) {
      expect(row.asset_prefix).toBe(`library/${row.id}/`);
      const stored = await memory.get(bodyKey(row.asset_prefix));
      expect(stored).not.toBeNull();
      const text = await new Response(stored!.body).text();
      // The scrubber keeps structure and strips attributes it does not allow (data-section among them).
      expect(text).toMatch(/^<(section|footer)\b/);
      expect(text).not.toContain('ana-gen');
    }
    const generation = await raw.prepare('SELECT status FROM generations WHERE id = ?').bind(body.generationId).first();
    expect(generation).toEqual({ status: 'published' });
  });
});
