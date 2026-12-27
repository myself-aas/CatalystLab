// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { reservedLabels, type DnsBaseline, type DnsRecord } from '../../../scripts/phase0-baseline';
import { CloudflareApiError, type LiveDomain, type LiveRoute, type LiveState } from '../../../scripts/phase1-routing';
import { acceptPhase1, applyPhase1, auditPreflight, compareMarketing, normalizeHeaders, PHASE1_ACCOUNT_ID, PHASE1_TARGETS, PHASE1_ZONE_ID, preflightPhase1, retry, safeHeaders, type HeaderPair, type Phase1Baseline, type Phase1Cloud, type Phase1Network, type Phase1Target } from '../../../scripts/phase1-live';

const ZONE = 'catalystlab.tech';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const marketingHosts = [ZONE, `www.${ZONE}`];
const headers = (ray = 'ray-1', date = 'Thu, 01 Jan 2026 00:00:00 GMT'): HeaderPair[] => [
  { name: 'Content-Type', value: 'text/html' }, { name: 'Server', value: 'cloudflare' }, { name: 'Date', value: date }, { name: 'CF-Ray', value: ray }, { name: 'CF-Request-ID', value: 'request-1' }, { name: 'X-Request-ID', value: 'request-2' },
];
const dns = (id: string, name: string, type = 'AAAA', content = '100::', proxied = true): DnsRecord => ({ id, name, type, content, ttl: 1, proxied });
const baseRecords = (): DnsRecord[] => [
  dns('apex', ZONE), dns('www', `www.${ZONE}`),
  dns('txt-spf', ZONE, 'TXT', 'spf', false), dns('txt-firebase', ZONE, 'TXT', 'firebase', false), dns('txt-hosting', ZONE, 'TXT', 'hosting', false), dns('txt-other', ZONE, 'TXT', 'other', false),
  dns('dkim-mail', `mail._domainkey.${ZONE}`, 'CNAME', 'mail.example', false), dns('dkim-other', `other._domainkey.${ZONE}`, 'CNAME', 'other.example', false),
];
const targetRecord = (target: Phase1Target): DnsRecord => dns(`created-${target.key}`, target.hostname);
const domains = (): LiveDomain[] => marketingHosts.map((hostname) => ({ id: `domain-${hostname}`, hostname, service: 'catalystlab', zone_id: PHASE1_ZONE_ID, environment: 'production' }));
const certificate = { type: 'universal', status: 'active', hosts: [ZONE, `*.${ZONE}`] };

function baseline(records: DnsRecord[]): DnsBaseline {
  return { schemaVersion: 1, zone: ZONE, source: 'cloudflare-api', status: 'complete', recordCount: records.length, records: structuredClone(records), reservedLabels: reservedLabels(records) };
}

function fakeCloud(options: { populated?: boolean; auto?: boolean; failTenant?: boolean } = {}) {
  let records = baseRecords();
  let routes: LiveRoute[] = [];
  if (options.populated) { records = [...records, ...PHASE1_TARGETS.map(targetRecord)]; routes = PHASE1_TARGETS.map((target) => ({ id: `route-${target.key}`, pattern: target.pattern, script: target.worker })); }
  let currentDomains = domains();
  const operations: string[] = [];
  const state = (): LiveState => ({ routes: structuredClone(routes), domains: structuredClone(currentDomains), certificatePacks: [certificate], dns: baseline(records) });
  const cloud: Phase1Cloud = {
    state: async () => state(),
    dns: async () => baseline(records),
    routes: async () => structuredClone(routes),
    async createDns(target) { operations.push(`dns:${target.hostname}`); const record = targetRecord(target); records.push(record); return record.id; },
    async deleteDns(id) { operations.push(`delete:${id}`); records = records.filter((record) => record.id !== id); },
    async createRoute(target) { operations.push(`route:${target.pattern}`); routes.push({ id: `route-${target.key}`, pattern: target.pattern, script: target.worker }); },
    async deploy(target, sha) {
      operations.push(`deploy:${target.worker}:${sha}`);
      if (target.key === 'tenant' && options.failTenant) throw new Error('fixture: tenant deployment failed');
      if (options.auto !== false && !routes.some((route) => route.pattern === target.pattern)) routes.push({ id: `route-${target.key}`, pattern: target.pattern, script: target.worker });
    },
  };
  return { cloud, operations, state, setRecords(value: DnsRecord[]) { records = value; }, setRoutes(value: LiveRoute[]) { routes = value; }, setDomains(value: LiveDomain[]) { currentDomains = value; } };
}

