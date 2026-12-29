// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { Log, LogLevel, Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RESERVATION_TTL_MS, normalizeSubdomain, type D1Database } from '../../api/apps';
import { bearerToken, verifyDeployToken } from '../../api/auth';
import { createDeployApi } from '../../workers/deploy-api';

let mf: Miniflare;
let db: D1Database;
let raw: Awaited<ReturnType<Miniflare['getD1Database']>>;
const now = 1_800_000_000_000;
const verifier = async (token: string) => token.startsWith('user-') ? `supabase:${token.slice(5)}` : null;
const worker = createDeployApi({ verifyToken: verifier, now: () => now, cache: null });
const request = (subdomain: unknown, token = 'user-alice', extra: RequestInit = {}) => new Request('https://api.catalystlab.tech/api/apps', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ subdomain }), ...extra });

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("ok"); } }', compatibilityDate: '2026-12-08', d1Databases: ['DB'], log: new Log(LogLevel.NONE), telemetry: { enabled: false } }));
  raw = await mf.getD1Database('DB'); db = raw as unknown as D1Database;
  const migration = (await readFile('migrations/0001_init.sql', 'utf8')).replace(/^--.*$/gm, '');
  for (const statement of migration.split(';').map((item) => item.trim()).filter(Boolean)) await raw.prepare(statement).run();
  // Rows that exist before 0007 must receive the category default when the spa column is added.
  for (const [subdomain, category] of [['legacy-spa', 'spa'], ['legacy-static', 'static']]) {
    await raw.prepare("INSERT INTO apps (id, subdomain, owner_id, status, category, created_at, updated_at) VALUES (?, ?, 'user-legacy', 'pending', ?, 1, 1)").bind(`legacy-${subdomain}`, subdomain, category).run();
  }
  const flags = (await readFile('migrations/0007_app_flags.sql', 'utf8')).replace(/^--.*$/gm, '');
  for (const statement of flags.split(';').map((item) => item.trim()).filter(Boolean)) await raw.prepare(statement).run();
}, 30_000);
afterAll(async () => { await mf?.dispose(); });

describe('Phase 5 app rendering flag', () => {
  it('defaults existing rows from category and sets new rows from the registration body', async () => {
    expect(await raw.prepare("SELECT spa FROM apps WHERE subdomain = 'legacy-spa'").first()).toEqual({ spa: 1 });
    expect(await raw.prepare("SELECT spa FROM apps WHERE subdomain = 'legacy-static'").first()).toEqual({ spa: 0 });
    const spa = await worker.fetch(request('spa-app', 'user-alice', { body: JSON.stringify({ subdomain: 'spa-app', spa: true }) }), { DB: db });
    expect(spa.status).toBe(201);
    expect(await raw.prepare("SELECT spa FROM apps WHERE subdomain = 'spa-app'").first()).toEqual({ spa: 1 });
    const plain = await worker.fetch(request('plain-app'), { DB: db });
    expect(plain.status).toBe(201);
    expect(await raw.prepare("SELECT spa FROM apps WHERE subdomain = 'plain-app'").first()).toEqual({ spa: 0 });
  });

  it('rejects a non-boolean spa flag and any other extra key', async () => {
    expect((await worker.fetch(request('bad-spa', 'user-alice', { body: JSON.stringify({ subdomain: 'bad-spa', spa: 'yes' }) }), { DB: db })).status).toBe(400);
    expect((await worker.fetch(request('bad-key', 'user-alice', { body: JSON.stringify({ subdomain: 'bad-key', category: 'spa' }) }), { DB: db })).status).toBe(400);
  });
});

