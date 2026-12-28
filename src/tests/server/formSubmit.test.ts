// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { Log, LogLevel, Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { D1Database } from '../../api/apps';
import { DEFAULT_FORM_DAILY_CAP, FORM_ROUTE, MAX_FIELD_BYTES, MAX_FORM_BYTES, MAX_FORM_FIELDS, handleFormSubmit, safeNext, secondsUntilNextUtcDay } from '../../forms/submit';
import { MemoryAssetCache, MemoryAssetStore } from '../../storage/memory';
import { createTenantRouter } from '../../workers/tenant-router';

let mf: Miniflare;
let raw: Awaited<ReturnType<Miniflare['getD1Database']>>;
let db: D1Database;
let now = 1_800_000_000_000;
const DAY = 86_400_000;
const cache = new MemoryAssetCache();
const router = createTenantRouter({ store: new MemoryAssetStore(), cache });

const migration = async (file: string) => {
  const sql = (await readFile(file, 'utf8')).replace(/^--.*$/gm, '');
  for (const statement of sql.split(/;(?=\s*(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|$))/i).map((item) => item.trim()).filter(Boolean)) await raw.prepare(statement).run();
};

async function seedApp(label: string, status: 'live' | 'suspended' = 'live'): Promise<string> {
  const appId = `app-${label}`;
  const versionId = `v-${label}`;
  await raw.prepare("INSERT INTO apps (id, subdomain, owner_id, status, created_at, updated_at, current_version) VALUES (?, ?, 'owner', ?, 0, 0, ?)").bind(appId, label, status, versionId).run();
  await raw.prepare("INSERT INTO versions (id, app_id, asset_prefix, entry, file_count, size_bytes, status, created_at) VALUES (?, ?, 'p', 'index.html', 1, 1, 'active', 0)").bind(versionId, appId).run();
  return appId;
}

const count = async (appId: string) => (await raw.prepare('SELECT COUNT(*) AS n FROM form_submissions WHERE app_id = ?').bind(appId).first<{ n: number }>())?.n ?? 0;
const rows = async (appId: string) => (await raw.prepare('SELECT form, payload, received_at FROM form_submissions WHERE app_id = ? ORDER BY received_at').bind(appId).all<{ form: string; payload: string; received_at: number }>()).results;

const deps = () => ({ db, now: () => now, newId: () => crypto.randomUUID() });
const form = (body: string, type = 'application/x-www-form-urlencoded', extra: Record<string, string> = {}) =>
  new Request('https://portfolio.catalystlab.tech/__forms/contact', { method: 'POST', headers: { 'Content-Type': type, ...extra }, body });

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("ok"); } }', compatibilityDate: '2026-12-08', d1Databases: ['DB'], log: new Log(LogLevel.NONE), telemetry: { enabled: false } }));
  raw = await mf.getD1Database('DB');
  db = raw as unknown as D1Database;
  for (const file of ['migrations/0001_init.sql', 'migrations/0006_publish.sql', 'migrations/0007_app_flags.sql', 'migrations/0008_version_template.sql', 'migrations/0009_gate_facts.sql', 'migrations/0010_form_submissions.sql', 'migrations/0011_app_form_cap.sql']) await migration(file);
}, 30_000);

beforeEach(async () => {
  now = 1_800_000_000_000;
  cache.clear();
  await raw.batch(['form_submissions', 'versions', 'apps'].map((table) => raw.prepare(`DELETE FROM ${table}`)));
});

afterAll(async () => { await mf?.dispose(); });

