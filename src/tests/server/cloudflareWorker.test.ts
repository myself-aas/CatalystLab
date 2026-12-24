// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../../../server/cloudflare-worker';

const assetFetch = vi.fn(async () => new Response('asset'));
const env = (API_ORIGIN?: string) => ({ API_ORIGIN, ASSETS: { fetch: assetFetch } });

afterEach(() => {
  vi.unstubAllGlobals();
  assetFetch.mockClear();
});

describe('Cloudflare workspace routing', () => {
  it('serves static routes from the asset binding', async () => {
    const request = new Request('https://www.example.com/lab');
    expect(await (await worker.fetch(request, env())).text()).toBe('asset');
    expect(assetFetch).toHaveBeenCalledWith(request);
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
    const request = new Request('https://www.example.com/api/lab/projects?limit=2', {
      method: 'POST', headers: { Authorization: 'Bearer token', Origin: 'https://www.example.com', 'Content-Type': 'application/json' }, body: '{"name":"test"}',
    });
    expect(await (await worker.fetch(request, env('https://api.example.com'))).text()).toBe('ok');
    const forwarded = upstream.mock.calls[0][0] as Request;
    expect(forwarded.url).toBe('https://api.example.com/api/lab/projects?limit=2');
    expect(forwarded.method).toBe('POST');
    expect(forwarded.headers.get('authorization')).toBe('Bearer token');
    expect(forwarded.headers.get('origin')).toBe('https://www.example.com');
    expect(forwarded.headers.get('x-forwarded-host')).toBe('www.example.com');
    expect(forwarded.headers.get('x-forwarded-proto')).toBe('https');
    expect(await forwarded.text()).toBe('{"name":"test"}');
  });

  it('returns a JSON 503 when the upstream cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const response = await worker.fetch(new Request('https://www.example.com/api/health'), env('https://api.example.com'));
    expect(response.status).toBe(503);
    expect((await response.json()).ok).toBe(false);
  });
});
