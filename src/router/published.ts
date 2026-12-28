import type { D1Database } from '../api/apps';
import type { AssetGetOptions, AssetStore } from '../storage/types';
import { AssetEgressCapError, AssetPreconditionFailed, AssetRangeNotSatisfiable, assetKey, assetResponse } from '../storage/utils';
import { publishPath } from '../storage/publishManifest';
import { notFound } from '../workers/routes';

interface PublishedRoute { id: string; subdomain: string; current_version: string; asset_prefix: string; entry: string }

function conditions(request: Request): AssetGetOptions {
  const headers = request.headers;
  return {
    ...(headers.has('if-none-match') ? { ifNoneMatch: headers.get('if-none-match')! } : {}),
    ...(headers.has('if-match') ? { ifMatch: headers.get('if-match')! } : {}),
    ...(headers.has('if-modified-since') ? { ifModifiedSince: headers.get('if-modified-since')! } : {}),
    ...(headers.has('if-unmodified-since') ? { ifUnmodifiedSince: headers.get('if-unmodified-since')! } : {}),
    ...(headers.has('if-range') ? { ifRange: headers.get('if-range')! } : {}),
  };
}

function relative(url: URL): string | null {
  if (/%2f|%5c/i.test(url.pathname)) return null;
  try {
    const path = decodeURIComponent(url.pathname.slice(1));
    if (!path) return '';
    if (path.endsWith('/')) { const normalized = publishPath(path.slice(0, -1)); return normalized ? `${normalized}/` : null; }
    return publishPath(path);
  } catch { return null; }
}

async function range(request: Request, key: string, store: AssetStore): Promise<AssetGetOptions['range'] | undefined> {
  const header = request.headers.get('range'); if (!header) return undefined;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) throw new AssetRangeNotSatisfiable(0);
  if (!match[1]) {
    const metadata = await store.head(key); const length = Number(match[2]);
    if (!metadata) return undefined;
    if (!Number.isSafeInteger(length) || length <= 0) throw new AssetRangeNotSatisfiable(metadata.size);
    return { offset: Math.max(0, metadata.size - length), length: Math.min(metadata.size, length) };
  }
  const start = Number(match[1]); const end = match[2] ? Number(match[2]) : undefined;
  if (!Number.isSafeInteger(start) || (end !== undefined && (!Number.isSafeInteger(end) || end < start))) throw new AssetRangeNotSatisfiable(0);
  return { offset: start, ...(end === undefined ? {} : { length: end - start + 1 }) };
}

/** Phase 4 minimum serving seam: exact published files and the root entry, without a route cache that could delay activation. */
export async function servePublishedTenant(request: Request, label: string, db: D1Database | undefined, store: AssetStore | undefined): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS' } });
  if (!db || !store) return notFound();
  const url = new URL(request.url); if (url.pathname === '/__clab-route') return notFound();
  const path = relative(url); if (path === null) return notFound();
  let route: PublishedRoute | null;
  try { route = await db.prepare("SELECT a.id, a.subdomain, a.current_version, v.asset_prefix, v.entry FROM apps a JOIN versions v ON v.id = a.current_version AND v.app_id = a.id WHERE a.subdomain = ? AND a.status = 'live' AND v.status = 'active'").bind(label).first<PublishedRoute>(); }
  catch { return new Response('Temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } }); }
  if (!route || route.asset_prefix !== `apps/${route.id}/${route.current_version}/`) return notFound();
  const candidates = path === '' ? [route.entry] : path.endsWith('/') ? [`${path}index.html`] : [path, `${path}/index.html`, `${path}.html`];
  for (const candidate of candidates) {
    if (!publishPath(candidate)) continue;
    const key = assetKey(route.id, route.current_version, candidate);
    try {
      const opts = conditions(request);
      const selected = await range(request, key, store); if (selected) opts.range = selected;
      if (request.method === 'HEAD') {
        const metadata = await store.head(key, opts); if (!metadata) continue;
        return assetResponse(key, metadata, 'HEAD');
      }
      const result = await store.get(key, opts); if (!result) continue;
      return assetResponse(key, result, 'GET');
    } catch (error) {
      if (error instanceof AssetRangeNotSatisfiable) return new Response('Range not satisfiable', { status: 416, headers: { 'Content-Range': `bytes */${error.size}`, 'Cache-Control': 'no-store' } });
      if (error instanceof AssetPreconditionFailed) return new Response('Precondition failed', { status: 412, headers: { 'Cache-Control': 'no-store' } });
      if (error instanceof AssetEgressCapError) return new Response('Asset origin allowance exceeded', { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
      return new Response('Temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
    }
  }
  return notFound();
}