describe('form endpoint: accepted submissions', () => {
  it('stores a form-encoded submission and redirects back to the page', async () => {
    const appId = await seedApp('portfolio');
    const response = await handleFormSubmit(form('name=Ana&email=ana%40example.test'), 'portfolio', 'contact', deps());
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/?sent=1');
    const [row] = await rows(appId);
    expect(row.form).toBe('contact');
    expect(JSON.parse(row.payload)).toEqual({ name: 'Ana', email: 'ana@example.test' });
  });

  it('accepts a flat JSON object of strings', async () => {
    const appId = await seedApp('portfolio');
    const response = await handleFormSubmit(form(JSON.stringify({ name: 'Ana' }), 'application/json'), 'portfolio', 'contact', deps());
    expect(response.status).toBe(303);
    expect(await count(appId)).toBe(1);
  });

  it('a filled honeypot is accepted silently and nothing is stored', async () => {
    const appId = await seedApp('portfolio');
    const response = await handleFormSubmit(form('name=bot&_gotcha=spam'), 'portfolio', 'contact', deps());
    expect(response.status).toBe(303);
    expect(await count(appId)).toBe(0);
  });

  it('an empty honeypot is removed from the stored payload', async () => {
    const appId = await seedApp('portfolio');
    await handleFormSubmit(form('name=Ana&_gotcha='), 'portfolio', 'contact', deps());
    const [row] = await rows(appId);
    expect(JSON.parse(row.payload)).toEqual({ name: 'Ana' });
  });
});

describe('form endpoint: refusals before any write', () => {
  it('405 on GET, with Allow: POST, and nothing stored', async () => {
    const appId = await seedApp('portfolio');
    const response = await handleFormSubmit(new Request('https://portfolio.catalystlab.tech/__forms/contact'), 'portfolio', 'contact', deps());
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('POST');
    expect(await count(appId)).toBe(0);
  });

  it('415 for an unsupported content type', async () => {
    await seedApp('portfolio');
    expect((await handleFormSubmit(form('x', 'text/plain'), 'portfolio', 'contact', deps())).status).toBe(415);
  });

  it('413 when Content-Length is over the cap', async () => {
    await seedApp('portfolio');
    const response = await handleFormSubmit(form('a=1', 'application/x-www-form-urlencoded', { 'Content-Length': String(MAX_FORM_BYTES + 1) }), 'portfolio', 'contact', deps());
    expect(response.status).toBe(413);
  });

  it('413 when the body is streamed over the cap with no Content-Length (the cap cannot be bypassed by omitting the header)', async () => {
    const appId = await seedApp('portfolio');
    const big = new TextEncoder().encode(`a=${'x'.repeat(MAX_FORM_BYTES + 100)}`);
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(big); controller.close(); } });
    const request = new Request('https://portfolio.catalystlab.tech/__forms/contact', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: stream, duplex: 'half' } as RequestInit);
    expect((await handleFormSubmit(request, 'portfolio', 'contact', deps())).status).toBe(413);
    expect(await count(appId)).toBe(0);
  });

  it('400 for too many fields', async () => {
    await seedApp('portfolio');
    const body = Array.from({ length: MAX_FORM_FIELDS + 1 }, (_, i) => `f${i}=x`).join('&');
    expect((await handleFormSubmit(form(body), 'portfolio', 'contact', deps())).status).toBe(400);
  });

  it('400 for a field name outside the allowed pattern', async () => {
    await seedApp('portfolio');
    expect((await handleFormSubmit(form('Name=Ana'), 'portfolio', 'contact', deps())).status).toBe(400);
  });

  it('400 for a value over the byte limit, and the limit counts bytes not characters (501 accented letters = 1002 bytes)', async () => {
    await seedApp('portfolio');
    expect((await handleFormSubmit(form(`msg=${'x'.repeat(MAX_FIELD_BYTES + 1)}`), 'portfolio', 'contact', deps())).status).toBe(400);
    expect((await handleFormSubmit(form(`msg=${encodeURIComponent('é'.repeat(501))}`), 'portfolio', 'contact', deps())).status).toBe(400);
  });

  it('400 for a ninth field', async () => {
    await seedApp('portfolio');
    const body = Array.from({ length: MAX_FORM_FIELDS + 1 }, (_, i) => `f${i}=x`).join('&');
    expect((await handleFormSubmit(form(body), 'portfolio', 'contact', deps())).status).toBe(400);
  });

  it('400 for a nested JSON value, and for JSON that is not an object', async () => {
    await seedApp('portfolio');
    expect((await handleFormSubmit(form(JSON.stringify({ a: { b: 1 } }), 'application/json'), 'portfolio', 'contact', deps())).status).toBe(400);
    expect((await handleFormSubmit(form('[1,2]', 'application/json'), 'portfolio', 'contact', deps())).status).toBe(400);
    expect((await handleFormSubmit(form('{bad', 'application/json'), 'portfolio', 'contact', deps())).status).toBe(400);
  });

  it('404 for an unknown label, and for a suspended app, with nothing stored', async () => {
    const appId = await seedApp('paused', 'suspended');
    expect((await handleFormSubmit(form('a=1'), 'nosuchapp', 'contact', deps())).status).toBe(404);
    expect((await handleFormSubmit(form('a=1'), 'paused', 'contact', deps())).status).toBe(404);
    expect(await count(appId)).toBe(0);
  });
});

