import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lookup, resolve6 } from 'node:dns/promises';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls, { checkServerIdentity } from 'node:tls';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportDnsBaseline, validateDnsBaseline, type DnsBaseline, type DnsRecord } from './phase0-baseline';
import { auditLiveRouting, auditRoutingConfigs, cloudflare, CloudflareApiError, fetchLiveRouting, liveList, readRoutingConfigs, type LiveDomain, type LiveRoute, type LiveState } from './phase1-routing';

export const PHASE1_ACCOUNT_ID = '74d241df16b8aaa80914e3dbb6e16758';
export const PHASE1_ZONE_ID = 'b7891f7284db0f965348db77264f43de';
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
export interface HttpCapture { status: number; headers: HeaderPair[]; body?: string; transport?: 'direct' | 'covered-sni' | 'no-sni'; tlsSni?: string; directErrors?: string[]; fallbackAttempts?: Array<{ target: string; status?: number; error?: string; headers?: HeaderPair[]; bodySnippet?: string }> }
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
export interface Phase1Network { http(host: string, pathname: string, body?: boolean, options?: { rejectUnauthorized?: boolean }): Promise<HttpCapture>; tls(host: string): Promise<TlsCapture> }
interface ApplyResult { deployed: string[]; dns: Array<{ hostname: string; action: 'created' | 'existing' }>; routes: Array<{ pattern: string; action: 'wrangler' | 'api' | 'existing' }>; wildcardRollback?: string }

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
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
      if ((error instanceof CloudflareApiError && [401, 403, 404].includes(error.status)) || /HTTP (401|403|404)\b/.test(message(error))) throw error;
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

interface CurlResult { status: number | null; stdout: string; stderr: string; error?: Error }
const curlFailure = (host: string, result: CurlResult) => `${host}: permissive curl failed (${result.status ?? 'unknown'}${result.stderr ? `: ${result.stderr.trim()}` : ''}${result.error ? `: ${result.error.message}` : ''}).`;
const tlsAlert = (error: string) => /alert (?:handshake failure|unrecognized name|number 40)|unrecognized_name/i.test(error);

