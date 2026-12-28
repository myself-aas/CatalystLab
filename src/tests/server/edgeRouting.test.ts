// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { healthResponse } from '../../health';
import tenantRouter from '../../workers/tenant-router';
import deployApi from '../../workers/deploy-api';
import webhookIn from '../../workers/webhook-in';
import oauthCallback from '../../workers/oauth-callback';
import marketing from '../../../server/cloudflare-worker';

describe('Phase 1 edge health', () => {
  it('reports build, route, binding and remaining-budget status without exposing values', async () => {
    const request = new Request('https://api.catalystlab.tech/__health');
    const response = healthResponse(request, {
      worker: 'deploy-api', routePattern: 'api.catalystlab.tech/*', bindings: { database: 'not_configured' },
      env: { BUILD_SHA: 'abc123', REQUESTS_USED_TODAY: '25', DAILY_REQUEST_LIMIT: '100', API_ORIGIN: 'private-value' },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      ok: true, worker: 'deploy-api', buildSha: 'abc123', routePattern: 'api.catalystlab.tech/*',
      bindings: { database: 'not_configured' }, dailyRequestBudget: { limit: 100, used: 25, remaining: 75, source: 'environment' },
    });
  });

  it('reports unconfigured usage explicitly and clamps budget to zero without exposing inputs', async () => {
    const request = new Request('https://anything.catalystlab.tech/__health');
    const missing = await (await healthResponse(request, { worker: 'tenant-router', routePattern: '*', bindings: {}, env: { REQUESTS_USED_TODAY: 'invalid' } })).json();
    expect(missing.dailyRequestBudget).toEqual({ limit: 100000, used: null, remaining: null, source: 'not_configured' });
    const exhausted = await (await healthResponse(request, { worker: 'tenant-router', routePattern: '*', bindings: {}, env: { REQUESTS_USED_TODAY: '120', DAILY_REQUEST_LIMIT: '100' } })).json();
    expect(exhausted.dailyRequestBudget.remaining).toBe(0);
  });

  it('exposes marketing health without passing it to API or static routing', async () => {
    const assets = { fetch: vi.fn(async () => new Response('asset')) };
    const response = await marketing.fetch(new Request('https://www.catalystlab.tech/__health', { method: 'HEAD' }), { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
    expect(assets.fetch).not.toHaveBeenCalled();
    const get = await marketing.fetch(new Request('https://catalystlab.tech/__health'), { ASSETS: assets });
    expect((await get.json()).routePattern).toBe('catalystlab.tech, www.catalystlab.tech');
  });

  it('gives reserved API, hooks and auth hosts dedicated non-cacheable health and rejects other hosts', async () => {
    for (const [worker, host, name] of [[deployApi, 'api.catalystlab.tech', 'deploy-api'], [webhookIn, 'hooks.catalystlab.tech', 'webhook-in'], [oauthCallback, 'auth.catalystlab.tech', 'oauth-callback']] as const) {
      const response = await worker.fetch(new Request(`https://${host}/__health`), {});
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect((await response.json()).worker).toBe(name);
      expect((await worker.fetch(new Request('https://wrong.catalystlab.tech/__health'), {})).status).toBe(404);
    }
  });

  it('returns clear method errors, preserves service binding failure, and rejects unsupported tenant paths', async () => {
    for (const [worker, host] of [[deployApi, 'api.catalystlab.tech'], [webhookIn, 'hooks.catalystlab.tech'], [oauthCallback, 'auth.catalystlab.tech'], [tenantRouter, 'alice.catalystlab.tech']] as const) {
      expect((await worker.fetch(new Request(`https://${host}/__health`, { method: 'POST' }), {})).status).toBe(405);
      expect((await worker.fetch(new Request(`https://${host}/__health`, { method: 'OPTIONS' }), {})).status).toBe(204);
    }
    expect((await tenantRouter.fetch(new Request('https://www.catalystlab.tech/'), {})).status).toBe(503);
    // A missing binding is a deploy fault: 503 naming the binding, never a 404 that looks like "no such tenant".
    const unbound = await tenantRouter.fetch(new Request('https://alice.catalystlab.tech/anything'), {});
    expect(unbound.status).toBe(503);
    expect(await unbound.text()).toContain('DB');
  });

  it('forwards www to the existing marketing Worker instead of treating it as a tenant', async () => {
    const request = new Request('https://www.catalystlab.tech/');
    const marketing = { fetch: vi.fn(async () => new Response('marketing')) };
    const response = await tenantRouter.fetch(request, { MARKETING: marketing });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('marketing');
    expect(marketing.fetch).toHaveBeenCalledWith(request);
  });

  it('serves tenant health only for a valid single label and rejects reserved or invalid hosts', async () => {
    for (const host of ['alice.catalystlab.tech', 'anything.catalystlab.tech']) {
      const response = await tenantRouter.fetch(new Request(`https://${host}/__health`), {});
      expect(response.status).toBe(200);
      expect((await response.json()).worker).toBe('tenant-router');
    }
    for (const host of ['api.catalystlab.tech', 'hooks.catalystlab.tech', 'auth.catalystlab.tech', 'staging.catalystlab.tech', 'catalystlab.tech', '-bad.catalystlab.tech', 'bad-.catalystlab.tech', 'under_score.catalystlab.tech', 'catalystlab.tech.evil.example', 'www.catalystlab.tech.evil.example']) {
      expect((await tenantRouter.fetch(new Request(`https://${host}/__health`), {})).status).toBe(404);
    }
  });
});