describe('Phase 4 POST /api/apps on local D1', () => {
  it('normalizes DNS-safe labels and rejects reserved or multi-label names', () => {
    expect(normalizeSubdomain('Alice')).toBe('alice');
    expect(normalizeSubdomain('a-1')).toBe('a-1');
    for (const label of ['', 'www', 'api', 'hooks', 'auth', 'staging', 'a.b', '-bad', 'bad-', 'under_score', 'a'.repeat(64), ' alice ']) expect(normalizeSubdomain(label)).toBeNull();
  });

  it('creates a pending app and reservation from the verified owner, not the body', async () => {
    const response = await worker.fetch(request('Alice'), { DB: db });
    expect(response.status).toBe(201); expect(response.headers.get('cache-control')).toBe('private, no-store');
    const payload = await response.json() as { ok: boolean; app: { id: string; subdomain: string; status: string } };
    expect(payload).toMatchObject({ ok: true, app: { id: expect.any(String), subdomain: 'alice', status: 'pending' } });
    expect(await raw.prepare('SELECT owner_id, status FROM apps WHERE id = ?').bind(payload.app.id).first()).toEqual({ owner_id: 'supabase:alice', status: 'pending' });
    expect(await raw.prepare('SELECT owner_id, expires_at FROM reservations WHERE subdomain = ?').bind('alice').first()).toEqual({ owner_id: 'supabase:alice', expires_at: now + RESERVATION_TTL_MS });
    const spoof = new Request('https://api.catalystlab.tech/api/apps', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-alice' }, body: JSON.stringify({ subdomain: 'spoof', ownerId: 'someone-else' }) });
    expect((await worker.fetch(spoof, { DB: db })).status).toBe(400);
    expect(await raw.prepare("SELECT COUNT(*) AS count FROM apps WHERE subdomain = 'spoof'").first()).toEqual({ count: 0 });
  });

  it('returns 201/409 for simultaneous users and rolls back the losing reservation and app', async () => {
    const responses = await Promise.all([
      worker.fetch(request('race', 'user-first'), { DB: db }),
      worker.fetch(request('race', 'user-second'), { DB: db }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const winner = responses.findIndex((response) => response.status === 201);
    const owner = winner === 0 ? 'supabase:first' : 'supabase:second';
    expect(await raw.prepare("SELECT COUNT(*) AS count FROM apps WHERE subdomain = 'race'").first()).toEqual({ count: 1 });
    expect(await raw.prepare("SELECT owner_id FROM apps WHERE subdomain = 'race'").first()).toEqual({ owner_id: owner });
    expect(await raw.prepare("SELECT owner_id FROM reservations WHERE subdomain = 'race'").first()).toEqual({ owner_id: owner });
  });

  it('reclaims only expired reservations and preserves an existing app when reservation data is stale', async () => {
    await raw.prepare('INSERT INTO reservations (subdomain, owner_id, expires_at) VALUES (?, ?, ?)').bind('expired', 'old-owner', now - 1).run();
    expect((await worker.fetch(request('expired', 'user-new'), { DB: db })).status).toBe(201);
    expect(await raw.prepare("SELECT owner_id FROM reservations WHERE subdomain = 'expired'").first()).toEqual({ owner_id: 'supabase:new' });
    await raw.prepare('INSERT INTO apps (id, subdomain, owner_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind('existing-app', 'existing', 'existing-owner', 'live', now, now).run();
    expect((await worker.fetch(request('existing', 'user-other'), { DB: db })).status).toBe(409);
    expect(await raw.prepare("SELECT COUNT(*) AS count FROM reservations WHERE subdomain = 'existing'").first()).toEqual({ count: 0 });
  });

  it('rejects invalid input and unauthenticated requests without writing D1', async () => {
    expect((await worker.fetch(request('www'), { DB: db })).status).toBe(400);
    expect((await worker.fetch(request('bad.name'), { DB: db })).status).toBe(400);
    expect((await worker.fetch(request('valid', 'invalid-token'), { DB: db })).status).toBe(401);
    const missing = new Request('https://api.catalystlab.tech/api/apps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"subdomain":"missing"}' });
    expect((await worker.fetch(missing, { DB: db })).status).toBe(401);
    expect((await worker.fetch(request('valid', 'user-alice', { headers: { 'Content-Type': 'text/plain', Authorization: 'Bearer user-alice' } }), { DB: db })).status).toBe(415);
    expect((await worker.fetch(request('valid', 'user-alice', { body: '{bad' }), { DB: db })).status).toBe(400);
    expect((await worker.fetch(new Request('https://api.catalystlab.tech/api/apps', { method: 'GET' }), { DB: db })).status).toBe(405);
    expect((await worker.fetch(new Request('https://api.catalystlab.tech/api/apps', { method: 'OPTIONS' }), { DB: db })).status).toBe(204);
    expect(await raw.prepare("SELECT COUNT(*) AS count FROM apps WHERE subdomain IN ('www','bad.name','valid','missing')").first()).toEqual({ count: 0 });
  });

  it('fails closed without D1 and reports the local binding in health', async () => {
    expect((await worker.fetch(request('unconfigured'), {})).status).toBe(503);
    const health = await worker.fetch(new Request('https://api.catalystlab.tech/__health'), { DB: db });
    expect(await health.json()).toMatchObject({ bindings: { database: 'configured' } });
  });
});

describe('deploy API configuration faults are 503, not 401', () => {
  it('names the missing SUPABASE_URL instead of telling a signed-in user the session failed', async () => {
    const response = await createDeployApi({ now: () => now, cache: null }).fetch(request('cfg-url'), { DB: db });
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await response.json()).error).toContain('SUPABASE_URL');
  });

  it('names the missing publishable key when the URL is present', async () => {
    const response = await createDeployApi({ now: () => now, cache: null }).fetch(request('cfg-key'), { DB: db, SUPABASE_URL: 'https://abcdefghij.supabase.co' });
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('SUPABASE_PUBLISHABLE_KEY');
  });

  it('names DB instead of a generic message when the control-plane binding is absent', async () => {
    const response = await worker.fetch(request('cfg-db'), {});
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('DB');
  });
});

describe('deploy API bearer verification', () => {
  it('requires a bearer token and verifies it with Supabase rather than decoding it', async () => {
    expect(bearerToken(new Request('https://api.catalystlab.tech/api/apps'))).toBeNull();
    expect(bearerToken(new Request('https://api.catalystlab.tech/api/apps', { headers: { Authorization: 'bearer fixture' } }))).toBe('fixture');
    const fetcher = vi.fn().mockResolvedValue(Response.json({ id: 'uid', is_anonymous: false }));
    expect(await verifyDeployToken('fixture', { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-key' }, fetcher)).toBe('supabase:uid');
    expect(fetcher).toHaveBeenCalledWith('https://project.supabase.co/auth/v1/user', { method: 'GET', headers: { apikey: 'public-key', Authorization: 'Bearer fixture', Accept: 'application/json' } });
    expect(await verifyDeployToken('public-key', { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-key' }, fetcher)).toBeNull();
    fetcher.mockResolvedValue(Response.json({ id: 'anonymous', is_anonymous: true }));
    expect(await verifyDeployToken('fixture', { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-key' }, fetcher)).toBeNull();
  });
});
