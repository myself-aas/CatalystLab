// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { reservedLabels, type DnsBaseline, type DnsRecord } from '../../../scripts/phase0-baseline';
import { CloudflareApiError, type LiveDomain, type LiveRoute, type LiveState } from '../../../scripts/phase1-routing';
import { acceptPhase1, applyPhase1, auditPreflight, compareMarketing, curlHttpCode, fetchTokenExpiry, marketingHeaderShape, normalizeHeaders, PHASE1_ACCOUNT_ID, PHASE1_TARGETS, PHASE1_TOKEN_ID, PHASE1_ZONE_ID, preflightPhase1, retry, safeHeaders, type HeaderPair, type Phase1Baseline, type Phase1Cloud, type Phase1Network, type Phase1Target } from '../../../scripts/phase1-live';

const ZONE = 'catalystlab.tech';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const marketingHosts = [ZONE, `www.${ZONE}`];
const headers = (ray = 'ray-1', date = 'Thu, 01 Jan 2026 00:00:00 GMT', token = 'token-1', duration = 35, age = '1', maxAge = 604800): HeaderPair[] => [
  { name: 'Content-Type', value: 'text/html' }, { name: 'Server', value: 'cloudflare' }, { name: 'Date', value: date }, { name: 'CF-Ray', value: ray }, { name: 'CF-Request-ID', value: `request-${ray}` }, { name: 'X-Request-ID', value: `request-${ray}` }, { name: 'Age', value: age },
  { name: 'Server-Timing', value: 'cfCacheStatus;desc="HIT"' }, { name: 'Server-Timing', value: `cfEdge;dur=${duration},cfOrigin;dur=0,cfWorker;dur=${duration + 1}` },
  { name: 'Report-To', value: `{"group":"cf-nel","max_age":${maxAge},"endpoints":[{"url":"https://a.nel.cloudflare.com/report/v4?s=${token}&keep=1"}]}` },
  { name: 'NEL', value: `{"report_to":"cf-nel","success_fraction":0.0,"max_age":604800,"endpoints":[{"url":"https://a.nel.cloudflare.com/report/v4?s=${token}&keep=1"}]}` },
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

function fakeNetwork(options: { deeperCode?: string; deeperCurlError?: boolean; hookOwner?: string; marketingDrift?: boolean; marketingVolatile?: boolean; marketingStatus?: number; certificateSan?: string } = {}) {
  const calls: string[] = [];
  const network: Phase1Network = {
    async http(host, pathname, body) {
      calls.push(`http:${host}${pathname}`);
      if (marketingHosts.includes(host)) {
        const marketing = options.marketingVolatile ? headers('ray-2', 'Fri, 02 Jan 2026 00:00:00 GMT', 'token-2', 77, '2', 604801) : headers();
        return { status: options.marketingStatus ?? 200, headers: options.marketingDrift ? [...marketing, { name: 'X-Changed', value: 'yes' }] : marketing };
      }
      if (pathname === '/') return { status: 404, headers: [] };
      const target = host === `anything.${ZONE}` ? PHASE1_TARGETS[3] : PHASE1_TARGETS.find((item) => item.hostname === host);
      if (!target) throw new Error(`Unexpected hostname ${host}`);
      return { status: 200, headers: [{ name: 'Content-Type', value: 'application/json' }], ...(body ? { body: JSON.stringify({ ok: true, worker: target.key === 'webhook' && options.hookOwner ? options.hookOwner : target.worker, routePattern: target.pattern, buildSha: SHA }) } : {}) };
    },
    async tls(host) {
      calls.push(`tls:${host}`);
      if (host === `a.b.${ZONE}`) throw new Error('fixture: the deeper hostname must only use ordinary curl');
      return { authorized: true, protocol: 'TLSv1.3', subject: ZONE, issuer: 'fixture CA', subjectAltName: options.certificateSan ?? `DNS:${ZONE}, DNS:*.${ZONE}`, validFrom: '2026-01-01', validTo: '2027-01-01', fingerprint256: 'fixture' };
    },
    async curl(host) {
      calls.push(`curl:${host}`);
      if (options.deeperCurlError) throw new Error('fixture: curl could not start');
      return options.deeperCode ?? '000';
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

  it('accepts 12 records, four owners, first-level TLS and deeper ordinary curl 000', async () => {
    const fake = fakeCloud();
    const network = fakeNetwork();
    const baseline = await preflight(fake, network.network);
    await applyPhase1(fake.cloud, baseline, SHA, { attempts: 1, intervalMs: 0 });
    const result = await acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 });
    expect(result).toMatchObject({ status: 'passed', dnsRecords: 12, workerRoutes: 4, deeper: { hostname: `a.b.${ZONE}`, http: '000' } });
    expect(result.health).toEqual(expect.arrayContaining([
      { hostname: `anything.${ZONE}`, status: 200, worker: 'tenant-router', buildSha: SHA },
      { hostname: `hooks.${ZONE}`, status: 200, worker: 'webhook-in', buildSha: SHA },
      { hostname: `api.${ZONE}`, status: 200, worker: 'deploy-api', buildSha: SHA },
      { hostname: `auth.${ZONE}`, status: 200, worker: 'oauth-callback', buildSha: SHA },
    ]));
    expect(network.calls.filter((call) => call.includes(`a.b.${ZONE}`))).toEqual([`curl:a.b.${ZONE}`]);
  });

  it.each(['200', '403', '404'])('fails immediately when deeper ordinary curl receives HTTP %s', async (deeperCode) => {
    const fake = fakeCloud({ populated: true });
    const network = fakeNetwork({ deeperCode });
    const baseline = await preflight(fake, network.network);
    const onError = vi.fn();
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 2, intervalMs: 0, onError })).rejects.toThrow(`ordinary curl returned ${deeperCode}; expected 000 (no HTTP response — rejected at TLS)`);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(network.calls.filter((call) => call.includes(`a.b.${ZONE}`))).toEqual([`curl:a.b.${ZONE}`]);
  });

  it('fails when curl cannot run or returns no code, rather than skipping the criterion', async () => {
    const fake = fakeCloud({ populated: true });
    const failed = fakeNetwork({ deeperCurlError: true });
    const baseline = await preflight(fake, failed.network);
    await expect(acceptPhase1(fake.cloud, failed.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('ordinary curl failed (fixture: curl could not start)');
    const empty = fakeNetwork({ deeperCode: '' });
    await expect(acceptPhase1(fake.cloud, empty.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('ordinary curl returned (empty); expected 000');
  });

  it('runs ordinary curl exactly once and returns 000 even when curl exits for TLS failure', () => {
    const run = vi.fn((_args: string[]) => ({ status: 35, stdout: '000', stderr: 'curl: (35) OpenSSL: sslv3 alert handshake failure' }));
    expect(curlHttpCode(`a.b.${ZONE}`, run)).toBe('000');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '10', `https://a.b.${ZONE}`]);
  });

  it('reports HTTP codes verbatim and does not retry, change SNI or ignore certificate validation', () => {
    for (const code of ['200', '403', '404']) {
      const run = vi.fn((_args: string[]) => ({ stdout: `${code}\n` }));
      expect(curlHttpCode(`a.b.${ZONE}`, run)).toBe(code);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run.mock.calls[0][0]).not.toContain('-k');
    }
    const failed = vi.fn(() => ({ stdout: '', error: new Error('curl unavailable') }));
    expect(() => curlHttpCode(`a.b.${ZONE}`, failed)).toThrow('ordinary curl failed (curl unavailable)');
  });

  it('reads routing-token expiry from the exact account endpoint using only the optional read token', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ success: true, result: { id: PHASE1_TOKEN_ID, issued_on: '2026-12-24T12:34:56Z', expires_on: '2027-01-23T12:34:56Z' } }), { status: 200 }));
    await expect(fetchTokenExpiry('fixture-routing', 'fixture-read', fetcher)).resolves.toEqual({ status: 'confirmed', tokenId: PHASE1_TOKEN_ID, issuedOn: '2026-12-24T12:34:56.000Z', expiresOn: '2027-01-23T12:34:56.000Z', expiryField: 'present', source: `Cloudflare GET /accounts/${PHASE1_ACCOUNT_ID}/tokens/${PHASE1_TOKEN_ID}` });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(`https://api.cloudflare.com/client/v4/accounts/${PHASE1_ACCOUNT_ID}/tokens/${PHASE1_TOKEN_ID}`, expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer fixture-read' }) }));
  });

  it('reports a conditional 30-day date without confirming expiry when Cloudflare omits expires_on', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ success: true, result: { name: 'clab-ops', status: 'active', issued_on: '2026-10-30T23:27:33Z' } }), { status: 200 }));
    await expect(fetchTokenExpiry('fixture-routing', 'fixture-read', fetcher)).resolves.toMatchObject({ status: 'unconfirmed', expiryField: 'absent', derivedExpiry: '2026-11-29T23:27:33.000Z', name: 'clab-ops', cloudflareStatus: 'active', reason: expect.stringContaining('conditional, not an API-confirmed expiry') });
  });

  it('reports explicit null expiry as unconfirmed and does not infer a date', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ success: true, result: { expires_on: null, issued_on: '2026-12-24T12:34:56Z' } }), { status: 200 }));
    await expect(fetchTokenExpiry('fixture-routing', 'fixture-read', fetcher)).resolves.toMatchObject({ status: 'unconfirmed', expiryField: 'null', reason: expect.stringContaining('explicitly returned null') });
  });

  it('falls back to token verification only when no separate read token was supplied', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).endsWith('/user/tokens/verify') ? new Response(JSON.stringify({ success: true, result: { id: PHASE1_TOKEN_ID, status: 'active', expires_on: '2027-01-23T12:34:56Z' } }), { status: 200 }) : new Response(JSON.stringify({ success: false, errors: [{ code: 1000 }] }), { status: 401 }));
    await expect(fetchTokenExpiry('fixture-routing', undefined, fetcher)).resolves.toMatchObject({ expiresOn: '2027-01-23T12:34:56.000Z', source: 'Cloudflare GET /user/tokens/verify' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockClear();
    const denied = vi.fn(async () => new Response(JSON.stringify({ success: false, errors: [{ code: 1000 }] }), { status: 403 }));
    await expect(fetchTokenExpiry('fixture-routing', 'fixture-read', denied)).rejects.toThrow('HTTP 403');
    expect(denied).toHaveBeenCalledTimes(1);
  });

  it('does not infer a date from invalid, empty or unrelated token responses', async () => {
    for (const result of [{ expires_on: '2027-01-23' }, { expires_on: '2027-02-30T12:34:56Z' }, {}, { id: 'different-token', expires_on: '2027-01-23T12:34:56Z' }]) {
      const fetcher = vi.fn(async () => new Response(JSON.stringify({ success: true, result }), { status: 200 }));
      await expect(fetchTokenExpiry('fixture-routing', 'fixture-read', fetcher)).rejects.toThrow();
    }
  });

  it('requires verification fallback to identify the exact target token', async () => {
    for (const result of [{ status: 'active', expires_on: '2027-01-23T12:34:56Z' }, { id: 'different-token', status: 'active', expires_on: '2027-01-23T12:34:56Z' }]) {
      const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/user/tokens/verify') ? new Response(JSON.stringify({ success: true, result }), { status: 200 }) : new Response(JSON.stringify({ success: false, errors: [{ code: 1000 }] }), { status: 401 }));
      await expect(fetchTokenExpiry('fixture-routing', undefined, fetcher)).rejects.toThrow(/target token ID|different token ID/);
    }
  });

  it('requires the actual first-level certificate SAN to cover the wildcard', async () => {
    const fake = fakeCloud({ populated: true });
    const network = fakeNetwork({ certificateSan: `DNS:${ZONE}, DNS:anything.${ZONE}` });
    const baseline = await preflight(fake, network.network);
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow(`TLS certificate must be authorized and explicitly cover *.${ZONE} in its SAN`);
  });

  it('fails finite acceptance when hooks is owned by the wildcard worker', async () => {
    const fake = fakeCloud({ populated: true });
    const network = fakeNetwork({ hookOwner: 'tenant-router' });
    const baseline = await preflight(fake, network.network);
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 2, intervalMs: 0 })).rejects.toThrow('hooks.catalystlab.tech/__health ownership mismatch');
  });

  it('normalizes only volatile header values and hashes sensitive values for exact comparison', () => {
    const before = { status: 200, headers: [...headers(), { name: 'Set-Cookie', value: 'fixture-session' }] };
    const after = { status: 200, headers: [...headers('different', 'different', 'other-token', 99, '2', 604801), { name: 'Set-Cookie', value: 'fixture-session' }] };
    const baseline: Phase1Baseline = { schemaVersion: 1, accountId: PHASE1_ACCOUNT_ID, zoneId: PHASE1_ZONE_ID, buildSha: SHA, runId: null, capturedAt: '2026-01-01', dns: baseRecords(), domains: domains(), routes: [], marketing: { [ZONE]: { status: before.status, headers: safeHeaders(before.headers) }, [`www.${ZONE}`]: { status: 200, headers: safeHeaders(headers()) } } };
    expect(compareMarketing(baseline, { [ZONE]: after, [`www.${ZONE}`]: { status: 200, headers: headers('new', 'new', 'new-token', 22, '3', 604802) } })).toEqual([]);
    expect(normalizeHeaders(after.headers)).toEqual(normalizeHeaders(before.headers));
    expect(safeHeaders(before.headers).find((header) => header.name === 'Set-Cookie')?.value).toMatch(/^sha256:/);
    expect(compareMarketing(baseline, { [ZONE]: { status: 200, headers: [...after.headers, { name: 'X-Changed', value: 'yes' }] }, [`www.${ZONE}`]: { status: 200, headers: headers() } })).toEqual([`${ZONE}: marketing headers changed after normalization (x-changed: [] -> ["yes"]).`]);
  });

  it('validates Report-To JSON and timing structure separately from volatile normalization', () => {
    expect(marketingHeaderShape(headers())).toEqual([]);
    expect(marketingHeaderShape(headers().filter((header) => !['report-to', 'server-timing'].includes(header.name.toLowerCase())))).toEqual(['Report-To header is missing.', 'Server-Timing header is missing.']);
    const replace = (name: string, value: string) => headers().map((header) => header.name.toLowerCase() === name ? { ...header, value } : header);
    expect(marketingHeaderShape(replace('report-to', 'not-json'))).toEqual(['Report-To header is not valid JSON.']);
    expect(marketingHeaderShape(replace('report-to', '{"endpoints":[{"url":"https://example.test"}]}'))).toEqual(['Report-To must contain group and endpoints[].url.']);
    expect(marketingHeaderShape(replace('report-to', '{"group":"cf-nel","endpoints":[{}]}'))).toEqual(['Report-To must contain group and endpoints[].url.']);
    expect(marketingHeaderShape(replace('server-timing', 'cfWorker;dur=3'))).toEqual(['Server-Timing must contain cfEdge;dur=<number> or cfOrigin;dur=<number>.']);
    expect(marketingHeaderShape(replace('server-timing', 'cfEdge;dur=invalid'))).toEqual(['Server-Timing must contain cfEdge;dur=<number> or cfOrigin;dur=<number>.']);
    expect(marketingHeaderShape(replace('server-timing', 'cfOrigin;dur=0'))).toEqual([]);
    expect(marketingHeaderShape(replace('server-timing', 'cfCacheStatus;desc="has,cfEdge;dur=1"'))).toEqual(['Server-Timing must contain cfEdge;dur=<number> or cfOrigin;dur=<number>.']);
  });

  it('normalizes percent-encoded reporting endpoint tokens without changing other URL parameters', () => {
    const before = headers('ray', 'date', 'abc%2Fdef%3D', 5);
    const after = headers('ray', 'date', 'xyz%2Bghi%3D%3D', 6);
    expect(normalizeHeaders(before)).toEqual(normalizeHeaders(after));
    expect(normalizeHeaders(before).find((header) => header.name === 'report-to')?.value).toContain('s=<token>&keep=1');
    expect(normalizeHeaders(before).find((header) => header.name === 'nel')?.value).toContain('s=<token>&keep=1');
  });

  it('does not exempt stable fields inside Report-To, Server-Timing or NEL', () => {
    const changed = (name: string, from: string, to: string) => headers().map((header) => header.name.toLowerCase() === name ? { ...header, value: header.value.replace(from, to) } : header);
    expect(normalizeHeaders(changed('report-to', 'cf-nel', 'other'))).not.toEqual(normalizeHeaders(headers()));
    expect(normalizeHeaders(changed('report-to', 'keep=1', 'keep=2'))).not.toEqual(normalizeHeaders(headers()));
    expect(normalizeHeaders(changed('report-to', 'a.nel.cloudflare.com', 'other.example'))).not.toEqual(normalizeHeaders(headers()));
    expect(normalizeHeaders(changed('server-timing', 'HIT', 'MISS'))).not.toEqual(normalizeHeaders(headers()));
    expect(normalizeHeaders(changed('nel', '604800', '604801'))).not.toEqual(normalizeHeaders(headers()));
  });

  it('passes live acceptance when only permitted volatile fields differ and marketing status is 200', async () => {
    const fake = fakeCloud({ populated: true });
    const baseline = await preflight(fake, fakeNetwork().network);
    const network = fakeNetwork({ marketingVolatile: true });
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).resolves.toMatchObject({ status: 'passed' });
  });

  it('requires apex and www HTTP 200 rather than accepting another successful status', async () => {
    const fake = fakeCloud({ populated: true });
    const baseline = await preflight(fake, fakeNetwork().network);
    const network = fakeNetwork({ marketingStatus: 204 });
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('marketing returned HTTP 204; expected 200');
  });

  it('fails nonvolatile marketing header drift in live acceptance', async () => {
    const fake = fakeCloud({ populated: true });
    const baselineNetwork = fakeNetwork().network;
    const baseline = await preflight(fake, baselineNetwork);
    const network = fakeNetwork({ marketingDrift: true });
    await expect(acceptPhase1(fake.cloud, network.network, baseline, SHA, { attempts: 1, intervalMs: 0 })).rejects.toThrow('marketing headers changed after normalization');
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
    expect(workflow).toContain('CLOUDFLARE_TOKEN_READ_API_TOKEN: ${{ secrets.CLOUDFLARE_TOKEN_READ_API_TOKEN }}');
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
