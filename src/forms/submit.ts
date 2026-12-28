/**
 * Form endpoint for published apps. A POST to /__forms/<name> on an app's own host is stored as one submission and
 * answered with a redirect back to the page. Everything is refused before a write unless it is well formed, and the
 * write itself is bounded per app per day. Storage is D1 (migrations 0010, 0011). The tenant router calls this before it
 * serves files; the upload validator also refuses any path under the reserved __ prefix, so a file cannot be stored
 * where it would never be served.
 */
import type { D1Database } from '../api/apps';

export const FORM_ROUTE = /^\/__forms\/([a-z][a-z0-9-]{0,31})$/;

/** Field limits. Values are measured in UTF-8 bytes, not characters, because that is what the body carries. */
export const MAX_FORM_FIELDS = 8;
export const MAX_FIELD_BYTES = 1000;
export const MAX_FIELD_NAME_CHARS = 32;
/**
 * Derived, so the limits cannot conflict. Worst case: every byte of every value percent-encoded (3 bytes per byte),
 * all fields at their maximum, plus names, '=' and '&', plus slack. A submission inside the field limits always fits.
 */
export const MAX_FORM_BYTES = 3 * MAX_FORM_FIELDS * MAX_FIELD_BYTES + MAX_FORM_FIELDS * (MAX_FIELD_NAME_CHARS + 2) + 64;

/** Per app, per UTC day. The default is stored on each app (migration 0011) and can be changed per app. A D1 write guard, not billing. */
export const DEFAULT_FORM_DAILY_CAP = 200;
export const MAX_FORM_DAILY_CAP = 10_000;

/** Fields named like this are bot traps. A filled trap is accepted silently and not stored. */
export const HONEYPOT = '_gotcha';
/** Where the page should go after a submission. Must be a same-origin path. Not stored. */
export const NEXT_FIELD = 'next';

const FIELD_NAME = new RegExp(`^[a-z][a-z0-9_-]{0,${MAX_FIELD_NAME_CHARS - 1}}$`);
const DAY_MS = 86_400_000;
const MAX_NEXT_CHARS = 200;
const encoder = new TextEncoder();

export interface FormDependencies {
  db: D1Database;
  now: () => number;
  newId?: () => string;
}

const headers = (extra: Record<string, string> = {}) => ({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...extra });
const refuse = (status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(`${message}\n`, { status, headers: headers({ 'Content-Type': 'text/plain; charset=utf-8', ...extra }) });

/**
 * A same-origin path only: one leading slash, no protocol-relative form (//host), no backslash (browsers read it as a
 * slash), printable ASCII, bounded length. Anything else falls back to the site root, so the redirect cannot leave the app.
 */
export function safeNext(value: string | undefined): string {
  if (value === undefined || value === '') return '/';
  if (value.length > MAX_NEXT_CHARS || !/^\/(?![/\\])[\x20-\x5b\x5d-\x7e]*$/.test(value)) return '/';
  return value;
}

/** The redirect after success. The next page can read `sent=1` to show a confirmation. */
function redirectTo(next: string): Response {
  const target = `${next}${next.includes('?') ? '&' : '?'}sent=1`;
  return new Response(null, { status: 303, headers: headers({ Location: target }) });
}

/** Seconds until the next UTC day, so Retry-After is accurate rather than a fixed guess. */
export function secondsUntilNextUtcDay(now: number): number {
  return Math.max(1, Math.ceil((now - (now % DAY_MS) + DAY_MS - now) / 1000));
}

type Parsed = { ok: true; fields: Record<string, string> } | { ok: false; status: number; message: string };

/** Reads at most MAX_FORM_BYTES. Stops as soon as the cap is passed, so an absent Content-Length cannot bypass it. */
async function readBounded(request: Request): Promise<{ ok: true; text: string } | { ok: false }> {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_FORM_BYTES)) return { ok: false };
  if (!request.body) return { ok: true, text: '' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FORM_BYTES) { await reader.cancel(); return { ok: false }; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

function parseFields(contentType: string, text: string): Parsed {
  const type = contentType.split(';')[0].trim().toLowerCase();
  const entries: [string, unknown][] = [];
  if (type === 'application/x-www-form-urlencoded') {
    for (const [key, value] of new URLSearchParams(text)) entries.push([key, value]);
  } else if (type === 'application/json') {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return { ok: false, status: 400, message: 'Invalid form submission.' }; }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, status: 400, message: 'Invalid form submission.' };
    entries.push(...Object.entries(parsed));
  } else {
    return { ok: false, status: 415, message: 'Unsupported content type. Use a form or JSON.' };
  }
  if (entries.length > MAX_FORM_FIELDS) return { ok: false, status: 400, message: `A submission may have at most ${MAX_FORM_FIELDS} fields.` };
  const fields: Record<string, string> = {};
  for (const [name, value] of entries) {
    // The honeypot is exempt from the name pattern, so a bot filling it gets the same response as a human.
    if (name !== HONEYPOT && name !== NEXT_FIELD && !FIELD_NAME.test(name)) return { ok: false, status: 400, message: 'A field name is not allowed.' };
    if (typeof value !== 'string') return { ok: false, status: 400, message: 'Field values must be text.' };
    if (encoder.encode(value).byteLength > MAX_FIELD_BYTES) return { ok: false, status: 400, message: `A field may have at most ${MAX_FIELD_BYTES} bytes.` };
    if (value.includes('\u0000')) return { ok: false, status: 400, message: 'A field contains a disallowed character.' };
    fields[name] = value;
  }
  return { ok: true, fields };
}

