// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../../../server/cloudflare-worker';

const assetFetch = vi.fn(async (_request: Request) => new Response('asset'));
const env = (API_ORIGIN?: string, supabase?: { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string }) => ({
  API_ORIGIN, ...supabase, ASSETS: { fetch: assetFetch },
});

afterEach(() => {
  vi.unstubAllGlobals();
  assetFetch.mockClear();
});

describe('Cloudflare workspace routing', () => {
  it('serves static routes from the asset binding and keeps workspace routes private', async () => {
    const request = new Request('https://www.example.com/workspace');
    const response = await worker.fetch(request, env());
    expect(await response.text()).toBe('asset');
    expect((assetFetch.mock.calls[0][0] as Request).url).toBe('https://www.example.com/workspace/index.html');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(response.headers.get('cache-control')).toContain('no-store');
    // Stage-1 legacy alias: /lab permanently redirects to /workspace.
    const legacy = await worker.fetch(new Request('https://www.example.com/lab'), env());
    expect(legacy.status).toBe(308);
    expect(legacy.headers.get('location')).toBe('/workspace');
  });

  it('serves public HTML with indexable headers and preserves static files', async () => {
    const response = await worker.fetch(new Request('https://www.example.com/blog/first-react-project'), env());
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toBe('index, follow');
    expect((assetFetch.mock.calls[0][0] as Request).url).toBe('https://www.example.com/blog/first-react-project/index.html');
    const sitemap = new Request('https://www.example.com/sitemap.xml');
    await worker.fetch(sitemap, env());
    expect(assetFetch).toHaveBeenLastCalledWith(sitemap);
    const ads = new Request('https://www.example.com/ads.txt');
    await worker.fetch(ads, env());
    expect(assetFetch).toHaveBeenLastCalledWith(ads);
  });

  it('returns a real 404 for missing pages and redirects duplicate HTML once', async () => {
    const missing = await worker.fetch(new Request('https://www.example.com/blog/missing'), env());
    expect(missing.status).toBe(404);
    expect(missing.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect((assetFetch.mock.calls[0][0] as Request).url).toBe('https://www.example.com/404.html');
    const redirect = await worker.fetch(new Request('https://www.example.com/blog/?utm=guide'), env());
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get('location')).toBe('/blog?utm=guide');
  });

  it('fails closed when the API origin is absent or invalid', async () => {
    const request = new Request('https://www.example.com/api/health');
    expect((await worker.fetch(request, env())).status).toBe(503);
    expect((await worker.fetch(request, env('https://api.example.com/private'))).status).toBe(503);
    expect((await worker.fetch(request, env('http://api.example.com'))).status).toBe(503);
    expect(assetFetch).not.toHaveBeenCalled();
  });

  it('proxies API methods, bodies and auth headers without exposing the backend origin', async () => {
    const upstream = vi.fn(async (_request: Request) => new Response('ok'));
    vi.stubGlobal('fetch', upstream);
    const request = new Request('https://www.example.com/api/workspace/projects?limit=2', {
      method: 'POST', headers: { Authorization: 'Bearer token', Origin: 'https://www.example.com', 'Content-Type': 'application/json' }, body: '{"name":"test"}',
    });
    expect(await (await worker.fetch(request, env('https://api.example.com'))).text()).toBe('ok');
    const forwarded = upstream.mock.calls[0][0] as Request;
    expect(forwarded.url).toBe('https://api.example.com/api/workspace/projects?limit=2');
    expect(forwarded.method).toBe('POST');
    expect(forwarded.headers.get('authorization')).toBe('Bearer token');
    expect(forwarded.headers.get('origin')).toBe('https://www.example.com');
    expect(forwarded.headers.get('x-forwarded-host')).toBe('www.example.com');
    expect(forwarded.headers.get('x-forwarded-proto')).toBe('https');
    expect(await forwarded.text()).toBe('{"name":"test"}');
  });

  it('serves the public runtime config script without touching assets', async () => {
    const response = await worker.fetch(
      new Request('https://www.example.com/__clab/config.js'),
      env(undefined, { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/javascript');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.text();
    expect(body).toContain('window.__CLAB_PUBLIC_CONFIG__=');
    expect(body).toContain('sb_publishable_x');
    expect(assetFetch).not.toHaveBeenCalled();
  });

  it('never serves secret keys from the runtime config script', async () => {
    const response = await worker.fetch(
      new Request('https://www.example.com/__clab/config.js'),
      env(undefined, { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_secret_do-not-leak' }),
    );
    const body = await response.text();
    expect(body).not.toContain('sb_secret_do-not-leak');
    expect(body).not.toContain('__CLAB_PUBLIC_CONFIG__=');
  });

  it('returns a JSON 503 when the upstream cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const response = await worker.fetch(new Request('https://www.example.com/api/health'), env('https://api.example.com'));
    expect(response.status).toBe(503);
    expect((await response.json()).ok).toBe(false);
  });
});
