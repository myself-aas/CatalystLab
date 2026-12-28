// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Log, LogLevel, Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1Database } from '../../api/apps';
import { createDeployApi } from '../../workers/deploy-api';
import { createTenantRouter } from '../../workers/tenant-router';
import { MemoryAssetCache, MemoryAssetStore } from '../../storage/memory';
import { createAssetStore } from '../../storage/factory';
import type { R2Binding } from '../../storage/r2';
import type { PublishFile } from '../../storage/publishManifest';
import { DAILY_DEPLOY_LIMIT, MANIFEST_CHUNK_SIZE } from '../../storage/publishManifest';
import { processPostdeploy, purgeHostname, rootCacheKey, routeCacheKey, type PostdeployMessage } from '../../queue/postdeploy';
import { deploy } from '../../../packages/cli/src/deploy';

let mf: Miniflare; let raw: Awaited<ReturnType<Miniflare['getD1Database']>>; let db: D1Database; let r2: R2Binding;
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
async function uploadMany(appId: string, id: string, items: ReturnType<typeof file>[]) { for (let index = 0; index < items.length; index += 8) await Promise.all(items.slice(index, index + 8).map(async (item) => expect((await upload(appId, id, item)).status).toBe(200))); }
async function state(id: string) { return raw.prepare('SELECT status, manifest_count, manifest_size, uploaded_count FROM versions WHERE id = ?').bind(id).first(); }
async function migration(file: string) {
  const sql = (await readFile(file, 'utf8')).replace(/^--.*$/gm, '');
  for (const statement of sql.split(/;(?=\s*(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|$))/i).map((item) => item.trim()).filter(Boolean)) await raw.prepare(statement).run();
}

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("ok"); } }', compatibilityDate: '2026-12-08', d1Databases: ['DB'], r2Buckets: ['R2_ASSETS'], log: new Log(LogLevel.NONE), telemetry: { enabled: false } }));
  raw = await mf.getD1Database('DB'); db = raw as unknown as D1Database; r2 = await mf.getR2Bucket('R2_ASSETS') as unknown as R2Binding;
  await migration('migrations/0001_init.sql'); await migration('migrations/0006_publish.sql');
}, 30_000);
beforeEach(async () => {
  now = 1_800_000_000_000; messages.length = 0; queue.send.mockClear(); cache.clear();
  await raw.batch(['postdeploy_jobs', 'version_manifest', 'manifest_chunks', 'deploy_attempts', 'versions', 'reservations', 'apps'].map((table) => raw.prepare(`DELETE FROM ${table}`)));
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
    const activate = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/activate`), { DB: db });
    expect(activate.status).toBe(409); expect(await state(id)).toMatchObject({ status: 'uploaded' });
    expect((await upload(appId, id, js)).status).toBe(200); expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 2 });
    expect((await upload(appId, id, js)).status).toBe(200); expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 2 });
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
  it('leaves upload #47 failed in uploaded state, then activates atomically and serves the tenant', async () => {
    const appId = await app(); const files = [entry(), ...Array.from({ length: 199 }, (_, index) => asset(index))]; const id = await register(appId, files);
    const original = memory.put.bind(memory); const put = vi.spyOn(memory, 'put').mockImplementation(async (key, body, opts) => { if (key.endsWith(files[46].meta.path)) throw new Error('simulated upload failure'); return original(key, body, opts); });
    await uploadMany(appId, id, files.slice(0, 46));
    expect((await upload(appId, id, files[46])).status).toBe(502);
    expect(await state(id)).toMatchObject({ status: 'uploaded', uploaded_count: 46 });
    expect(await raw.prepare('SELECT current_version FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: null });
    expect(await raw.prepare('SELECT COUNT(*) AS count FROM postdeploy_jobs').first()).toEqual({ count: 0 });
    put.mockRestore();
    await uploadMany(appId, id, files.slice(46));
    expect(await state(id)).toMatchObject({ status: 'active', uploaded_count: 200 });
    expect(await raw.prepare('SELECT current_version, status FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: id, status: 'live' });
    expect(messages).toHaveLength(1);
    const root = await tenant.fetch(new Request('https://publish.catalystlab.tech/'), { DB: db }); expect(root.status).toBe(200); expect(await root.text()).toContain('hello');
    const head = await tenant.fetch(new Request('https://publish.catalystlab.tech/index.html', { method: 'HEAD' }), { DB: db }); expect(head.status).toBe(200); expect(await head.text()).toBe('');
  }, 60_000);

  it('does not let an older concurrent completion overwrite a newer active version', async () => {
    const appId = await app('ordering'); const first = entry('<html>first</html>'); const firstId = await register(appId, [first]); now++;
    const second = entry('<html>second</html>'); const secondId = await register(appId, [second]);
    expect((await upload(appId, secondId, second)).status).toBe(200); expect((await upload(appId, firstId, first)).status).toBe(200);
    expect(await state(firstId)).toMatchObject({ status: 'superseded' }); expect(await state(secondId)).toMatchObject({ status: 'active' });
    expect(await raw.prepare('SELECT current_version FROM apps WHERE id = ?').bind(appId).first()).toEqual({ current_version: secondId });
  });

  it('purges and warms safely twice, retries failed warm, and ignores a completed duplicate', async () => {
    const appId = await app('queue-test'); const html = entry(); const id = await register(appId, [html]); expect((await upload(appId, id, html)).status).toBe(200);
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

  it('retains a failed queue dispatch in the outbox and retries it idempotently', async () => {
    const appId = await app('queue-failure'); const html = entry(); const id = await register(appId, [html]); queue.send.mockRejectedValueOnce(new Error('queue unavailable'));
    const response = await upload(appId, id, html); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ version: { status: 'active' }, postdeploy: 'pending' });
    expect(await raw.prepare('SELECT sent_at FROM postdeploy_jobs WHERE version_id = ?').bind(id).first()).toEqual({ sent_at: null });
    const retry = await worker.fetch(jsonRequest(`/api/apps/${appId}/versions/${id}/activate`), { DB: db }); expect(retry.status).toBe(200); expect(await retry.json()).toMatchObject({ postdeploy: 'queued' });
    expect(messages).toHaveLength(1);
  });

  it('runs the CLI through real local D1/R2 with 200 files and fewer than 250 requests', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'clab-publish-')); try {
      await mkdir(path.join(directory, 'assets')); const files = [entry(), ...Array.from({ length: 199 }, (_, index) => asset(index))];
      for (const item of files) await writeFile(path.join(directory, ...item.meta.path.split('/')), item.bytes);
      const store = createAssetStore({ ASSET_STORE: 'r2', R2_ASSETS: r2 }, { cache });
      const api = createDeployApi({ verifyToken: verifier, now: () => now, store, queue, cache }); const router = createTenantRouter({ store, cache });
      let lastUploadAt = 0; let liveAfterFinalUpload = Infinity;
      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init); const pathname = new URL(request.url).pathname;
        if (pathname.endsWith('/activate')) { const root = await router.fetch(new Request('https://cli-local.catalystlab.tech/'), { DB: db }); if (root.status === 200) liveAfterFinalUpload = performance.now() - lastUploadAt; }
        const response = await api.fetch(request, { DB: db }); if (pathname.endsWith('/files')) lastUploadAt = performance.now(); return response;
      });
      const result = await deploy({ source: directory, subdomain: 'cli-local', token: 'user-cli', fetch: fetcher, concurrency: 8 });
      expect('requests' in result && result.requests).toBe(207); expect('status' in result && result.status).toBe('active');
      if (!('appId' in result)) throw new Error('Expected deploy result');
      expect(await state(result.versionId)).toMatchObject({ status: 'active', uploaded_count: 200 });
      const root = await router.fetch(new Request('https://cli-local.catalystlab.tech/'), { DB: db }); expect(root.status).toBe(200); expect(await root.text()).toContain('hello');
      expect(liveAfterFinalUpload).toBeLessThan(5000);
      expect(await r2.head(`apps/${result.appId}/${result.versionId}/index.html`)).not.toBeNull();
      expect(messages).toHaveLength(1);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 60_000);
});