function fakeNetwork(options: { deeperTls?: boolean; deeperStatus?: number; hookOwner?: string; marketingDrift?: boolean } = {}) {
  const calls: string[] = [];
  const network: Phase1Network = {
    async http(host, pathname, body) {
      calls.push(`http:${host}${pathname}`);
      if (marketingHosts.includes(host)) return { status: 200, headers: options.marketingDrift ? [...headers('ray-2', 'Fri, 02 Jan 2026 00:00:00 GMT'), { name: 'X-Changed', value: 'yes' }] : headers('ray-2', 'Fri, 02 Jan 2026 00:00:00 GMT') };
      if (host === `a.b.${ZONE}`) return { status: options.deeperStatus ?? 404, headers: [] };
      if (pathname === '/') return { status: 404, headers: [] };
      const target = host === `anything.${ZONE}` ? PHASE1_TARGETS[3] : PHASE1_TARGETS.find((item) => item.hostname === host);
      if (!target) throw new Error(`Unexpected hostname ${host}`);
      return { status: 200, headers: [{ name: 'Content-Type', value: 'application/json' }], ...(body ? { body: JSON.stringify({ ok: true, worker: target.key === 'webhook' && options.hookOwner ? options.hookOwner : target.worker, routePattern: target.pattern, buildSha: SHA }) } : {}) };
    },
    async tls(host) {
      calls.push(`tls:${host}`);
      if (host === `a.b.${ZONE}` && options.deeperTls === false) throw new Error('fixture: certificate not valid for deeper hostname');
      return { authorized: true, protocol: 'TLSv1.3', subject: ZONE, issuer: 'fixture CA', subjectAltName: `DNS:${ZONE}, DNS:*.${ZONE}`, validFrom: '2026-01-01', validTo: '2027-01-01', fingerprint256: 'fixture' };
    },
  };
  return { network, calls };
}

async function preflight(fake: ReturnType<typeof fakeCloud>, network = fakeNetwork().network): Promise<Phase1Baseline> {
  return preflightPhase1(fake.cloud, network, { buildSha: SHA, runId: '123' });
}