export function permissiveCurl(host: string, pathname: string, run: (args: string[]) => CurlResult = (args) => spawnSync('curl', args, { encoding: 'utf8', timeout: 12_000 }), addresses: string[] = []): HttpCapture {
  const marker = '\n__CATALYST_HTTP_STATUS__:';
  const base = (output: string) => ['-sS', '-k', '--max-time', '10', '--dump-header', '-', '--output', output, '--write-out', `${marker}%{http_code}`];
  const capture = (result: CurlResult): { status: number; headers: HeaderPair[]; bodySnippet?: string } => {
    if (result.error || result.status !== 0) throw new Error(curlFailure(host, result));
    const index = result.stdout.lastIndexOf(marker);
    const raw = index >= 0 ? result.stdout.slice(0, index) : '';
    const code = index >= 0 ? result.stdout.slice(index + marker.length).trim() : result.stdout.trim();
    const status = Number(code);
    if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error(`${host}: permissive curl returned an invalid HTTP status (${code || 'empty'}).`);
    const separator = raw.indexOf('\r\n\r\n') >= 0 ? '\r\n\r\n' : '\n\n';
    const split = raw.indexOf(separator);
    const headerBlock = split >= 0 ? raw.slice(0, split) : raw;
    const body = split >= 0 ? raw.slice(split + separator.length) : '';
    const title = body.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
    const bodySnippet = title ?? (body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) || undefined);
    const headers = headerBlock.split(/\r?\n/).flatMap((line) => {
      const colon = line.indexOf(':');
      if (colon < 1) return [];
      const name = line.slice(0, colon).trim().toLowerCase();
      return ['server', 'cf-ray', 'cf-mitigated', 'content-type', 'location', 'via', 'cache-control', 'x-robots-tag'].includes(name) ? [{ name, value: line.slice(colon + 1).trim() }] : [];
    });
    return { status, headers, bodySnippet };
  };
  const direct = [[], ['--http1.1'], ['--tls-max', '1.2', '--http1.1'], ['--ipv4', '--http1.1'], ['--ipv6', '--http1.1']];
  const directErrors: string[] = [];
  for (const flags of direct) {
    try { const result = capture(run([...base('/dev/null'), ...flags, `https://${host}${pathname}`])); return { status: result.status, headers: result.headers, transport: 'direct', tlsSni: host }; }
    catch (error) { const detail = message(error); directErrors.push(detail); if (!tlsAlert(detail) && !(flags.includes('--ipv6') && directErrors.slice(0, -1).some(tlsAlert))) throw error; }
  }
  // A fatal SNI alert happens before -k can act. Keep the HTTP Host identical and try covered SNI/no-SNI transports.
  if (host !== `a.b.${ZONE}`) throw new Error(directErrors.join(' '));
  const fallbackAttempts: NonNullable<HttpCapture['fallbackAttempts']> = [];
  const candidates: Array<{ target: string; flags: string[]; transport: 'covered-sni' | 'no-sni'; tlsSni?: string }> = [
    { target: `anything.${ZONE}`, flags: ['--http1.1'], transport: 'covered-sni', tlsSni: `anything.${ZONE}` },
    { target: `anything.${ZONE}`, flags: [], transport: 'covered-sni', tlsSni: `anything.${ZONE}` },
    { target: ZONE, flags: ['--http1.1'], transport: 'covered-sni', tlsSni: ZONE },
    { target: ZONE, flags: [], transport: 'covered-sni', tlsSni: ZONE },
    ...addresses.map((address) => ({ target: address.includes(':') ? `[${address}]` : address, flags: ['--http1.1'], transport: 'no-sni' as const })),
  ];
  for (const candidate of candidates) {
    try {
      const result = capture(run([...base('-'), ...candidate.flags, '--header', `Host: ${host}`, '--user-agent', 'CatalystLab-Phase1-Acceptance/1.0', `https://${candidate.target}${pathname}`]));
      fallbackAttempts.push({ target: candidate.target, status: result.status, headers: result.headers, bodySnippet: result.bodySnippet });
      if (result.status === 404) return { status: result.status, headers: result.headers, transport: candidate.transport, tlsSni: candidate.tlsSni, directErrors, fallbackAttempts };
    } catch (error) { fallbackAttempts.push({ target: candidate.target, error: message(error) }); }
  }
  throw new Error(`${directErrors[0]} Covered-SNI/no-SNI fallback did not return 404 (${fallbackAttempts.map((attempt) => `${attempt.target}: ${attempt.status ?? attempt.error ?? 'unknown'}${attempt.headers?.length ? ` [${attempt.headers.map((header) => `${header.name}=${header.value}`).join(', ')}]` : ''}${attempt.bodySnippet ? ` ${attempt.bodySnippet}` : ''}`).join('; ')}).`);
}

function diagnosticHeaders(headers: IncomingHttpHeaders): HeaderPair[] {
  return Object.entries(headers).flatMap(([name, value]) => !['server', 'cf-ray', 'cf-mitigated', 'content-type', 'location', 'via', 'cache-control', 'x-robots-tag'].includes(name) || value === undefined ? [] : [{ name, value: Array.isArray(value) ? value.join(', ') : value }]);
}

function noSniHttp(address: string, host: string, pathname: string): Promise<HttpCapture> {
  return new Promise((resolve, reject) => {
    const request = https.request({ hostname: address, port: 443, path: pathname, method: 'GET', servername: '', rejectUnauthorized: false, agent: false, headers: { Host: host, 'User-Agent': 'CatalystLab-Phase1-Acceptance/1.0', Connection: 'close' } }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => { if (size < 16_384) { chunks.push(chunk.subarray(0, 16_384 - size)); size += Math.min(chunk.length, 16_384 - size); } });
      response.on('error', reject);
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const title = body.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
        const snippet = title ?? (body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) || undefined);
        resolve({ status: response.statusCode ?? 0, headers: diagnosticHeaders(response.headers), transport: 'no-sni', fallbackAttempts: [{ target: address, status: response.statusCode ?? 0, headers: diagnosticHeaders(response.headers), bodySnippet: snippet }] });
      });
    });
    request.setTimeout(10_000, () => request.destroy(new Error(`${host}: no-SNI HTTPS request timed out after 10s.`)));
    request.on('error', reject);
    request.end();
  });
}