/** Only live apps with an active version accept writes. Suspended apps refuse, as they refuse to serve. */
async function liveApp(db: D1Database, label: string): Promise<{ id: string; dailyCap: number } | null> {
  const row = await db.prepare("SELECT a.id AS id, a.form_daily_cap AS cap FROM apps a JOIN versions v ON v.id = a.current_version AND v.app_id = a.id WHERE a.subdomain = ? AND a.status = 'live' AND v.status = 'active'").bind(label).first<{ id: string; cap: number }>();
  return row ? { id: row.id, dailyCap: row.cap } : null;
}

export async function handleFormSubmit(request: Request, label: string, form: string, deps: FormDependencies): Promise<Response> {
  if (request.method !== 'POST') return refuse(405, 'Method not allowed.', { Allow: 'POST' });
  const bounded = await readBounded(request);
  if (!bounded.ok) return refuse(413, `A submission may be at most ${MAX_FORM_BYTES} bytes.`);
  const parsed = parseFields(request.headers.get('content-type') ?? '', bounded.text);
  if (!parsed.ok) return refuse(parsed.status, parsed.message);

  const next = safeNext(parsed.fields[NEXT_FIELD]);
  delete parsed.fields[NEXT_FIELD];

  try {
    const app = await liveApp(deps.db, label);
    if (!app) return refuse(404, 'Not found.');

    if (parsed.fields[HONEYPOT] !== undefined) {
      if (parsed.fields[HONEYPOT] !== '') return redirectTo(next);
      delete parsed.fields[HONEYPOT];
    }

    const now = deps.now();
    const dayStart = now - (now % DAY_MS);
    const counted = await deps.db.prepare('SELECT COUNT(*) AS n FROM form_submissions WHERE app_id = ? AND received_at >= ?').bind(app.id, dayStart).first<{ n: number }>();
    // A real user who hits the cap gets this visible 429, not the honeypot's silent success.
    if ((counted?.n ?? 0) >= app.dailyCap) {
      return refuse(429, 'This form has reached its daily limit. Please try again after midnight UTC.', { 'Retry-After': String(secondsUntilNextUtcDay(now)) });
    }

    const id = deps.newId ? deps.newId() : crypto.randomUUID();
    await deps.db.prepare('INSERT INTO form_submissions (id, app_id, form, payload, received_at) VALUES (?, ?, ?, ?, ?)').bind(id, app.id, form, JSON.stringify(parsed.fields), now).run();
    return redirectTo(next);
  } catch (error) {
    // Not the D1 message: it can name tables and columns. Only the status and a generic message are returned.
    void error;
    return refuse(503, 'Form temporarily unavailable. Try again shortly.', { 'Retry-After': '60' });
  }
}
