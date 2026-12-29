import type { AssetCache } from './types';

/**
 * The Workers Cache API, looked up on each call. Workers always provides `caches`; the lookup is deferred so this module
 * also loads where it is absent (node tests). The asset cache, the route cache and the rate-limit fallback all use it.
 */
type CacheApi = { default: { match(request: string): Promise<Response | undefined>; put(request: string, response: Response): Promise<void>; delete(request: string): Promise<boolean> } };
export function workersCache(): AssetCache {
  const api = () => (globalThis as unknown as { caches?: CacheApi }).caches?.default;
  return {
    match: (request) => api()?.match(request),
    put: (request, response) => api()?.put(request, response),
    delete: (request) => api()?.delete(request) ?? false,
  };
}
