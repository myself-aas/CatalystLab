import { canonicalRoutePath, normalizeRoutePath, NOT_FOUND_ROUTE, routeFor, type RouteMetadata } from '../src/config/site';

export type NavigationTarget =
  | { kind: 'route'; route: RouteMetadata; status: number }
  | { kind: 'redirect'; location: string }
  | { kind: 'asset' }
  | { kind: 'not-found'; route: RouteMetadata; status: 404 };

export function navigationTarget(pathname: string): NavigationTarget {
  if (pathname.toLowerCase() === '/404' || pathname.toLowerCase() === '/404.html') return { kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 };
  const normalized = normalizeRoutePath(pathname);
  const canonical = canonicalRoutePath(normalized);
  if (canonical && canonical !== pathname) return { kind: 'redirect', location: canonical };
  const route = routeFor(pathname);
  if (route) return { kind: 'route', route, status: 200 };
  if (pathname.includes('.')) return { kind: 'asset' };
  return { kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 };
}

export function htmlResponseHeaders(route: RouteMetadata, status = 200): Record<string, string> {
  return {
    'X-Robots-Tag': route.public && status === 200 ? 'index, follow' : 'noindex, nofollow',
    'Cache-Control': status === 404 ? 'no-store' : route.public ? 'public, max-age=0, must-revalidate' : 'private, no-cache, no-store, must-revalidate',
  };
}
