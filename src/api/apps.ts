import { parseHost, ZONE } from '../workers/routes';

export const RESERVATION_TTL_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 4 * 1024;

export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface D1Database {
  prepare(query: string): D1Statement;
  batch<T = unknown>(statements: D1Statement[]): Promise<T[]>;
}

export interface AppRecord { id: string; subdomain: string; status: 'pending'; spa: boolean; createdAt: number; updatedAt: number }

export interface CreateAppDependencies {
  db: D1Database;
  ownerId: string;
  now?: () => number;
  id?: () => string;
}

export class SubdomainConflictError extends Error {
  constructor() { super('Subdomain is already reserved.'); this.name = 'SubdomainConflictError'; }
}

export function databaseQuotaError(error: unknown): boolean {
  if (typeof error === 'string') return /quota|limit exceeded|too many requests/i.test(error);
  const seen = new Set<unknown>();
  while (error && typeof error === 'object' && !seen.has(error)) { seen.add(error); if ('message' in error && /quota|limit exceeded|too many requests/i.test(String(error.message))) return true; error = 'cause' in error ? error.cause : undefined; }
  return false;
}

export function uniqueConstraint(error: unknown): boolean {
  if (typeof error === 'string') return /unique constraint failed|primary key constraint failed|SQLITE_CONSTRAINT_(?:UNIQUE|PRIMARYKEY)/i.test(error);
  const seen = new Set<unknown>();
  while (error && typeof error === 'object' && !seen.has(error)) {
    seen.add(error);
    const message = 'message' in error ? String(error.message) : '';
    const code = 'code' in error ? String(error.code) : '';
    if (/unique constraint failed|primary key constraint failed|SQLITE_CONSTRAINT_(?:UNIQUE|PRIMARYKEY)/i.test(`${message} ${code}`)) return true;
    error = 'cause' in error ? error.cause : undefined;
  }
  return false;
}

export function normalizeSubdomain(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 63) return null;
  const label = value.toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return null;
  const parsed = parseHost(`${label}.${ZONE}`);
  return parsed.ok ? parsed.label : null;
}

export async function createApp(subdomain: string, dependencies: CreateAppDependencies, options: { spa?: boolean } = {}): Promise<AppRecord> {
  const label = normalizeSubdomain(subdomain);
  if (!label) throw new Error('Invalid subdomain');
  if (!dependencies.ownerId) throw new Error('Verified owner required');
  const now = dependencies.now?.() ?? Date.now();
  const id = dependencies.id?.() ?? crypto.randomUUID();
  const { db, ownerId } = dependencies;
  try {
    // D1 batches are atomic: a reservation or app UNIQUE failure rolls back every statement.
    await db.batch([
      db.prepare('DELETE FROM reservations WHERE subdomain = ? AND expires_at <= ?').bind(label, now),
      db.prepare('INSERT INTO reservations (subdomain, owner_id, expires_at) VALUES (?, ?, ?)').bind(label, ownerId, now + RESERVATION_TTL_MS),
      db.prepare("INSERT INTO apps (id, subdomain, owner_id, status, spa, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)").bind(id, label, ownerId, options.spa ? 1 : 0, now, now),
    ]);
  } catch (error) {
    if (uniqueConstraint(error)) throw new SubdomainConflictError();
    throw error;
  }
  return { id, subdomain: label, status: 'pending', spa: options.spa === true, createdAt: now, updatedAt: now };
}

export function json(status: number, payload: unknown, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
}

export async function bodyText(request: Request, maxBytes = MAX_BODY_BYTES): Promise<string | null> {
  const declared = request.headers.get('content-length');
  if (declared && /^\d+$/.test(declared) && Number(declared) > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(); const decoder = new TextDecoder(); let bytes = 0; let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) { await reader.cancel().catch(() => undefined); return null; }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

export async function appRequest(request: Request, dependencies: { db?: D1Database; ownerId: string; now?: () => number; id?: () => string }): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS', 'Cache-Control': 'private, no-store' } });
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed.' }, { Allow: 'POST, OPTIONS' });
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return json(415, { ok: false, error: 'Send application/json.' });
  let text: string | null;
  try { text = await bodyText(request); } catch { return json(400, { ok: false, error: 'Request body could not be read.' }); }
  if (text === null) return json(413, { ok: false, error: 'App request is too large.' });
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { return json(400, { ok: false, error: 'Request body must be valid JSON.' }); }
  const keys = payload && typeof payload === 'object' && !Array.isArray(payload) ? Object.keys(payload) : [];
  const allowed = keys.every((key) => key === 'subdomain' || key === 'spa');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !allowed || !('subdomain' in payload)) return json(400, { ok: false, error: 'Provide a subdomain and optionally a boolean spa.' });
  if ('spa' in payload && typeof (payload as { spa?: unknown }).spa !== 'boolean') return json(400, { ok: false, error: 'spa must be a boolean.' });
  const spa = (payload as { spa?: boolean }).spa === true;
  const subdomain = normalizeSubdomain(payload.subdomain);
  if (!subdomain) return json(400, { ok: false, error: 'Subdomain must be one DNS-safe, non-reserved label (1–63 characters).' });
  if (!dependencies.db) return json(503, { ok: false, error: 'Service misconfigured: DB is not bound (the control-plane database).' });
  try {
    const app = await createApp(subdomain, { db: dependencies.db, ownerId: dependencies.ownerId, now: dependencies.now, id: dependencies.id }, { spa });
    return json(201, { ok: true, app });
  } catch (error) {
    if (error instanceof SubdomainConflictError) return json(409, { ok: false, error: 'Subdomain is already reserved.' });
    if (databaseQuotaError(error)) return json(503, { ok: false, error: 'Control-plane capacity temporarily unavailable.' }, { 'Retry-After': '60' });
    return json(500, { ok: false, error: 'App could not be created.' });
  }
}