describe('form endpoint: bounded writes', () => {
  it('refuses with 429 once the app reaches its default daily cap, and the next UTC day is open again', async () => {
    const appId = await seedApp('portfolio');
    const stmt = raw.prepare('INSERT INTO form_submissions (id, app_id, form, payload, received_at) VALUES (?, ?, ?, ?, ?)');
    await raw.batch(Array.from({ length: DEFAULT_FORM_DAILY_CAP }, (_, i) => stmt.bind(`s${i}`, appId, 'contact', '{}', now)));
    expect((await handleFormSubmit(form('a=1'), 'portfolio', 'contact', deps())).status).toBe(429);
    now += DAY;
    expect((await handleFormSubmit(form('a=1'), 'portfolio', 'contact', deps())).status).toBe(303);
  });

  it('the cap is per app: a stored value changes one app and not another', async () => {
    const small = await seedApp('small');
    const large = await seedApp('large');
    await raw.prepare('UPDATE apps SET form_daily_cap = 2 WHERE id = ?').bind(small).run();
    for (let i = 0; i < 2; i++) expect((await handleFormSubmit(form('a=1'), 'small', 'contact', deps())).status).toBe(303);
    expect((await handleFormSubmit(form('a=1'), 'small', 'contact', deps())).status).toBe(429);
    for (let i = 0; i < 3; i++) expect((await handleFormSubmit(form('a=1'), 'large', 'contact', deps())).status).toBe(303);
    expect(await count(large)).toBe(3);
  });

  it('a real user at the cap gets a visible 429 with an accurate Retry-After, while a honeypot hit is still a silent 303', async () => {
    const appId = await seedApp('portfolio');
    await raw.prepare('UPDATE apps SET form_daily_cap = 1 WHERE id = ?').bind(appId).run();
    expect((await handleFormSubmit(form('a=1'), 'portfolio', 'contact', deps())).status).toBe(303);
    const real = await handleFormSubmit(form('a=2'), 'portfolio', 'contact', deps());
    expect(real.status).toBe(429);
    expect(await real.text()).toContain('daily limit');
    const retry = Number(real.headers.get('Retry-After'));
    expect(retry).toBe(Math.ceil(((Math.floor(now / DAY) + 1) * DAY - now) / 1000));
    const bot = await handleFormSubmit(form('a=3&_gotcha=x'), 'portfolio', 'contact', deps());
    expect(bot.status).toBe(303);
    expect(await count(appId)).toBe(1);
  });

  it('the stored cap cannot exceed the ceiling of 10,000 or go negative', async () => {
    const appId = await seedApp('portfolio');
    await expect(raw.prepare('UPDATE apps SET form_daily_cap = 10001 WHERE id = ?').bind(appId).run()).rejects.toThrow();
    await expect(raw.prepare('UPDATE apps SET form_daily_cap = -1 WHERE id = ?').bind(appId).run()).rejects.toThrow();
  });

  it('Retry-After is the seconds until the next UTC day', () => {
    const midnight = 1_800_000_000_000 - (1_800_000_000_000 % DAY);
    expect(secondsUntilNextUtcDay(midnight)).toBe(86_400);
    expect(secondsUntilNextUtcDay(midnight + DAY - 30_000)).toBe(30);
  });

  it('a D1 failure returns 503 without the database message', async () => {
    await seedApp('portfolio');
    const broken = { prepare: () => { throw new Error('no such table: form_submissions'); } } as unknown as D1Database;
    const response = await handleFormSubmit(form('a=1'), 'portfolio', 'contact', { db: broken, now: () => now });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('no such table');
  });
});

