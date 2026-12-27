// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { auditRoutingConfigs, auditRoutingDns, readRoutingConfigs } from '../../../scripts/phase1-routing';

const configs = () => ({
  marketing: { name: 'catalystlab', main: './server/cloudflare-worker.ts', env: { production: { name: 'catalystlab', workers_dev: false, preview_urls: false, vars: { APP_ORIGIN: 'https://www.catalystlab.tech' }, routes: [{ pattern: 'www.catalystlab.tech/*', zone_name: 'catalystlab.tech' }] } } },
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
      { name: 'www.catalystlab.tech', type: 'CNAME', content: 'marketing.example.net', proxied: true },
    ];
    expect(auditRoutingDns({ status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: records.length, records, reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] })).toEqual({ status: 'complete', issues: [] });
  });

  it('requires a complete snapshot to come from the Cloudflare API', () => {
    expect(auditRoutingDns({ status: 'complete', zone: 'catalystlab.tech', recordCount: 0, records: [], reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] }).issues).toContain('A complete DNS snapshot must come from the Cloudflare API.');
  });

  it('rejects malformed record entries instead of silently filtering them', () => {
    const records = [null, { name: 'www.catalystlab.tech', type: 'CNAME', proxied: true }];
    expect(auditRoutingDns({ status: 'complete', source: 'cloudflare-api', zone: 'catalystlab.tech', recordCount: 1, records, reservedLabels: ['@', 'www', 'staging', 'api', 'hooks', 'auth'] }).issues).toContain('DNS snapshot records must be objects.');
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
      'www.catalystlab.tech must remain proxied for the marketing Worker route.',
    ]));
  });
});
