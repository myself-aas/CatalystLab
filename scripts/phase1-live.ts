import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls, { checkServerIdentity } from 'node:tls';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportDnsBaseline, validateDnsBaseline, type DnsBaseline, type DnsRecord } from './phase0-baseline';
import { auditLiveRouting, auditRoutingConfigs, cloudflare, CloudflareApiError, fetchLiveRouting, liveList, readRoutingConfigs, type LiveDomain, type LiveRoute, type LiveState } from './phase1-routing';
import { auditCredential, credentialHygienePassed, EXPECTED_CI_TOKEN_EXPIRY, EXPECTED_CI_TOKEN_NAME, inspectTokenDetail, PHASE1_ACCOUNT_ID, PHASE1_ZONE_ID, type RotationProof } from './phase1-credential';

export { PHASE1_ACCOUNT_ID, PHASE1_ZONE_ID } from './phase1-credential';
const ZONE = 'catalystlab.tech';
const MARKETING = [ZONE, `www.${ZONE}`] as const;
function replaceEndpointToken(url: string): string { return url.replace(/([?&]s=)[^&#\\]+/g, '$1<token>'); }

function normalizeEndpointToken(value: string): string {
  return value.replace(/("url"\s*:\s*")([^"]+)(")/g, (_match, prefix: string, url: string, suffix: string) => `${prefix}${replaceEndpointToken(url)}${suffix}`);
}

const VOLATILE: Record<string, (value: string) => string> = {
  'server-timing': (value) => value.replace(/(\bdur=)\d+(?:\.\d+)?(?=[;,\s]|$)/gi, '$1<n>'),
  'report-to': (value) => normalizeEndpointToken(value).replace(/("max_age"\s*:\s*)\d+(?=\s*[,}])/g, '$1<n>'),
  'cf-ray': () => '<volatile>',
  date: () => '<volatile>',
  age: () => '<volatile>',
  nel: (value) => normalizeEndpointToken(value).replace(/https?:\/\/[^"'\s,}]+/g, replaceEndpointToken),
  'cf-request-id': () => '<volatile>',
  'x-request-id': () => '<volatile>',
};
const SENSITIVE = new Set(['authorization', 'cookie', 'set-cookie', 'proxy-authorization']);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface Phase1Target { key: 'deploy' | 'webhook' | 'oauth' | 'tenant'; worker: string; hostname: string; pattern: string; config: string }
export const PHASE1_TARGETS: readonly Phase1Target[] = [
  { key: 'deploy', worker: 'deploy-api', hostname: `api.${ZONE}`, pattern: `api.${ZONE}/*`, config: 'workers/deploy-api/wrangler.jsonc' },
  { key: 'webhook', worker: 'webhook-in', hostname: `hooks.${ZONE}`, pattern: `hooks.${ZONE}/*`, config: 'workers/webhook-in/wrangler.jsonc' },
  { key: 'oauth', worker: 'oauth-callback', hostname: `auth.${ZONE}`, pattern: `auth.${ZONE}/*`, config: 'workers/oauth-callback/wrangler.jsonc' },
  { key: 'tenant', worker: 'tenant-router', hostname: `*.${ZONE}`, pattern: `*.${ZONE}/*`, config: 'workers/tenant-router/wrangler.jsonc' },
];
const WILDCARD = PHASE1_TARGETS[3];

export interface HeaderPair { name: string; value: string }
export interface HttpCapture { status: number; headers: HeaderPair[]; body?: string }
export interface TlsCapture { authorized: boolean; protocol: string | null; subject: string | null; issuer: string | null; subjectAltName: string | null; validFrom: string | null; validTo: string | null; fingerprint256: string | null }
export interface Phase1Baseline { schemaVersion: 1; accountId: string; zoneId: string; buildSha: string; runId: string | null; capturedAt: string; dns: DnsRecord[]; domains: LiveDomain[]; routes: LiveRoute[]; marketing: Record<string, HttpCapture> }
export interface Phase1Cloud {
  state(): Promise<LiveState>;
  dns(): Promise<DnsBaseline>;
  routes(): Promise<LiveRoute[]>;
  createDns(target: Phase1Target): Promise<string>;
  deleteDns(id: string): Promise<void>;
  createRoute(target: Phase1Target): Promise<void>;
  deploy(target: Phase1Target, sha: string): Promise<void>;
}
export interface Phase1Network { http(host: string, pathname: string, body?: boolean): Promise<HttpCapture>; tls(host: string): Promise<TlsCapture>; curl(host: string): Promise<string> }
interface ApplyResult { deployed: string[]; dns: Array<{ hostname: string; action: 'created' | 'existing' }>; routes: Array<{ pattern: string; action: 'wrangler' | 'api' | 'existing' }>; wildcardRollback?: string }

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
class DeeperCurlError extends Error {}
const normalizedName = (name: string) => name.toLowerCase().replace(/\.$/, '');
const targetNames = new Set(PHASE1_TARGETS.map((target) => target.hostname));
const byName = (records: DnsRecord[], name: string) => records.filter((record) => normalizedName(record.name) === name);
const byPattern = (routes: LiveRoute[], pattern: string) => routes.filter((route) => route.pattern === pattern);
const isTargetDns = (record: DnsRecord) => record.type === 'AAAA' && record.content === '100::' && record.proxied === true;
const marketingDomains = (state: LiveState) => state.domains.filter((domain) => typeof domain.hostname === 'string' && MARKETING.includes(normalizedName(domain.hostname) as typeof MARKETING[number]));
const nonTargetDns = (records: DnsRecord[]) => records.filter((record) => !targetNames.has(normalizedName(record.name)));

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

function dnsIdentity(record: DnsRecord): string {
  return stable({ id: record.id, type: record.type, name: normalizedName(record.name), content: record.content, ttl: record.ttl, proxied: record.proxied, priority: record.priority, data: record.data });
}

function domainIdentity(domain: LiveDomain): string {
  return stable({ id: domain.id, hostname: domain.hostname && normalizedName(domain.hostname), service: domain.service, environment: domain.environment, zone_id: domain.zone_id });
}

function dnsFrom(state: LiveState): DnsBaseline {
  const baseline = state.dns as DnsBaseline | undefined;
  if (!baseline || baseline.status !== 'complete' || baseline.source !== 'cloudflare-api' || baseline.zone !== ZONE || !Array.isArray(baseline.records) || baseline.recordCount !== baseline.records.length) throw new Error('Cloudflare did not return a complete authoritative DNS export.');
  const validation = validateDnsBaseline(baseline);
  if (!validation.complete) throw new Error(`Invalid Cloudflare DNS export: ${validation.issues.join(' ')}`);
  return baseline;
}

export function auditPreflight(state: LiveState): string[] {
  const issues: string[] = [];
  let dns: DnsBaseline;
  try { dns = dnsFrom(state); } catch (error) { return [message(error)]; }
  const preserved = nonTargetDns(dns.records);
  if (preserved.length !== 8) issues.push(`Expected the eight existing non-target DNS records; found ${preserved.length}. Refusing to alter an unexpected estate.`);
  for (const hostname of MARKETING) {
    const records = byName(dns.records, hostname).filter((record) => ['A', 'AAAA', 'CNAME'].includes(record.type));
    if (records.length !== 1 || !isTargetDns(records[0])) issues.push(`${hostname} must retain exactly one proxied AAAA 100:: marketing DNS record; found ${records.length}.`);
    const domains = state.domains.filter((domain) => domain.hostname && normalizedName(domain.hostname) === hostname);
    if (domains.length !== 1 || domains[0].service !== 'catalystlab' || (domains[0].zone_id && domains[0].zone_id !== PHASE1_ZONE_ID)) issues.push(`${hostname} must remain exactly one catalystlab marketing Custom Domain.`);
  }
  for (const target of PHASE1_TARGETS) {
    const records = byName(dns.records, target.hostname);
    if (records.length > 1 || (records.length === 1 && !isTargetDns(records[0]))) issues.push(`DNS ownership conflict at ${target.hostname}: expected only a proxied AAAA 100::, found ${records.map((record) => `${record.type} ${record.content ?? '(data)'}`).join(', ')}.`);
    const routes = byPattern(state.routes, target.pattern);
    if (routes.length > 1 || (routes.length === 1 && routes[0].script !== target.worker)) issues.push(`Route ownership conflict at ${target.pattern}: expected ${target.worker}, found ${routes.map((route) => route.script ?? 'missing').join(', ')}.`);
  }
  for (const route of state.routes) if (!PHASE1_TARGETS.some((target) => target.pattern === route.pattern)) issues.push(`Unexpected Worker route ${route.pattern ?? '(missing pattern)'} (${route.script ?? 'missing'}); refusing to change it.`);
  for (const domain of state.domains) if (PHASE1_TARGETS.some((target) => target.worker === domain.service)) issues.push(`${domain.service} must not have Custom Domain ${domain.hostname ?? '(unknown)'}.`);
  return issues;
}

export function comparePreserved(state: LiveState, baseline: Phase1Baseline): string[] {
  const issues: string[] = [];
  const current = dnsFrom(state).records;
  const currentPreserved = nonTargetDns(current);
  const baselinePreserved = nonTargetDns(baseline.dns);
  if (currentPreserved.length !== baselinePreserved.length) issues.push(`Non-target DNS changed: baseline ${baselinePreserved.length}, current ${currentPreserved.length}.`);
  for (const record of baselinePreserved) {
    const matching = currentPreserved.filter((item) => item.id === record.id);
    if (matching.length !== 1 || dnsIdentity(matching[0]) !== dnsIdentity(record)) issues.push(`Existing DNS record changed: ${record.name} (${record.type}).`);
  }
  for (const record of currentPreserved) if (!baselinePreserved.some((item) => item.id === record.id)) issues.push(`Unexpected DNS record appeared: ${record.name} (${record.type}).`);
  const currentDomains = marketingDomains(state);
  if (currentDomains.length !== baseline.domains.length) issues.push('Marketing Custom Domain count changed.');
  for (const domain of baseline.domains) {
    const matching = currentDomains.filter((item) => item.hostname && domain.hostname && normalizedName(item.hostname) === normalizedName(domain.hostname));
    if (matching.length !== 1 || domainIdentity(matching[0]) !== domainIdentity(domain)) issues.push(`Marketing Custom Domain changed: ${domain.hostname ?? '(unknown)'}.`);
  }
  return issues;
}

function safeValue(name: string, value: string): string {
  if (!SENSITIVE.has(name.toLowerCase()) || value.startsWith('sha256:')) return value;
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}

export function normalizeHeaders(headers: HeaderPair[]): HeaderPair[] {
  return headers.map(({ name, value }) => {
    const lower = name.toLowerCase();
    return { name: lower, value: Object.hasOwn(VOLATILE, lower) ? VOLATILE[lower](value) : safeValue(lower, value) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export function safeHeaders(headers: HeaderPair[]): HeaderPair[] {
  return headers.map(({ name, value }) => ({ name, value: safeValue(name, value) }));
}

export function marketingHeaderShape(headers: HeaderPair[]): string[] {
  const issues: string[] = [];
  const reports = headers.filter((header) => header.name.toLowerCase() === 'report-to');
  if (!reports.length) issues.push('Report-To header is missing.');
  for (const header of reports) {
    let report: unknown;
    try { report = JSON.parse(header.value) as unknown; } catch { issues.push('Report-To header is not valid JSON.'); continue; }
    const object = report && typeof report === 'object' && !Array.isArray(report) ? report as Record<string, unknown> : undefined;
    const endpoints = Array.isArray(object?.endpoints) ? object.endpoints : [];
    if (typeof object?.group !== 'string' || !object.group.trim() || !endpoints.length || endpoints.some((endpoint) => !endpoint || typeof endpoint !== 'object' || typeof (endpoint as Record<string, unknown>).url !== 'string' || !(endpoint as Record<string, string>).url.trim())) issues.push('Report-To must contain group and endpoints[].url.');
  }
  const timings = headers.filter((header) => header.name.toLowerCase() === 'server-timing');
  if (!timings.length) issues.push('Server-Timing header is missing.');
  else {
    const timingMetrics = timings.flatMap((header) => header.value.match(/(?:[^,"]|"(?:\\.|[^"])*")+/g) ?? []);
    if (!timingMetrics.some((metric) => /^(cfEdge|cfOrigin);dur=\d+/.test(metric.trim()))) issues.push('Server-Timing must contain cfEdge;dur=<number> or cfOrigin;dur=<number>.');
  }
  return issues;
}

function headerDifferences(before: HeaderPair[], after: HeaderPair[]): string[] {
  const left = normalizeHeaders(before);
  const right = normalizeHeaders(after);
  const names = [...new Set([...left, ...right].map((header) => header.name))].sort();
  return names.flatMap((name) => {
    const oldValues = left.filter((header) => header.name === name).map((header) => header.value);
    const newValues = right.filter((header) => header.name === name).map((header) => header.value);
    return stable(oldValues) === stable(newValues) ? [] : [`${name}: ${JSON.stringify(oldValues)} -> ${JSON.stringify(newValues)}`];
  });
}

export function compareMarketing(baseline: Phase1Baseline, current: Record<string, HttpCapture>): string[] {
  const issues: string[] = [];
  for (const hostname of MARKETING) {
    const before = baseline.marketing[hostname];
    const after = current[hostname];
    if (!before || !after) { issues.push(`${hostname}: missing marketing header capture.`); continue; }
    if (before.status !== after.status) issues.push(`${hostname}: marketing status changed from ${before.status} to ${after.status}; expected HTTP 200 before and after.`);
    else if (before.status !== 200) issues.push(`${hostname}: marketing must return HTTP 200 before and after (found ${before.status}).`);
    for (const [phase, capture] of [['baseline', before], ['after', after]] as const) for (const issue of marketingHeaderShape(capture.headers)) issues.push(`${hostname}: ${phase} ${issue}`);
    const differences = headerDifferences(before.headers, after.headers);
    if (differences.length) issues.push(`${hostname}: marketing headers changed after normalization (${differences.join('; ')}).`);
  }
  return issues;
}

function marketingStatus(capture: HttpCapture, hostname: string): void {
  if (capture.status !== 200) throw new Error(`${hostname} marketing returned HTTP ${capture.status}; expected 200.`);
  const issues = marketingHeaderShape(capture.headers);
  if (issues.length) throw new Error(`${hostname} marketing header shape failed: ${issues.join(' ')}`);
}

export async function retry<T>(operation: (attempt: number) => Promise<T>, options: { attempts: number; intervalMs: number; sleep?: (milliseconds: number) => Promise<void>; onError?: (error: unknown, attempt: number) => void }): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    try { return await operation(attempt); } catch (error) {
      last = error;
      options.onError?.(error, attempt);
      if (error instanceof DeeperCurlError || (error instanceof CloudflareApiError && [401, 403, 404].includes(error.status)) || /HTTP (401|403|404)\b/.test(message(error))) throw error;
      if (attempt < options.attempts) await (options.sleep ?? wait)(options.intervalMs);
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function httpsRequest(host: string, pathname: string, captureBody = false, timeoutMs = 10_000): Promise<HttpCapture> {
  return new Promise((resolve, reject) => {
    const request = https.request({ hostname: host, port: 443, path: pathname, method: 'GET', servername: host, rejectUnauthorized: true, agent: false, headers: { 'User-Agent': 'CatalystLab-Phase1-Acceptance/1.0', 'Accept-Encoding': 'identity' } }, (response) => {
      const headers: HeaderPair[] = [];
      for (let index = 0; index < response.rawHeaders.length; index += 2) headers.push({ name: response.rawHeaders[index], value: response.rawHeaders[index + 1] ?? '' });
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        if (!captureBody) return;
        size += chunk.length;
        if (size > 65_536) { request.destroy(new Error(`${host}: response exceeded 64 KiB.`)); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers, ...(captureBody ? { body: Buffer.concat(chunks).toString('utf8') } : {}) }));
      if (!captureBody) response.resume();
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error(`${host}: HTTPS request timed out after ${timeoutMs}ms.`)));
    request.on('error', reject);
    request.end();
  });
}

function tlsProbe(host: string, timeoutMs = 10_000): Promise<TlsCapture> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: true });
    let settled = false;
    const fail = (error: Error) => { if (settled) return; settled = true; socket.destroy(); reject(error); };
    socket.setTimeout(timeoutMs, () => fail(new Error(`${host}: TLS handshake timed out after ${timeoutMs}ms.`)));
    socket.once('error', fail);
    socket.once('secureConnect', () => {
      if (settled) return;
      try {
        const cert = socket.getPeerCertificate();
        if (!socket.authorized || !cert || Object.keys(cert).length === 0) throw new Error(`${host}: TLS certificate was not authorized (${socket.authorizationError ?? 'no peer certificate'}).`);
        const identity = checkServerIdentity(host, cert);
        if (identity) throw identity;
        if (!cert.subjectaltname || !cert.subjectaltname.split(',').some((item) => {
          const value = item.trim().replace(/^DNS:/i, '').toLowerCase();
          return value === host || (value.startsWith('*.') && host.split('.').length === value.split('.').length && host.endsWith(value.slice(1)));
        })) throw new Error(`${host}: TLS certificate SAN does not cover the hostname.`);
        const name = (value: string | string[] | undefined) => Array.isArray(value) ? value.join(', ') : value ?? null;
        const result: TlsCapture = { authorized: true, protocol: socket.getProtocol() ?? null, subject: name(cert.subject?.CN), issuer: name(cert.issuer?.CN), subjectAltName: cert.subjectaltname ?? null, validFrom: cert.valid_from ?? null, validTo: cert.valid_to ?? null, fingerprint256: cert.fingerprint256 ?? null };
        settled = true;
        socket.destroy();
        resolve(result);
      } catch (error) { fail(error instanceof Error ? error : new Error(String(error))); }
    });
  });
}

interface CurlResult { stdout: string; error?: Error }

export function curlHttpCode(host: string, run: (args: string[]) => CurlResult = (args) => spawnSync('curl', args, { encoding: 'utf8', timeout: 12_000, stdio: ['ignore', 'pipe', 'ignore'] })): string {
  const result = run(['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '10', `https://${host}`]);
  if (result.error) throw new Error(`${host}: ordinary curl failed (${result.error.message}).`);
  return result.stdout.trim();
}

export const liveNetwork: Phase1Network = { http: httpsRequest, tls: tlsProbe, curl: async (host) => curlHttpCode(host) };

function routeFrom(raw: Record<string, unknown>): LiveRoute {
  return { id: typeof raw.id === 'string' ? raw.id : undefined, pattern: typeof raw.pattern === 'string' ? raw.pattern : undefined, script: typeof raw.script === 'string' ? raw.script : undefined };
}

function redact(text: string, token: string): string { return token ? text.replaceAll(token, '[REDACTED]') : text; }

function wrangler(target: Phase1Target, sha: string, token: string): void {
  console.log(`[phase1-live] Wrangler deploy: ${target.worker} (${target.config})`);
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::notice::Deploying ${target.worker} from ${target.config}`);
  const result = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--config', target.config, ...(target.key === 'deploy' || target.key === 'tenant' ? ['--env='] : []), '--var', `BUILD_SHA:${sha}`], {
    cwd: ROOT, encoding: 'utf8', timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: PHASE1_ACCOUNT_ID, CI: 'true', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' },
  });
  if (result.stdout) process.stdout.write(redact(result.stdout, token));
  if (result.stderr) process.stderr.write(redact(result.stderr, token));
  if (result.error || result.status !== 0) throw new Error(`Wrangler deploy failed for ${target.worker} (exit ${result.status ?? 'unknown'}${result.error ? `: ${redact(result.error.message, token)}` : ''}).`);
}

function realCloud(token: string): Phase1Cloud {
  const fetchImpl = globalThis.fetch;
  const routesEndpoint = `/zones/${PHASE1_ZONE_ID}/workers/routes`;
  const dnsEndpoint = `/zones/${PHASE1_ZONE_ID}/dns_records`;
  return {
    state: () => fetchLiveRouting({ token, accountId: PHASE1_ACCOUNT_ID, zoneId: PHASE1_ZONE_ID, fetchImpl }),
    dns: () => exportDnsBaseline({ token, zoneId: PHASE1_ZONE_ID, fetchImpl }),
    routes: async () => (await liveList(routesEndpoint, token, fetchImpl)).map(routeFrom),
    async createDns(target) {
      const response = await cloudflare(dnsEndpoint, token, fetchImpl, { method: 'POST', body: { type: 'AAAA', name: target.hostname, content: '100::', ttl: 1, proxied: true } });
      const id = response.result && typeof response.result === 'object' && 'id' in response.result ? response.result.id : undefined;
      if (typeof id !== 'string' || !id) throw new Error(`Cloudflare created ${target.hostname} but returned no DNS record ID; refusing to continue without rollback identity.`);
      return id;
    },
    async deleteDns(id) { await cloudflare(`${dnsEndpoint}/${encodeURIComponent(id)}`, token, fetchImpl, { method: 'DELETE' }); },
    async createRoute(target) { await cloudflare(routesEndpoint, token, fetchImpl, { method: 'POST', body: { pattern: target.pattern, script: target.worker } }); },
    async deploy(target, sha) { wrangler(target, sha, token); },
  };
}

function matchingDns(records: DnsRecord[], target: Phase1Target): DnsRecord | undefined {
  const matches = byName(records, target.hostname);
  if (matches.length > 1 || (matches.length === 1 && !isTargetDns(matches[0]))) throw new Error(`DNS ownership conflict at ${target.hostname}; refusing to overwrite it.`);
  return matches[0];
}

function matchingRoute(routes: LiveRoute[], target: Phase1Target): LiveRoute | undefined {
  const matches = byPattern(routes, target.pattern);
  if (matches.length > 1 || (matches.length === 1 && matches[0].script !== target.worker)) throw new Error(`Route ownership conflict at ${target.pattern}; refusing to overwrite it (${matches.map((route) => route.script ?? 'missing').join(', ')}).`);
  return matches[0];
}

async function ensureDns(cloud: Phase1Cloud, target: Phase1Target): Promise<{ action: 'created' | 'existing'; id?: string }> {
  const existing = matchingDns((await cloud.dns()).records, target);
  if (existing) return { action: 'existing', id: existing.id };
  try { return { action: 'created', id: await cloud.createDns(target) }; } catch (error) {
    const concurrent = matchingDns((await cloud.dns()).records, target);
    if (concurrent) return { action: 'existing', id: concurrent.id };
    throw error;
  }
}

async function ensureRoute(cloud: Phase1Cloud, target: Phase1Target, options: { attempts: number; intervalMs: number; sleep?: (milliseconds: number) => Promise<void> }): Promise<'wrangler' | 'api'> {
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    if (matchingRoute(await cloud.routes(), target)) return 'wrangler';
    if (attempt < options.attempts) await (options.sleep ?? wait)(options.intervalMs);
  }
  try { await cloud.createRoute(target); } catch (error) {
    if (matchingRoute(await cloud.routes(), target)) return 'api';
    throw error;
  }
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    if (matchingRoute(await cloud.routes(), target)) return 'api';
    if (attempt < options.attempts) await (options.sleep ?? wait)(options.intervalMs);
  }
  throw new Error(`Cloudflare route ${target.pattern} was not visible after explicit creation.`);
}

async function rollbackWildcard(cloud: Phase1Cloud, id: string): Promise<string> {
  const records = (await cloud.dns()).records;
  const matching = records.find((record) => record.id === id);
  if (!matching) return 'wildcard DNS already absent';
  if (normalizedName(matching.name) !== WILDCARD.hostname || !isTargetDns(matching)) throw new Error(`Refusing wildcard rollback: DNS record ${id} changed ownership after creation.`);
  try { await cloud.deleteDns(id); } catch (error) {
    if ((await cloud.dns()).records.some((record) => record.id === id)) throw error;
  }
  return 'deleted only the wildcard DNS record created by this run';
}

async function captureMarketing(network: Phase1Network, options: { attempts: number; intervalMs: number; sleep?: (milliseconds: number) => Promise<void> }): Promise<Record<string, HttpCapture>> {
  const entries = await Promise.all(MARKETING.map(async (hostname) => [hostname, await retry(async () => {
    const capture = await network.http(hostname, '/');
    marketingStatus(capture, hostname);
    return capture;
  }, options)] as const));
  return Object.fromEntries(entries);
}

export async function preflightPhase1(cloud: Phase1Cloud, network: Phase1Network, metadata: { buildSha: string; runId?: string }): Promise<Phase1Baseline> {
  const state = await cloud.state();
  const issues = auditPreflight(state);
  if (issues.length) throw new Error(issues.join('\n'));
  const marketing = await captureMarketing(network, { attempts: 3, intervalMs: 2_000 });
  return { schemaVersion: 1, accountId: PHASE1_ACCOUNT_ID, zoneId: PHASE1_ZONE_ID, buildSha: metadata.buildSha, runId: metadata.runId ?? null, capturedAt: new Date().toISOString(), dns: dnsFrom(state).records, domains: marketingDomains(state), routes: state.routes, marketing };
}

export async function applyPhase1(cloud: Phase1Cloud, baseline: Phase1Baseline, sha: string, options: { attempts?: number; intervalMs?: number; sleep?: (milliseconds: number) => Promise<void> } = {}): Promise<ApplyResult> {
  if (baseline.schemaVersion !== 1 || baseline.accountId !== PHASE1_ACCOUNT_ID || baseline.zoneId !== PHASE1_ZONE_ID || baseline.buildSha !== sha) throw new Error('Phase 1 baseline does not match this account, zone and build SHA; rerun preflight.');
  const state = await cloud.state();
  const issues = [...auditPreflight(state), ...comparePreserved(state, baseline)];
  if (issues.length) throw new Error(issues.join('\n'));
  const result: ApplyResult = { deployed: [], dns: [], routes: [] };
  const routeOptions = { attempts: options.attempts ?? 4, intervalMs: options.intervalMs ?? 2_000, sleep: options.sleep };
  for (const target of PHASE1_TARGETS.filter((item) => item.key !== 'tenant')) {
    const existingRoute = matchingRoute(await cloud.routes(), target);
    await cloud.deploy(target, sha);
    result.deployed.push(target.worker);
    const route = await ensureRoute(cloud, target, routeOptions);
    result.routes.push({ pattern: target.pattern, action: existingRoute ? 'existing' : route });
    const dns = await ensureDns(cloud, target);
    result.dns.push({ hostname: target.hostname, action: dns.action });
  }
  const existingWildcardRoute = matchingRoute(await cloud.routes(), WILDCARD);
  const wildcardDns = await ensureDns(cloud, WILDCARD);
  result.dns.push({ hostname: WILDCARD.hostname, action: wildcardDns.action });
  try {
    matchingRoute(await cloud.routes(), WILDCARD);
    await cloud.deploy(WILDCARD, sha);
    result.deployed.push(WILDCARD.worker);
    const route = await ensureRoute(cloud, WILDCARD, routeOptions);
    result.routes.push({ pattern: WILDCARD.pattern, action: existingWildcardRoute ? 'existing' : route });
  } catch (error) {
    if (wildcardDns.action === 'created' && wildcardDns.id) {
      try { result.wildcardRollback = await rollbackWildcard(cloud, wildcardDns.id); }
      catch (rollbackError) { result.wildcardRollback = `FAILED: ${message(rollbackError)}`; }
    } else result.wildcardRollback = 'not attempted: wildcard DNS was not created by this run';
    throw new Error(`${message(error)}; wildcard rollback: ${result.wildcardRollback}.`);
  }
  return result;
}

function health(hostname: string, worker: string, pattern: string, sha: string, capture: HttpCapture): { hostname: string; status: number; worker: string; buildSha: string } {
  if (capture.status !== 200) throw new Error(`${hostname}/__health returned HTTP ${capture.status}; expected 200.`);
  const contentType = capture.headers.find((header) => header.name.toLowerCase() === 'content-type')?.value ?? '';
  if (!contentType.includes('application/json')) throw new Error(`${hostname}/__health did not return JSON.`);
  let body: { ok?: boolean; worker?: string; routePattern?: string; buildSha?: string };
  try { body = JSON.parse(capture.body ?? '') as typeof body; } catch { throw new Error(`${hostname}/__health returned invalid JSON.`); }
  if (body.ok !== true || body.worker !== worker || body.routePattern !== pattern || body.buildSha !== sha) throw new Error(`${hostname}/__health ownership mismatch: expected ${worker}, ${pattern}, ${sha}; got ${body.worker ?? 'missing'}, ${body.routePattern ?? 'missing'}, ${body.buildSha ?? 'missing'}.`);
  return { hostname, status: capture.status, worker, buildSha: sha };
}

export async function acceptPhase1(cloud: Phase1Cloud, network: Phase1Network, baseline: Phase1Baseline, sha: string, options: { attempts?: number; intervalMs?: number; sleep?: (milliseconds: number) => Promise<void>; onError?: (error: unknown, attempt: number) => void } = {}): Promise<Record<string, unknown>> {
  let progressReported = false;
  let deeperReported = false;
  return retry(async () => {
    const state = await cloud.state();
    const issues = [...auditLiveRouting(state), ...comparePreserved(state, baseline)];
    if (issues.length) throw new Error(issues.join('\n'));
    const hosts = [
      { hostname: `anything.${ZONE}`, target: WILDCARD },
      ...PHASE1_TARGETS.filter((target) => target.key !== 'tenant').map((target) => ({ hostname: target.hostname, target })),
    ];
    const certificates = Object.fromEntries(await Promise.all(hosts.map(async ({ hostname }) => [hostname, await network.tls(hostname)] as const)));
    const wildcard = `*.${ZONE}`;
    for (const { hostname } of hosts) {
      const certificate = certificates[hostname];
      const names = certificate.subjectAltName?.split(',').map((name) => name.trim().replace(/^DNS:/i, '').toLowerCase()) ?? [];
      if (!certificate.authorized || !names.includes(wildcard)) throw new Error(`${hostname}: TLS certificate must be authorized and explicitly cover ${wildcard} in its SAN.`);
    }
    const healthResults = await Promise.all(hosts.map(async ({ hostname, target }) => health(hostname, target.worker, target.pattern, sha, await network.http(hostname, '/__health', true))));
    const root = await network.http(`anything.${ZONE}`, '/');
    if (root.status !== 404) throw new Error(`anything.${ZONE}/ returned HTTP ${root.status}; expected the intentional 404.`);
    if (!progressReported && process.env.GITHUB_ACTIONS === 'true') { console.log('::notice::Live API state, four health owners and first-level TLS passed; comparing marketing headers.'); progressReported = true; }
    const deeper = `a.b.${ZONE}`;
    const acceptanceIssues: string[] = [];
    const deeperResult: { hostname: string; http: string | null } = { hostname: deeper, http: null };
    let deeperFailed = false;
    try {
      deeperResult.http = await network.curl(deeper);
      if (deeperResult.http !== '000') { deeperFailed = true; acceptanceIssues.push(`${deeper}: ordinary curl returned ${deeperResult.http || '(empty)'}; expected 000 (no HTTP response — rejected at TLS).`); }
    } catch (error) { deeperFailed = true; acceptanceIssues.push(`${deeper}: ordinary curl failed (${message(error)}).`); }
    if (!deeperReported && process.env.GITHUB_ACTIONS === 'true') {
      console.log(deeperResult.http === '000' ? `::notice::${deeper}: PASS: no HTTP response — rejected at TLS (curl 000)` : `::notice::${deeper}: FAIL: got ${deeperResult.http || '(empty)'}`);
      deeperReported = true;
    }
    const marketing = await captureMarketing(network, { attempts: 1, intervalMs: 0 });
    acceptanceIssues.push(...compareMarketing(baseline, marketing));
    if (acceptanceIssues.length) {
      const detail = acceptanceIssues.join('\n');
      if (deeperFailed) throw new DeeperCurlError(detail);
      throw new Error(detail);
    }
    return { status: 'passed', accountId: PHASE1_ACCOUNT_ID, zoneId: PHASE1_ZONE_ID, buildSha: sha, dnsRecords: dnsFrom(state).records.length, workerRoutes: state.routes.length, certificates, health: healthResults, marketing: Object.fromEntries(Object.entries(marketing).map(([hostname, capture]) => [hostname, { status: capture.status, headers: safeHeaders(capture.headers) }])), deeper: deeperResult, state };
  }, { attempts: options.attempts ?? 18, intervalMs: options.intervalMs ?? 10_000, sleep: options.sleep, onError: options.onError });
}

function config(): { token: string; sha: string; evidenceDir: string; runId?: string } {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim() ?? '';
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is required; no live claim.');
  if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_ACCOUNT_ID !== PHASE1_ACCOUNT_ID) throw new Error(`CLOUDFLARE_ACCOUNT_ID must be ${PHASE1_ACCOUNT_ID}.`);
  if (process.env.CLOUDFLARE_ZONE_ID && process.env.CLOUDFLARE_ZONE_ID !== PHASE1_ZONE_ID) throw new Error(`CLOUDFLARE_ZONE_ID must be ${PHASE1_ZONE_ID}.`);
  const sha = process.env.BUILD_SHA ?? process.env.GITHUB_SHA ?? '';
  if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error('BUILD_SHA (or GITHUB_SHA) must be a full 40-character Git SHA.');
  return { token, sha, runId: process.env.GITHUB_RUN_ID, evidenceDir: process.env.PHASE1_EVIDENCE_DIR ?? path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'phase1-live-evidence') };
}

async function evidence(directory: string, name: string, value: unknown): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

async function baselineFrom(directory: string, sha: string, runId?: string): Promise<Phase1Baseline> {
  const baseline = JSON.parse(await readFile(path.join(directory, 'baseline.json'), 'utf8')) as Phase1Baseline;
  if (baseline.schemaVersion !== 1 || baseline.accountId !== PHASE1_ACCOUNT_ID || baseline.zoneId !== PHASE1_ZONE_ID || baseline.buildSha !== sha || (runId && baseline.runId !== runId)) throw new Error('Phase 1 baseline is stale or belongs to another run; rerun preflight before applying.');
  return baseline;
}

async function summary(text: string): Promise<void> {
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

async function credentialConfirmed(directory: string): Promise<boolean> {
  try { return credentialHygienePassed(JSON.parse(await readFile(path.join(directory, 'credential.json'), 'utf8'))); }
  catch { return false; }
}

async function routingProof(directory?: string): Promise<RotationProof | undefined> {
  if (!directory) return undefined;
  try {
    const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(path.join(directory, name), 'utf8'));
    const artifact = async (name: string): Promise<unknown> => {
      for (const candidate of [`artifact/${name}`, `artifact/phase1-live-evidence/${name}`, name]) {
        try { return await read(candidate); } catch { /* try the next artifact layout */ }
      }
      throw new Error(`Missing Phase 1 routing artifact ${name}.`);
    };
    return { run: await read('run.json'), credential: await artifact('credential.json'), acceptance: await artifact('acceptance.json') };
  } catch { return undefined; }
}

async function tokenDetail(token: string, directory: string): Promise<void> {
  const value = await inspectTokenDetail({ token, readToken: process.env.CLOUDFLARE_TOKEN_READ_API_TOKEN?.trim() || undefined, tokenId: process.env.PHASE1_TOKEN_ID?.trim() || undefined, includeCatalog: true });
  await evidence(directory, 'token-detail', value);
  const identity = value.token?.name ? `${value.token.name} (${value.token.id})` : value.tokenId ?? 'not identified';
  const expiry = value.token?.expiresOn ?? (value.token?.expiryField === 'null' || value.token?.expiryField === 'absent' ? 'NONE' : 'unavailable');
  const grants = value.token ? `${value.token.policyCount} policies; ${value.token.groupCount} permission groups from exact token detail (${value.token.uniqueGroupIdCount} distinct IDs; ${value.token.uniqueGroupNameCount} distinct names)` : 'not retrieved';
  const catalog = value.catalog?.status === 'passed' ? `${value.catalog.groupCount} groups in the separate global catalog${value.catalog.namesResolved ? `; ${value.catalog.namesResolved} names resolved from it, not counted as grants` : ''}` : value.catalog?.status === 'blocked' ? `global catalog unavailable: ${value.catalog.issue}` : 'global catalog not requested';
  const headline = `Exact account token detail: ${identity}; endpoint=${value.endpoint ?? 'unavailable'}; credential=${value.credential ?? 'unavailable'}; ${grants}; expires_on=${expiry}; ${catalog}.`;
  console.log(`[phase1-live] ${headline}`);
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::${value.status === 'passed' ? 'notice' : 'warning'}::${headline.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  await summary(`- ${headline}`);
  if (value.replacement) await summary(`- Replacement assessment for ${EXPECTED_CI_TOKEN_NAME}: ${value.replacement.ready ? 'ready' : 'not a scoped replacement'}; two policies=${value.replacement.policies}; five scopes=${value.replacement.scopes}; exact resources=${value.replacement.resources}; expected expires_on=${EXPECTED_CI_TOKEN_EXPIRY}; expiry=${value.replacement.expiry}.`);
  for (const attempt of value.attempts) if (attempt.issue) await summary(`- ${attempt.credential}: ${attempt.issue}`);
  for (const [index, policy] of (value.token?.policies ?? []).entries()) {
    const names = policy.groups.map((group) => group.name ?? group.id ?? '(unnamed)');
    const resources = policy.resources === undefined ? '(absent)' : JSON.stringify(policy.resources);
    const policyLine = `Policy ${index + 1}: effect=${policy.effect ?? 'unavailable'}; groups=${policy.groupCount}; resourcesType=${policy.resourcesType}; resources=${resources}.`;
    await summary(`- ${policyLine}`);
    if (process.env.GITHUB_ACTIONS === 'true') console.log(`::notice::${policyLine.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
    if (names.length <= 10) await summary(`  - Granted names: ${names.join(', ') || '(none)'}.`);
  }
  if (value.token?.policies.length) await summary(`<details><summary>Exact token-detail policies (grant data only; catalog is not merged)</summary>\n\n\`\`\`json\n${JSON.stringify(value.token.policies, null, 2)}\n\`\`\`\n\n</details>`);
  for (const issue of value.issues) await summary(`- ${issue}`);
  if (value.status !== 'passed') throw new Error('Exact Cloudflare account token detail or v2 replacement verification failed; see token-detail.json.');
}

async function credential(token: string, directory: string): Promise<void> {
  const routingRunId = process.env.PHASE1_ROUTING_RUN_ID?.trim() || undefined;
  const value = await auditCredential({ token, readToken: process.env.CLOUDFLARE_TOKEN_READ_API_TOKEN?.trim() || undefined, writeToken: process.env.CLOUDFLARE_TOKEN_WRITE_API_TOKEN?.trim() || undefined, confirmation: process.env.PHASE1_CREDENTIAL_CONFIRMATION?.trim() || undefined, runId: process.env.GITHUB_RUN_ID, routingRunId, routingProof: routingRunId ? await routingProof(process.env.PHASE1_ROUTING_EVIDENCE_DIR) : undefined });
  await evidence(directory, 'credential', value);
  const identity = value.ci?.name ? `${value.ci.name} (${value.ci.id})` : value.identity.id ? value.identity.id : 'not identified';
  const expiry = value.ci?.expiryState === 'explicit' ? value.ci.expiresOn : value.ci?.expiryState === 'none' ? 'no expiry set' : 'unavailable';
  const scopes = value.scopeComparison?.actual.join(', ') || 'not enumerated';
  const scopeSummary = value.scopeComparison ? `${value.detail?.groupCount ?? value.scopeComparison.actual.length} raw permission groups; ${value.scopeComparison.actual.length} distinct names; ${value.scopeComparison.missing.length} intended missing; ${value.scopeComparison.extra.length} extra names` : 'not enumerated';
  console.log(`[phase1-live] CI credential: ${identity}; scopes: ${scopes}; expiry: ${expiry}.`);
  if (value.detail) {
    const detail = `Grant source: ${value.detail.endpoint}; credential=${value.detail.credential}; ${value.detail.policyCount ?? 'unknown'} policies; ${value.detail.groupCount ?? 'unknown'} groups (${value.detail.uniqueGroupIdCount ?? 'unknown'} distinct IDs; ${value.detail.uniqueGroupNameCount ?? 'unknown'} distinct names); global catalog used only for names=${value.detail.catalogUsed}.`;
    console.log(`[phase1-live] ${detail}`);
    await summary(`- ${detail}`);
  }
  if (value.replacement) console.log(`[phase1-live] Replacement policy (${EXPECTED_CI_TOKEN_NAME}): name=${value.replacement.name}; two policies=${value.replacement.policies}; exactly five scopes=${value.replacement.scopes}; account/zone resources=${value.replacement.resources}; expires_on=${EXPECTED_CI_TOKEN_EXPIRY} verified=${value.replacement.expiry}; ready=${value.replacement.ready}.`);
  if (value.mutation.routingRunId) console.log(`[phase1-live] Old-token revocation routing proof ${value.mutation.routingRunId}: ${value.mutation.revocationVerified ? 'both old IDs verified absent' : 'not verified'}; neither old token is revoked before proof.`);
  if (value.ci?.lastUsedOn) console.log(`[phase1-live] CI token last_used_on: ${value.ci.lastUsedOn}; reference run ${value.referenceRun.id} match: ${value.referenceMatches.some((item) => item.id === value.ci?.id) ? 'yes' : 'no'}.`);
  if (value.listing.reason) console.log(`[phase1-live] ${value.listing.reason}`);
  if (value.throwaway.attempted) console.log(`[phase1-live] Temporary Account API Tokens Read credential: created=${value.throwaway.created}; revoked=${value.throwaway.revoked}.`);
  if (value.mutation.requested) console.log(`[phase1-live] Account API Tokens Write: separate credential ${value.mutation.writeTokenAvailable ? 'available' : 'unavailable'}; verified CI self-write ${value.mutation.selfWriteAvailable ? 'available' : 'unavailable'}.`);
  if (!value.verification.id && value.verification.errors.length) console.log(`[phase1-live] CI self-verification unavailable: ${value.verification.errors.join('; ')}`);
  for (const old of value.oldTokens) console.log(`[phase1-live] ${old.id === value.ci?.id ? 'Old token (same as CI)' : 'Old token'}: ${old.name ?? old.id} (${old.id}); expiry: ${old.expiryState === 'none' ? 'no expiry set' : old.expiresOn}.`);
  for (const action of value.mutation.actions) console.log(`[phase1-live] ${action}`);
  for (const item of value.tokens) console.log(`[phase1-live] Account token: ${item.name ?? '(unnamed)'} (${item.id}); last_used_on: ${item.lastUsedOn ?? 'not reported'}; expiry: ${item.expiryState === 'none' ? 'no expiry set' : item.expiresOn}.`);
  for (const warning of value.warnings) console.log(`[phase1-live] ${warning}`);
  for (const issue of value.issues) console.log(`[phase1-live] ${issue}`);
  if (process.env.GITHUB_ACTIONS === 'true') {
    const line = `CI credential: ${identity}; scopes: ${scopeSummary}; expiry: ${expiry}. ${value.issues.join(' ')}${value.detail ? ` Grant source: ${value.detail.endpoint}; credential=${value.detail.credential}; catalog used only for names=${value.detail.catalogUsed}.` : ''}${value.listing.reason ? ` ${value.listing.reason}` : ''}${value.throwaway.attempted ? ` Temporary read token: created=${value.throwaway.created}, revoked=${value.throwaway.revoked}.` : ''}${value.ci?.lastUsedOn ? ` CI last_used_on: ${value.ci.lastUsedOn}; reference match: ${value.referenceMatches.some((item) => item.id === value.ci?.id) ? 'yes' : 'no'}.` : ''}`;
    console.log(`::${value.status === 'passed' ? 'notice' : 'warning'}::${line.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
    for (const warning of value.warnings) console.log(`::warning::${warning.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  }
  await summary(`- Phase 1 criterion 8: ${value.status}; CI credential: ${identity}; scopes: ${scopeSummary}; expiry: ${expiry}.`);
  if (value.replacement) await summary(`- Replacement policy (${EXPECTED_CI_TOKEN_NAME}): name=${value.replacement.name}; two policies=${value.replacement.policies}; exactly five scopes=${value.replacement.scopes}; account/zone resources=${value.replacement.resources}; expires_on=${EXPECTED_CI_TOKEN_EXPIRY} verified=${value.replacement.expiry}; ready=${value.replacement.ready}.`);
  if (value.mutation.routingRunId) await summary(`- Old-token revocation routing proof ${value.mutation.routingRunId}: ${value.mutation.revocationVerified ? 'both old IDs verified absent' : 'not verified'}.`);
  if (value.throwaway.attempted) await summary(`- Temporary Account API Tokens Read credential: created=${value.throwaway.created}; revoked=${value.throwaway.revoked}.`);
  if (value.ci?.lastUsedOn) await summary(`- CI token last_used_on: ${value.ci.lastUsedOn}; reference run ${value.referenceRun.id} match: ${value.referenceMatches.some((item) => item.id === value.ci?.id) ? 'yes' : 'no'}.`);
  for (const warning of value.warnings) await summary(`- ${warning}`);
  for (const issue of value.issues) await summary(`- ${issue}`);
  if (value.scopeComparison?.actual.length) await summary(`<details><summary>Enumerated Cloudflare permission groups (${value.scopeComparison.actual.length})</summary>\n\n${value.scopeComparison.actual.map((permission) => `- ${permission}`).join('\n')}\n\n</details>`);
  if (process.env.PHASE1_CREDENTIAL_STRICT === 'true' && value.status !== 'passed') throw new Error('Phase 1 credential hygiene remains open; see credential.json and the annotated evidence.');
}

async function main(args: string[]): Promise<void> {
  if (args.length !== 1 || !['preflight', 'apply', 'accept', 'credential', 'expiry', 'token-detail'].includes(args[0])) throw new Error('Usage: npm run phase1:live -- <preflight|apply|accept|credential|expiry|token-detail>');
  const settings = config();
  const cloud = realCloud(settings.token);
  if (args[0] === 'token-detail') { await tokenDetail(settings.token, settings.evidenceDir); return; }
  if (args[0] === 'credential' || args[0] === 'expiry') { await credential(settings.token, settings.evidenceDir); return; }
  if (args[0] === 'preflight') {
    const configIssues = auditRoutingConfigs(await readRoutingConfigs(ROOT));
    if (configIssues.length) throw new Error(configIssues.join('\n'));
    const baseline = await preflightPhase1(cloud, liveNetwork, { buildSha: settings.sha, runId: settings.runId });
    await evidence(settings.evidenceDir, 'baseline', { ...baseline, marketing: Object.fromEntries(Object.entries(baseline.marketing).map(([hostname, capture]) => [hostname, { status: capture.status, headers: safeHeaders(capture.headers) }])) });
    for (const hostname of MARKETING) if (process.env.GITHUB_ACTIONS === 'true') console.log(`::notice::${hostname} baseline HTTP ${baseline.marketing[hostname].status}: ${JSON.stringify(safeHeaders(baseline.marketing[hostname].headers)).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
    console.log('[phase1-live] Preflight: ownership and raw apex/www headers captured; no cloud mutation.');
    return;
  }
  const baseline = await baselineFrom(settings.evidenceDir, settings.sha, settings.runId);
  if (args[0] === 'apply') {
    if (process.env.PHASE1_CONFIRMATION !== 'APPLY') throw new Error('Refusing cloud mutation: PHASE1_CONFIRMATION must be exactly APPLY.');
    const result = await applyPhase1(cloud, baseline, settings.sha);
    await evidence(settings.evidenceDir, 'apply', result);
    console.log(`[phase1-live] Deployed ${result.deployed.join(', ')}; DNS and routes reconciled idempotently.`);
    return;
  }
  const result = await acceptPhase1(cloud, liveNetwork, baseline, settings.sha, { onError: (error, attempt) => console.warn(`[phase1-live] acceptance attempt ${attempt}/18: ${message(error)}`) });
  await evidence(settings.evidenceDir, 'acceptance', result);
  const criteria = '12 DNS records, four routes, four health owners, marketing headers, first-level TLS and deeper curl 000 (no HTTP response)';
  if (await credentialConfirmed(settings.evidenceDir)) {
    console.log(`[phase1-live] LIVE-VERIFIED: ${criteria}; CI credential identity, permissions and explicit expiry verified.`);
    if (process.env.GITHUB_ACTIONS === 'true') console.log('::notice::Phase 1 LIVE-VERIFIED: CI credential identity, permissions and explicit expiry verified.');
    await summary(`- Phase 1 live acceptance passed: ${criteria}; CI credential identity, permissions and explicit expiry verified.`);
  } else {
    console.log(`[phase1-live] Live criteria 1–7 passed: ${criteria}. Criterion 8 (CI credential identity, permissions and expiry) remains open; Phase 1 remains open.`);
    if (process.env.GITHUB_ACTIONS === 'true') console.log('::notice::Phase 1 live criteria 1–7 passed; criterion 8 (CI credential identity, permissions and expiry) remains open.');
    await summary(`- Phase 1 live criteria 1–7 passed: ${criteria}. Criterion 8 (CI credential identity, permissions and expiry) remains open; Phase 1 remains open.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(async (error: unknown) => {
    const text = message(error);
    console.error(`[phase1-live] ${text}`);
    if (process.env.GITHUB_ACTIONS === 'true') console.log(`::error::${text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
    const directory = process.env.PHASE1_EVIDENCE_DIR ?? path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'phase1-live-evidence');
    try { await evidence(directory, 'failure', { status: 'failed', command: process.argv[2], error: text }); } catch { /* evidence failure must not replace the original failure */ }
    await summary(`- Phase 1 failed: ${text.replaceAll('\n', ' ')}`).catch(() => {});
    process.exitCode = 1;
  });
}