describe('form endpoint: limits are coherent', () => {
  it('the body cap is derived from the field limits, so a submission inside every field limit fits it', async () => {
    const appId = await seedApp('portfolio');
    // Worst case: every value byte is '!' (percent-encoded to 3 bytes), eight fields at the byte limit.
    const worst = Array.from({ length: MAX_FORM_FIELDS }, (_, i) => `field${i}=${encodeURIComponent('!'.repeat(MAX_FIELD_BYTES))}`).join('&');
    expect(worst.length).toBeLessThanOrEqual(MAX_FORM_BYTES);
    expect((await handleFormSubmit(form(worst), 'portfolio', 'contact', deps())).status).toBe(303);
    expect(await count(appId)).toBe(1);
  });

  it('a Bengali message near the byte limit is accepted, which a 4 KB cap would have refused', async () => {
    const appId = await seedApp('portfolio');
    const bengali = 'ধন্যবাদ'.repeat(40).slice(0, 300);
    const body = `message=${encodeURIComponent(bengali)}`;
    expect(new TextEncoder().encode(bengali).byteLength).toBeLessThanOrEqual(MAX_FIELD_BYTES);
    expect((await handleFormSubmit(form(body), 'portfolio', 'contact', deps())).status).toBe(303);
    expect(await count(appId)).toBe(1);
  });
});

describe('form endpoint: redirect target', () => {
  it.each([
    [undefined, '/?sent=1'],
    ['/contact', '/contact?sent=1'],
    ['/work/print?tab=2', '/work/print?tab=2&sent=1'],
    ['//evil.example', '/?sent=1'],
    ['/\\evil.example', '/?sent=1'],
    ['https://evil.example/', '/?sent=1'],
    ['contact', '/?sent=1'],
    [`/${'a'.repeat(300)}`, '/?sent=1'],
  ])('next=%s redirects to %s', async (next, location) => {
    await seedApp('portfolio');
    const body = next === undefined ? 'name=Ana' : `name=Ana&next=${encodeURIComponent(next)}`;
    const response = await handleFormSubmit(form(body), 'portfolio', 'contact', deps());
    expect(response.headers.get('Location')).toBe(location);
  });

  it('next is never stored in the payload', async () => {
    const appId = await seedApp('portfolio');
    await handleFormSubmit(form('name=Ana&next=%2Fcontact'), 'portfolio', 'contact', deps());
    const [row] = await rows(appId);
    expect(JSON.parse(row.payload)).toEqual({ name: 'Ana' });
  });

  it('safeNext accepts only a same-origin path', () => {
    expect(safeNext('/a/b')).toBe('/a/b');
    expect(safeNext('//a')).toBe('/');
    expect(safeNext('/\\a')).toBe('/');
    expect(safeNext('http://a')).toBe('/');
    expect(safeNext('/a\u0007')).toBe('/');
  });
});

describe('form endpoint: router', () => {
  it('routes POST /__forms/<name> on an app host to the handler, with the security headers', async () => {
    const appId = await seedApp('portfolio');
    const response = await router.fetch(form('name=Ana'), { DB: db });
    expect(response.status).toBe(303);
    expect(await count(appId)).toBe(1);
    expect(response.headers.get('Content-Security-Policy')).toBeTruthy();
  });

  it('a GET to the form path is refused, not served as a file', async () => {
    await seedApp('portfolio');
    const response = await router.fetch(new Request('https://portfolio.catalystlab.tech/__forms/contact'), { DB: db });
    expect(response.status).toBe(405);
  });

  it('the route pattern accepts only a lowercase name', () => {
    expect(FORM_ROUTE.test('/__forms/contact')).toBe(true);
    expect(FORM_ROUTE.test('/__forms/Contact')).toBe(false);
    expect(FORM_ROUTE.test('/__forms/contact/extra')).toBe(false);
  });
});
