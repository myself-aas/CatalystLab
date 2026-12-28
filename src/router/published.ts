import type { D1Database } from '../api/apps';
import type { AssetCache, AssetGetOptions, AssetMetadata, AssetReadOptions, AssetStore } from '../storage/types';
import { AssetEgressCapError, AssetPreconditionFailed, AssetRangeNotSatisfiable, assetKey, assetResponse, rangeApplies, resolveRange } from '../storage/utils';
import { publishPath } from '../storage/publishManifest';
import { routeCacheKey } from '../queue/postdeploy';
import { notFound, ZONE } from '../workers/routes';

interface PublishedRoute { id: string; subdomain: string; current_version: string; asset_prefix: string; entry: string; status: string; spa: number }

export interface PublishedServeOptions {
  cache?: AssetCache;
}

/** Route lookups are cached for at most 10 seconds. Activation and suspension purge the key in their own data center; other data centers expire within this bound. */
const ROUTE_CACHE_SECONDS = 10;

/** Only extensionless navigations may receive the SPA shell; any file-like path is a 404 (never HTML-as-JS/CSS). */
export function shouldFallback(path: string, accept: string | null): boolean {
  if (/\.[a-z0-9]{1,8}$/i.test(path)) return false;
  return !accept || accept.includes('text/html');
}

function isRoute(value: unknown): value is PublishedRoute {
  if (!value || typeof value !== 'object') return false;
  const route = value as Record<string, unknown>;
  return ['id', 'subdomain', 'current_version', 'asset_prefix', 'entry', 'status'].every((key) => typeof route[key] === 'string') && typeof route.spa === 'number';
}

const UNAVAILABLE = () => new Response('Temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60', 'X-Robots-Tag': 'noindex, nofollow' } });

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

/**
 * HEAD must answer what GET would. Backends disagree: memory and R2 `head()` ignore the range, so the router
 * computes the 206 window itself from the object size (416 when out of bounds), and an If-Range mismatch yields 200.
 */
function headWithRange(metadata: AssetMetadata, selected: AssetGetOptions['range'] | undefined, conditions: AssetReadOptions): AssetMetadata {
  if (!selected || metadata.status === 304 || !rangeApplies(metadata, conditions)) return metadata;
  return { ...metadata, status: 206, range: resolveRange(metadata.size, selected) };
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

/** Cache-first: D1 is the miss path. A D1 failure never reaches the client as a raw error; a cached route keeps serving. */
async function resolveRoute(label: string, db: D1Database, cache: AssetCache | undefined): Promise<{ route: PublishedRoute | null } | { unavailable: true }> {
  const key = routeCacheKey(`${label}.${ZONE}`);
  const cached = cache ? await Promise.resolve(cache.match(key)).catch(() => undefined) : undefined;
  const cachedValue: unknown = cached ? await cached.json().catch(() => null) : null;
  const usable = isRoute(cachedValue) && cachedValue.subdomain === label && cachedValue.status === 'live' ? cachedValue : null;
  if (usable) return { route: usable };
  try {
    // Suspended rows are selected so the tenant gets 451, not a misleading 404; only live routes are cached.
    const route = await db.prepare("SELECT a.id, a.subdomain, a.current_version, v.asset_prefix, v.entry, a.status, a.spa FROM apps a JOIN versions v ON v.id = a.current_version AND v.app_id = a.id WHERE a.subdomain = ? AND a.status IN ('live', 'suspended') AND v.status = 'active'").bind(label).first<PublishedRoute>();
    if (route && cache && route.status === 'live') {
      await cache.put(key, new Response(JSON.stringify(route), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `s-maxage=${ROUTE_CACHE_SECONDS}` } }));
    }
    return { route: route ?? null };
  } catch {
    return { unavailable: true };
  }
}

/** Serves exact published files, the root entry, and the SPA shell for apps with spa=1; route metadata is cache-first with a 10 s bound. */
export async function servePublishedTenant(request: Request, label: string, db: D1Database | undefined, store: AssetStore | undefined, options: PublishedServeOptions = {}): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS' } });
  if (!db || !store) return notFound();
  const url = new URL(request.url); if (url.pathname === '/__clab-route') return notFound();
  const path = relative(url); if (path === null) return notFound();
  const resolved = await resolveRoute(label, db, options.cache);
  if ('unavailable' in resolved) return UNAVAILABLE();
  const route = resolved.route;
  if (!route) return notFound();
  if (route.status === 'suspended') return new Response('Unavailable For Legal Reasons', { status: 451, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  if (route.status !== 'live') return notFound();
  if (route.asset_prefix !== `apps/${route.id}/${route.current_version}/`) return notFound();
  const candidates = path === '' ? [route.entry] : path.endsWith('/') ? [`${path}index.html`] : [path, `${path}/index.html`, `${path}.html`];
  if (path !== '' && route.spa === 1 && shouldFallback(path, request.headers.get('accept'))) candidates.push(route.entry);
  for (const candidate of candidates) {
    if (!publishPath(candidate)) continue;
    const key = assetKey(route.id, route.current_version, candidate);
    try {
      const opts = conditions(request);
      const selected = await range(request, key, store); if (selected) opts.range = selected;
      if (request.method === 'HEAD') {
        const metadata = await store.head(key, opts); if (!metadata) continue;
        return assetResponse(key, headWithRange(metadata, selected, opts), 'HEAD');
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
