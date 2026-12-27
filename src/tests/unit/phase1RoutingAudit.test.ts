// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { auditLiveRouting, auditRoutingConfigs, auditRoutingDns, cloudflare, fetchLiveRouting, readRoutingConfigs } from '../../../scripts/phase1-routing';

const configs = () => ({
  marketing: { name: 'catalystlab', main: './server/cloudflare-worker.ts', env: { production: { name: 'catalystlab', workers_dev: false, preview_urls: false, vars: { APP_ORIGIN: 'https://www.catalystlab.tech' }, routes: [{ pattern: 'catalystlab.tech', custom_domain: true }, { pattern: 'www.catalystlab.tech', custom_domain: true }] } } },
  tenant: { name: 'tenant-router', main: '../../src/workers/tenant-router.ts', workers_dev: false, preview_urls: false, routes: [{ pattern: '*.catalystlab.tech/*', zone_name: 'catalystlab.tech' }], services: [{ binding: 'MARKETING', service: 'catalystlab' }] },
  deploy: { name: 'deploy-api', main: '../../src/workers/deploy-api.ts', workers_dev: false, preview_urls: false, routes: [{ pattern: 'api.catalystlab.tech/*', zone_name: 'catalystlab.tech' }] },
  webhook: { name: 'webhook-in', main: '../../src/workers/webhook-in.ts', workers_dev: false, preview_urls: false, routes: [{ pattern: 'hooks.catalystlab.tech/*', zone_name: 'catalystlab.tech' }] },
  oauth: { name: 'oauth-callback', main: '../../src/workers/oauth-callback.ts', workers_dev: false, preview_urls: false, routes: [{ pattern: 'auth.catalystlab.tech/*', zone_name: 'catalystlab.tech' }] },
});