describe('Phase 1 live orchestration', () => {
  it('captures marketing headers and permits the eight-record baseline without mutating', async () => {
    const fake = fakeCloud();
    const baseline = await preflight(fake);
    expect(auditPreflight(fake.state())).toEqual([]);
    expect(baseline.dns).toHaveLength(8);
    expect(baseline.marketing[ZONE].status).toBe(200);
    expect(fake.operations).toEqual([]);
  });

  it('refuses DNS, route and marketing ownership conflicts before mutation', async () => {
    const fake = fakeCloud();
    fake.setRecords([...baseRecords(), dns('conflict', `api.${ZONE}`, 'A', '192.0.2.1', false)]);
    expect(auditPreflight(fake.state())).toEqual(expect.arrayContaining([expect.stringContaining('DNS ownership conflict at api.catalystlab.tech')]));
    fake.setRecords(baseRecords());
    fake.setRoutes([{ pattern: `hooks.${ZONE}/*`, script: 'tenant-router' }]);
    expect(auditPreflight(fake.state())).toEqual(expect.arrayContaining([expect.stringContaining('Route ownership conflict at hooks.catalystlab.tech/*')]));
    fake.setRoutes([{ pattern: `other.${ZONE}/*`, script: 'other' }]);
    expect(auditPreflight(fake.state())).toEqual(expect.arrayContaining([expect.stringContaining('Unexpected Worker route')]));
    fake.setRoutes([]);
    fake.setDomains([{ hostname: ZONE, service: 'tenant-router' }, { hostname: `www.${ZONE}`, service: 'catalystlab' }]);
    expect(auditPreflight(fake.state())).toEqual(expect.arrayContaining([expect.stringContaining('marketing Custom Domain')]));
  });

  it('deploys exactly the four edge configs in order and lets Wrangler attach routes once', async () => {
    const fake = fakeCloud();
    const baseline = await preflight(fake);
    const result = await applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 });
    expect(result.deployed).toEqual(['deploy-api', 'webhook-in', 'oauth-callback', 'tenant-router']);
    expect(fake.operations.filter((operation) => operation.startsWith('deploy:'))).toEqual(PHASE1_TARGETS.map((target) => `deploy:${target.worker}:${SHA}`));
    expect(fake.operations.filter((operation) => operation.startsWith('route:'))).toEqual([]);
    expect(fake.state().routes).toHaveLength(4);
    expect((fake.state().dns as DnsBaseline).records).toHaveLength(12);
    expect(result.dns).toEqual(PHASE1_TARGETS.map((target) => ({ hostname: target.hostname, action: 'created' })));
  });

  it('is idempotent when DNS and routes already exist', async () => {
    const fake = fakeCloud({ populated: true });
    const baseline = await preflight(fake);
    const result = await applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 });
    expect(result.dns.every((item) => item.action === 'existing')).toBe(true);
    expect(result.routes.every((item) => item.action === 'existing')).toBe(true);
    expect(fake.operations.filter((operation) => operation.startsWith('dns:') || operation.startsWith('route:'))).toEqual([]);
    expect(fake.state().routes).toHaveLength(4);
  });

  it('creates a missing route through the zone API only after Wrangler did not attach it', async () => {
    const fake = fakeCloud({ auto: false });
    const baseline = await preflight(fake);
    const result = await applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 });
    expect(fake.operations.filter((operation) => operation.startsWith('route:'))).toEqual(PHASE1_TARGETS.map((target) => `route:${target.pattern}`));
    expect(result.routes.every((item) => item.action === 'api')).toBe(true);
    expect(fake.state().routes).toHaveLength(4);
  });

  it('rolls back only a wildcard DNS record created by this run if tenant deployment fails', async () => {
    const fake = fakeCloud({ failTenant: true });
    const baseline = await preflight(fake);
    await expect(applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('wildcard rollback: deleted only the wildcard DNS record created by this run');
    expect(fake.operations).toContain('delete:created-tenant');
    expect((fake.state().dns as DnsBaseline).records).toHaveLength(11);
    expect(fake.state().routes).toHaveLength(3);
    expect(fake.operations).not.toContain('delete:created-deploy');
  });

  it('never deletes pre-existing matching wildcard DNS when tenant deployment fails', async () => {
    const fake = fakeCloud({ failTenant: true });
    fake.setRecords([...baseRecords(), targetRecord(PHASE1_TARGETS[3])]);
    const baseline = await preflight(fake);
    await expect(applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('wildcard DNS was not created by this run');
    expect(fake.operations.filter((operation) => operation.startsWith('delete:'))).toEqual([]);
  });

  it('accepts 12 records, four owners, first-level TLS and deeper 404 when TLS succeeds', async () => {
    const fake = fakeCloud();
    const network = fakeNetwork();
    const baseline = await preflight(fake, network.network);
    await applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 });
    const result = await acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 });
    expect(result).toMatchObject({ status: 'passed', dnsRecords: 12, workerRoutes: 4, deeper: { tls: 'verified', statuses: [404, 404] } });
    expect(result.health).toEqual(expect.arrayContaining([
      { hostname: `anything.${ZONE}`, status: 200, worker: 'tenant-router', buildSha: SHA },
      { hostname: `hooks.${ZONE}`, status: 200, worker: 'webhook-in', buildSha: SHA },
      { hostname: `api.${ZONE}`, status: 200, worker: 'deploy-api', buildSha: SHA },
      { hostname: `auth.${ZONE}`, status: 200, worker: 'oauth-callback', buildSha: SHA },
    ]));
  });

  it('skips deeper HTTP only when its TLS cannot validate', async () => {
    const fake = fakeCloud({ populated: true });
    const network = fakeNetwork({ deeperTls: false });
    const baseline = await preflight(fake, network.network);
    const result = await acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 });
    expect(result.deeper).toMatchObject({ tls: 'unavailable' });
    expect(network.calls.filter((call) => call.startsWith(`http:a.b.${ZONE}`))).toEqual([]);
  });

  it('fails finite acceptance when deeper TLS succeeds but HTTP is not 404', async () => {
    const fake = fakeCloud({ populated: true });
    const network = fakeNetwork({ deeperStatus: 200 });
    const baseline = await preflight(fake, network.network);
    const onError = vi.fn();
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 2, intervalMs: 0, onError })).rejects.toThrow('TLS succeeded but HTTP returned 200, 200; expected 404');
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('fails finite acceptance when hooks is owned by the wildcard worker', async () => {
    const fake = fakeCloud({ populated: true });
    const network = fakeNetwork({ hookOwner: 'tenant-router' });
    const baseline = await preflight(fake, network.network);
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 2, intervalMs: 0 })).rejects.toThrow('hooks.catalystlab.tech/__health ownership mismatch');
  });

  it('ignores only volatile header values and hashes sensitive values for exact comparison', async () => {
    const before = { status: 200, headers: [...headers(), { name: 'Set-Cookie', value: 'fixture-session' }] };
    const after = { status: 200, headers: [...headers('different', 'different'), { name: 'Set-Cookie', value: 'fixture-session' }] };
    const baseline: Phase1Baseline = { schemaVersion: 1, accountId: PHASE1_ACCOUNT_ID, zoneId: PHASE1_ZONE_ID, buildSha: SHA, runId: null, capturedAt: '2026-01-01', dns: baseRecords(), domains: domains(), routes: [], marketing: { [ZONE]: { status: before.status, headers: safeHeaders(before.headers) }, [`www.${ZONE}`]: { status: 200, headers: safeHeaders(headers()) } } };
    expect(compareMarketing(baseline, { [ZONE]: after, [`www.${ZONE}`]: { status: 200, headers: headers('new', 'new') } })).toEqual([]);
    expect(normalizeHeaders(after.headers)).toEqual(normalizeHeaders(before.headers));
    expect(safeHeaders(before.headers).find((header) => header.name === 'Set-Cookie')?.value).toMatch(/^sha256:/);
    expect(compareMarketing(baseline, { [ZONE]: { status: 200, headers: [...after.headers, { name: 'X-Changed', value: 'yes' }] }, [`www.${ZONE}`]: { status: 200, headers: headers() } })).toEqual([`${ZONE}: marketing headers changed beyond the four volatile values (x-changed: [] -> ["yes"]).`]);
  });

  it('fails nonvolatile marketing header drift in live acceptance', async () => {
    const fake = fakeCloud({ populated: true });
    const baselineNetwork = fakeNetwork().network;
    const baseline = await preflight(fake, baselineNetwork);
    const network = fakeNetwork({ marketingDrift: true });
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('marketing headers changed beyond the four volatile values');
  });

  it('retries transient failures finitely but stops immediately on permission errors', async () => {
    const transient = vi.fn().mockRejectedValueOnce(new Error('temporary')).mockResolvedValue('ok');
    await expect(retry(transient, { attempts: 2, intervalMs: 0 })).resolves.toBe('ok');
    expect(transient).toHaveBeenCalledTimes(2);
    const denied = vi.fn().mockRejectedValue(new CloudflareApiError(403, 'GET /fixture', 10000));
    await expect(retry(denied, { attempts: 18, intervalMs: 0 })).rejects.toThrow('HTTP 403');
    expect(denied).toHaveBeenCalledTimes(1);
  });

  it('wires a manual-only guarded Production workflow with exact IDs, secret and evidence', () => {
    const workflow = readFileSync('.github/workflows/phase1-live.yml', 'utf8');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/^\s+(push|pull_request):/m);
    expect(workflow).toContain('confirm:');
    expect(workflow).toContain('required: true');
    expect(workflow).toContain('type: string');
    expect(workflow).toContain('environment: Production');
    expect(workflow).toContain(`CLOUDFLARE_ACCOUNT_ID: '${PHASE1_ACCOUNT_ID}'`);
    expect(workflow).toContain(`CLOUDFLARE_ZONE_ID: '${PHASE1_ZONE_ID}'`);
    expect(workflow).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(workflow).toContain('if [ "${CONFIRMATION:-}" != \'APPLY\' ]');
    expect(workflow).toContain('node-version-file: .nvmrc');
    expect(workflow).toContain('npx wrangler whoami --json');
    expect(workflow).toContain('npm run phase1:live -- preflight');
    expect(workflow).toContain('npm run phase1:live -- apply');
    expect(workflow).toContain('npm run phase1:live -- accept');
    expect(workflow).toContain('if: always()');
    expect(workflow).toContain('phase1-live-evidence');
    expect(workflow).not.toContain('wrangler deploy --env production');
  });
});