async function curlInsecure(host: string, pathname: string): Promise<HttpCapture> {
  let addresses: string[] = [];
  if (host === `a.b.${ZONE}`) {
    const ipv4 = await lookup(host, { all: true, family: 4 }).then((items) => items.map((item) => item.address)).catch(() => []);
    const ipv6 = await resolve6(host).catch(() => []);
    addresses = [...new Set([...ipv4.slice(0, 1), ...ipv6.slice(0, 1), ...ipv4.slice(1, 2)])];
  }
  try { return permissiveCurl(host, pathname, undefined, addresses); }
  catch (error) {
    if (!tlsAlert(message(error)) || !addresses.length) throw error;
    const attempts: NonNullable<HttpCapture['fallbackAttempts']> = [];
    for (const address of addresses) {
      try {
        const result = await noSniHttp(address, host, pathname);
        attempts.push(...(result.fallbackAttempts ?? []));
        if (result.status === 404) return { ...result, directErrors: [message(error)], fallbackAttempts: attempts };
      } catch (noSniError) { attempts.push({ target: address, error: message(noSniError) }); }
    }
    throw new Error(`${message(error)} Explicit no-SNI HTTPS did not return 404 (${attempts.map((attempt) => `${attempt.target}: ${attempt.status ?? attempt.error ?? 'unknown'}${attempt.headers?.length ? ` [${attempt.headers.map((header) => `${header.name}=${header.value}`).join(', ')}]` : ''}${attempt.bodySnippet ? ` ${attempt.bodySnippet}` : ''}`).join('; ')}).`);
  }
}

export const liveNetwork: Phase1Network = { http: (host, pathname, body = false, options) => options?.rejectUnauthorized === false ? curlInsecure(host, pathname) : httpsRequest(host, pathname, body), tls: tlsProbe };

function routeFrom(raw: Record<string, unknown>): LiveRoute {
  return { id: typeof raw.id === 'string' ? raw.id : undefined, pattern: typeof raw.pattern === 'string' ? raw.pattern : undefined, script: typeof raw.script === 'string' ? raw.script : undefined };
}

function redact(text: string, token: string): string { return token ? text.replaceAll(token, '[REDACTED]') : text; }