describe('Phase 1 routing config audit', () => {
  it('accepts the production marketing route and all explicit control-plane routes', () => {
    expect(auditRoutingConfigs(configs())).toEqual([]);
  });

  it('reads the checked-in Wrangler configurations without requiring Cloudflare access', async () => {
    expect(auditRoutingConfigs(await readRoutingConfigs(process.cwd()))).toEqual([]);
  });

  it('runs the local audit command and reports the current DNS snapshot status', () => {
    const snapshot = JSON.parse(readFileSync('docs/dns-baseline.json', 'utf8')) as { status: string };
    const output = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/phase1-routing.ts'], { cwd: process.cwd(), encoding: 'utf8' });
    expect(output).toContain('[phase1] Local Wrangler routing: 5 Workers verified.');
    expect(output).toContain(snapshot.status === 'blocked' ? '[phase1] DNS: blocked' : '[phase1] DNS: snapshot contains');
  });

  it('fails strict mode only while the authoritative DNS snapshot is blocked', () => {
    const snapshot = JSON.parse(readFileSync('docs/dns-baseline.json', 'utf8')) as { status: string };
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/phase1-routing.ts', '--require-complete'], { cwd: process.cwd(), encoding: 'utf8' });
    if (snapshot.status === 'blocked') {
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Phase 1 DNS snapshot is incomplete; live acceptance remains blocked.');
    } else {
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('[phase1] DNS: snapshot contains');
    }
  });

  it('rejects route, preview, marketing-origin and service-binding drift', () => {
    const broken = configs();
    broken.marketing.env.production.vars.APP_ORIGIN = 'https://wrong.example';
    broken.tenant.workers_dev = true;
    broken.tenant.preview_urls = true;
    broken.tenant.services[0].service = 'wrong-worker';
    broken.webhook.routes[0].pattern = '*.catalystlab.tech/*';
    expect(auditRoutingConfigs(broken)).toEqual(expect.arrayContaining([
      'marketing: APP_ORIGIN must remain https://www.catalystlab.tech.',
      'tenant: workers_dev must be false for production.',
      'tenant: preview_urls must be false for production.',
      'tenant: MARKETING must bind exactly once to the catalystlab Worker.',
      'webhook: expected exactly one route hooks.catalystlab.tech/* in zone catalystlab.tech.',
    ]));
  });

  it('rejects wildcard route ownership drift and duplicate wildcard declarations', () => {
    const broken = configs();
    broken.tenant.routes[0].pattern = 'tenant.catalystlab.tech/*';
    broken.webhook.routes[0].pattern = '*.catalystlab.tech/*';
    expect(auditRoutingConfigs(broken)).toEqual(expect.arrayContaining([
      'tenant: expected exactly one route *.catalystlab.tech/* in zone catalystlab.tech.',
      'wildcard route must be owned only by tenant-router; found in webhook.',
    ]));
    const duplicate = configs();
    duplicate.deploy.routes.push({ pattern: '*.catalystlab.tech/*', zone_name: 'catalystlab.tech' });
    expect(auditRoutingConfigs(duplicate)).toContain('wildcard route must be declared exactly once across all configs; found 2.');
  });

  it('rejects apex/www tenant Custom Domains and missing marketing Custom Domains', () => {
    const broken = configs();
    broken.tenant.routes.push({ pattern: 'www.catalystlab.tech', custom_domain: true } as never);
    broken.marketing.env.production.routes = [{ pattern: 'www.catalystlab.tech/*', zone_name: 'catalystlab.tech' } as never];
    expect(auditRoutingConfigs(broken)).toEqual(expect.arrayContaining([
      'tenant: Custom Domains are forbidden on edge Workers (apex/www must stay on marketing).',
      'marketing: apex and www must remain declared as Custom Domains (catalystlab.tech and www.catalystlab.tech).',
      'marketing: Worker routes are forbidden; apex/www must remain Custom Domains.',
    ]));
  });

  it('asserts exactly four live routes and marketing-only Custom Domains', () => {
    const state = {
      routes: [
        { pattern: '*.catalystlab.tech/*', script: 'tenant-router' },
        { pattern: 'api.catalystlab.tech/*', script: 'deploy-api' },
        { pattern: 'hooks.catalystlab.tech/*', script: 'webhook-in' },
        { pattern: 'auth.catalystlab.tech/*', script: 'oauth-callback' },
      ],
      domains: [{ hostname: 'catalystlab.tech', service: 'catalystlab' }, { hostname: 'www.catalystlab.tech', service: 'catalystlab' }],
      certificatePacks: [{ type: 'universal', hosts: ['catalystlab.tech', '*.catalystlab.tech'], status: 'active' }],
      dns: { status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: 12, records: [], reservedLabels: [] },
    };
    expect(auditLiveRouting(state)).toContain('live: expected 12 DNS records; found 0.');
    state.routes[1].script = 'tenant-router';
    state.domains.push({ hostname: 'www.catalystlab.tech', service: 'tenant-router' });
    expect(auditLiveRouting(state)).toEqual(expect.arrayContaining([
      'live: api.catalystlab.tech/* must route to deploy-api; found tenant-router.',
      'live: tenant-router must not have Custom Domains (www.catalystlab.tech).',
      'live: marketing Custom Domain www.catalystlab.tech must belong exactly once to catalystlab.',
    ]));
  });

  it('accepts the complete live estate without confusing marketing Custom Domains with Worker routes', () => {
    const records = [
      { name: 'catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'www.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: '*.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'api.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'hooks.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'auth.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'catalystlab.tech', type: 'TXT', content: 'spf', proxied: false },
      { name: 'catalystlab.tech', type: 'TXT', content: 'firebase', proxied: false },
      { name: 'catalystlab.tech', type: 'TXT', content: 'hosting-site=clabhub', proxied: false },
      { name: 'catalystlab.tech', type: 'TXT', content: 'other', proxied: false },
      { name: 'mail._domainkey.catalystlab.tech', type: 'CNAME', content: 'dkim.example', proxied: false },
      { name: 'other._domainkey.catalystlab.tech', type: 'CNAME', content: 'dkim.example', proxied: false },
    ];
    const state = {
      routes: [
        { pattern: '*.catalystlab.tech/*', script: 'tenant-router' }, { pattern: 'api.catalystlab.tech/*', script: 'deploy-api' },
        { pattern: 'hooks.catalystlab.tech/*', script: 'webhook-in' }, { pattern: 'auth.catalystlab.tech/*', script: 'oauth-callback' },
      ],
      domains: [{ hostname: 'catalystlab.tech', service: 'catalystlab' }, { hostname: 'www.catalystlab.tech', service: 'catalystlab' }],
      certificatePacks: [{ type: 'universal', hosts: ['catalystlab.tech', '*.catalystlab.tech'], status: 'active' }],
      dns: { status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: 12, records, reservedLabels: ['@', '*', 'www', 'staging', 'api', 'hooks', 'auth', 'mail', 'mail._domainkey', 'other', 'other._domainkey'] },
    };
    expect(auditLiveRouting(state)).toEqual([]);
  });

  it('reads live state without exposing credentials and reports API failures', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/zones/0123456789abcdef0123456789abcdef')) return Response.json({ success: true, result: { id: '0123456789abcdef0123456789abcdef', name: 'catalystlab.tech', account: { id: 'account-fixture' } } });
      if (url.pathname.endsWith('/workers/routes')) return Response.json({ success: true, result: [] });
      if (url.pathname.endsWith('/workers/domains')) return Response.json({ success: true, result: [] });
      if (url.pathname.endsWith('/ssl/certificate_packs')) return Response.json({ success: true, result: [] });
      if (url.pathname.endsWith('/dns_records')) return Response.json({ success: true, result: [], result_info: { page: 1, total_pages: 1, total_count: 0 } });
      throw new Error('unexpected endpoint');
    });
    const state = await fetchLiveRouting({ token: 'fixture-token', zoneId: '0123456789abcdef0123456789abcdef', fetchImpl });
    expect(state.routes).toEqual([]);
    expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer fixture-token');
    await expect(fetchLiveRouting({ token: '', fetchImpl })).rejects.toThrow('CLOUDFLARE_API_TOKEN is required for live routing; no live claim.');
  });

  it('supports the alternate Custom Domains list endpoint and preserves mutation bodies without leaking tokens', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/zones/0123456789abcdef0123456789abcdef')) return Response.json({ success: true, result: { id: '0123456789abcdef0123456789abcdef', name: 'catalystlab.tech', account: { id: 'account-fixture' } } });
      if (url.pathname.endsWith('/workers/domains')) return Response.json({ success: false, errors: [{ code: 10000 }] }, { status: 404 });
      if (url.pathname.endsWith('/workers/domains/records')) return Response.json({ success: true, result: [{ hostname: 'catalystlab.tech', service: 'catalystlab' }], result_info: { page: 0, total_pages: 1, total_count: 1 } });
      if (url.pathname.endsWith('/workers/routes')) return Response.json({ success: true, result: [] });
      if (url.pathname.endsWith('/ssl/certificate_packs')) return Response.json({ success: true, result: [] });
      if (url.pathname.endsWith('/dns_records')) return Response.json({ success: true, result: [], result_info: { page: 1, total_pages: 1, total_count: 0 } });
      if (url.pathname.endsWith('/fixture')) {
        expect(init?.method).toBe('POST');
        expect(init?.body).toBe('{"pattern":"fixture"}');
        return Response.json({ success: false, errors: [{ code: 10000, message: 'fixture-token' }] }, { status: 403 });
      }
      throw new Error('unexpected endpoint');
    });
    const state = await fetchLiveRouting({ token: 'fixture-token', zoneId: '0123456789abcdef0123456789abcdef', fetchImpl });
    expect(state.domains).toEqual([{ hostname: 'catalystlab.tech', service: 'catalystlab', id: undefined, environment: undefined, zone_id: undefined }]);
    await expect(cloudflare('/fixture', 'fixture-token', fetchImpl, { method: 'POST', body: { pattern: 'fixture' } })).rejects.toThrow('HTTP 403, code 10000, POST /fixture');
    await expect(cloudflare('/fixture', 'fixture-token', fetchImpl, { method: 'POST', body: { pattern: 'fixture' }, includeErrorMessage: true })).rejects.toThrow('[REDACTED]');
  });

  it('reports blocked authoritative DNS without treating it as an empty zone', () => {
    expect(auditRoutingDns({ status: 'blocked', recordCount: null, records: [] })).toEqual({ status: 'blocked', issues: [] });
  });

  it('rejects a blocked snapshot that claims records', () => {
    expect(auditRoutingDns({ status: 'blocked', recordCount: 1, records: [{ name: 'www.catalystlab.tech' }] })).toEqual({ status: 'invalid', issues: ['A blocked DNS snapshot must not claim records or a count.'] });
  });

  it('accepts a complete snapshot with proxied control-plane records and existing www', () => {
    const records = [
      { name: '*.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'api.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'hooks.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'auth.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'www.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
    ];
    expect(auditRoutingDns({ status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: records.length, records, reservedLabels: ['@', '*', 'www', 'staging', 'api', 'hooks', 'auth'] })).toEqual({ status: 'complete', issues: [] });
  });

  it('requires a complete snapshot to come from the Cloudflare API', () => {
    expect(auditRoutingDns({ status: 'complete', zone: 'catalystlab.tech', recordCount: 0, records: [], reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] }).issues).toContain('A complete DNS snapshot must come from the Cloudflare API.');
  });

  it('rejects malformed record entries instead of silently filtering them', () => {
    const records = [null, { name: 'www.catalystlab.tech', type: 'CNAME', proxied: true }];
    expect(auditRoutingDns({ status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: 1, records, reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] }).issues).toContain('DNS snapshot records must be objects.');
  });

  it('requires reserved labels to include names and first labels derived from all DNS records', () => {
    const records = [{ name: '_selector.mail.catalystlab.tech', type: 'TXT', content: 'fixture', proxied: false }];
    expect(auditRoutingDns({ status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: 1, records, reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] }).issues).toEqual(expect.arrayContaining([
      'DNS snapshot must reserve _selector.', 'DNS snapshot must reserve _selector.mail.',
    ]));
  });

  it('rejects missing control-plane records and DNS-only www', () => {
    const records = [
      { name: '*.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'api.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'auth.catalystlab.tech', type: 'AAAA', content: '100::', proxied: true },
      { name: 'www.catalystlab.tech', type: 'CNAME', content: 'marketing.example.net', proxied: false },
    ];
    expect(auditRoutingDns({ status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: records.length, records, reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] }).issues).toEqual(expect.arrayContaining([
      'hooks.catalystlab.tech must be a proxied AAAA record pointing to 100::.',
      'www.catalystlab.tech must remain a proxied AAAA record pointing to 100:: for marketing Custom Domains.',
    ]));
  });
});
