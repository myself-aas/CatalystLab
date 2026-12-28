/**
 * Form endpoint for published apps. A POST to /__forms/<name> on an app's own host is stored as one submission and
 * answered with a redirect back to the page. Everything is refused before a write unless it is well formed, and the
 * write itself is bounded per app per day. Storage is D1 (migration 0010). The tenant router calls this before it
 * serves files, so a file uploaded at a /__forms/ path can never be served.
 */
import type { D1Database } from '../api/apps';

export const FORM_ROUTE = /^\/__forms\/([a-z][a-z0-9-]{0,31})$/;
export const MAX_FORM_BYTES = 4096;
export const MAX_FORM_FIELDS = 16;
export const MAX_FIELD_CHARS = 1000;
/** Per app, per UTC day. A write-volume guard on D1, not a billing control. */
export const FORM_DAILY_CAP = 200;
/** Fields named like this are bot traps. A filled trap is accepted silently and not stored. */
export const HONEYPOT = '_gotcha';

const FIELD_NAME = /^[a-z][a-z0-9_-]{0,31}$/;
const DAY_MS = 86_400_000;
const REDIRECT = '/?sent=1';

export interface FormDependencies {
  db: D1Database;
  now: () => number;
  newId?: () => string;
}

const headers = (extra: Record<string, string> = {}) => ({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...extra });
const refuse = (status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(`${message}\n`, { status, headers: headers({ 'Content-Type': 'text/plain; charset=utf-8', ...extra }) });
const redirect = () => new Response(null, { status: 303, headers: headers({ Location: REDIRECT }) });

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
    // The honeypot is exempt from the name pattern, so a bot filling it gets the same response as a human (no error that reveals the trap).
    if (name !== HONEYPOT && !FIELD_NAME.test(name)) return { ok: false, status: 400, message: 'A field name is not allowed.' };
    if (typeof value !== 'string') return { ok: false, status: 400, message: 'Field values must be text.' };
    if (value.length > MAX_FIELD_CHARS) return { ok: false, status: 400, message: `A field may have at most ${MAX_FIELD_CHARS} characters.` };
    if (value.includes('\u0000')) return { ok: false, status: 400, message: 'A field contains a disallowed character.' };
    fields[name] = value;
  }
  return { ok: true, fields };
}

/** Only live apps with an active version accept writes. Suspended apps refuse, as they refuse to serve. */
async function liveAppId(db: D1Database, label: string): Promise<string | null> {
  const row = await db.prepare("SELECT a.id AS id FROM apps a JOIN versions v ON v.id = a.current_version AND v.app_id = a.id WHERE a.subdomain = ? AND a.status = 'live' AND v.status = 'active'").bind(label).first<{ id: string }>();
  return row?.id ?? null;
}

export async function handleFormSubmit(request: Request, label: string, form: string, deps: FormDependencies): Promise<Response> {
  if (request.method !== 'POST') return refuse(405, 'Method not allowed.', { Allow: 'POST' });
  const bounded = await readBounded(request);
  if (!bounded.ok) return refuse(413, `A submission may be at most ${MAX_FORM_BYTES} bytes.`);
  const parsed = parseFields(request.headers.get('content-type') ?? '', bounded.text);
  if (!parsed.ok) return refuse(parsed.status, parsed.message);

  try {
    const appId = await liveAppId(deps.db, label);
    if (!appId) return refuse(404, 'Not found.');

    if (parsed.fields[HONEYPOT] !== undefined) {
      if (parsed.fields[HONEYPOT] !== '') return redirect();
      delete parsed.fields[HONEYPOT];
    }

    const now = deps.now();
    const dayStart = now - (now % DAY_MS);
    const counted = await deps.db.prepare('SELECT COUNT(*) AS n FROM form_submissions WHERE app_id = ? AND received_at >= ?').bind(appId, dayStart).first<{ n: number }>();
    if ((counted?.n ?? 0) >= FORM_DAILY_CAP) return refuse(429, 'This app has reached its daily form limit. Try again tomorrow.', { 'Retry-After': '3600' });

    const id = deps.newId ? deps.newId() : crypto.randomUUID();
    await deps.db.prepare('INSERT INTO form_submissions (id, app_id, form, payload, received_at) VALUES (?, ?, ?, ?, ?)').bind(id, appId, form, JSON.stringify(parsed.fields), now).run();
    return redirect();
  } catch {
    // The D1 error is deliberately not returned: it can name tables and columns.
    return refuse(503, 'Form temporarily unavailable. Try again shortly.', { 'Retry-After': '60' });
  }
}