function wrangler(target: Phase1Target, sha: string, token: string): void {
  console.log(`[phase1-live] Wrangler deploy: ${target.worker} (${target.config})`);
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::notice::Deploying ${target.worker} from ${target.config}`);
  const result = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--config', target.config, '--var', `BUILD_SHA:${sha}`], {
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
    let deeperResult: { hostname: string; tls: 'verified' | 'unavailable'; http: number | null; statuses: number[]; requests?: Array<{ pathname: string; status: number; transport?: HttpCapture['transport']; tlsSni?: string; directErrors?: string[]; fallbackAttempts?: HttpCapture['fallbackAttempts'] }>; reason?: string } = { hostname: deeper, tls: 'unavailable', http: null, statuses: [] };
    try {
      const certificate = await network.tls(deeper);
      if (certificate.authorized) { deeperResult.tls = 'verified'; acceptanceIssues.push(`${deeper}: strict TLS unexpectedly succeeded; expected certificate failure.`); }
      else deeperResult.reason = 'TLS certificate was not authorized.';
    } catch (error) { deeperResult.reason = message(error); }
    try {
      const paths = ['/', '/__health'];
      const requests = await Promise.all(paths.map(async (pathname) => {
        const capture = await network.http(deeper, pathname, false, { rejectUnauthorized: false });
        return { pathname, status: capture.status, transport: capture.transport, tlsSni: capture.tlsSni, directErrors: capture.directErrors, fallbackAttempts: capture.fallbackAttempts };
      }));
      const statuses = requests.map((request) => request.status);
      deeperResult.http = statuses[0];
      deeperResult.statuses = statuses;
      deeperResult.requests = requests;
      if (statuses.some((status) => status !== 404)) acceptanceIssues.push(`${deeper}: permissive HTTP returned ${statuses.join(', ')}; expected 404 for ${paths.join(', ')}.`);
      if (statuses.every((status) => status === 404) && requests.some((request) => request.transport && request.transport !== 'direct')) acceptanceIssues.push(`${deeper}: permissive 404 used a different TLS SNI or no SNI; direct same-host curl -k did not reach HTTP.`);
    } catch (error) { acceptanceIssues.push(`${deeper}: permissive HTTP 404 check failed (${message(error)}).`); }
    if (!deeperReported && process.env.GITHUB_ACTIONS === 'true') {
      const transport = deeperResult.requests?.map((request) => request.transport ?? 'unspecified').join(', ') ?? 'unavailable';
      const reason = deeperResult.reason?.replace(/\s+/g, ' ').trim();
      console.log(`::notice::${deeper}: strict TLS ${deeperResult.tls === 'verified' ? 'unexpectedly succeeded' : `failed as expected (${reason ?? 'no reason'})`}; permissive HTTP ${deeperResult.statuses.length ? deeperResult.statuses.join(', ') : 'unavailable'} (${transport})`);
      deeperReported = true;
    }
    const marketing = await captureMarketing(network, { attempts: 1, intervalMs: 0 });
    acceptanceIssues.push(...compareMarketing(baseline, marketing));
    if (acceptanceIssues.length) throw new Error(acceptanceIssues.join('\n'));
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

async function expiryConfirmed(directory: string): Promise<boolean> {
  try {
    const value = JSON.parse(await readFile(path.join(directory, 'expiry.json'), 'utf8')) as { status?: string; expiresOn?: string };
    return value.status === 'confirmed' && typeof value.expiresOn === 'string' && !Number.isNaN(new Date(value.expiresOn).valueOf());
  } catch { return false; }
}

async function expiry(token: string): Promise<void> {
  try {
    const response = await cloudflare('/user/tokens/verify', token, globalThis.fetch);
    const result = response.result && typeof response.result === 'object' ? response.result as Record<string, unknown> : {};
    if (result.status !== 'active' || typeof result.expires_on !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(result.expires_on)) throw new Error('Cloudflare token verification did not return an active status and expiry.');
    const date = new Date(result.expires_on);
    if (Number.isNaN(date.valueOf())) throw new Error('Cloudflare token verification returned an invalid expiry.');
    const value = { status: 'confirmed', expiresOn: date.toISOString(), source: 'Cloudflare /user/tokens/verify' };
    await evidence(config().evidenceDir, 'expiry', value);
    console.log(`[phase1-live] Cloudflare token expiry (API): ${value.expiresOn}`);
    await summary(`- Cloudflare token expiry (API): ${value.expiresOn}`);
  } catch (error) {
    const value = { status: 'unconfirmed', reason: message(error), provisionalExpiry: '2027-01-23', calendarChanged: false };
    await evidence(config().evidenceDir, 'expiry', value);
    console.log(`::warning::Cloudflare token expiry remains unconfirmed (${value.reason}); provisional 2027-01-23 and the calendar were not changed.`);
    await summary('- Cloudflare token expiry: unconfirmed; provisional 2027-01-23 and the calendar were not changed.');
  }
}

async function main(args: string[]): Promise<void> {
  if (args.length !== 1 || !['preflight', 'apply', 'accept', 'expiry'].includes(args[0])) throw new Error('Usage: npm run phase1:live -- <preflight|apply|accept|expiry>');
  const settings = config();
  const cloud = realCloud(settings.token);
  if (args[0] === 'expiry') { await expiry(settings.token); return; }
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
  const criteria = '12 DNS records, four routes, four health owners, marketing headers, first-level TLS and deeper strict failure/permissive 404';
  if (await expiryConfirmed(settings.evidenceDir)) {
    console.log(`[phase1-live] LIVE-VERIFIED: ${criteria}; token expiry confirmed.`);
    await summary(`- Phase 1 live acceptance passed: ${criteria}; token expiry confirmed.`);
  } else {
    console.log(`[phase1-live] Live acceptance 1–8 passed: ${criteria}. Token expiry remains unconfirmed; Phase 1 remains open.`);
    await summary(`- Phase 1 live acceptance 1–8 passed: ${criteria}. Token expiry remains unconfirmed; Phase 1 remains open.`);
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
