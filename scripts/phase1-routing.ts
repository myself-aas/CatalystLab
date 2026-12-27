import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { exportDnsBaseline, reservedLabels } from './phase0-baseline';

const ZONE = 'catalystlab.tech';
const MARKETING_DOMAINS = [ZONE, `www.${ZONE}`] as const;

const WORKERS = {
  marketing: { file: 'wrangler.jsonc', name: 'catalystlab', pattern: null, main: './server/cloudflare-worker.ts' },
  tenant: { file: 'workers/tenant-router/wrangler.jsonc', name: 'tenant-router', pattern: '*.catalystlab.tech/*', main: '../../src/workers/tenant-router.ts' },
  deploy: { file: 'workers/deploy-api/wrangler.jsonc', name: 'deploy-api', pattern: 'api.catalystlab.tech/*', main: '../../src/workers/deploy-api.ts' },
  webhook: { file: 'workers/webhook-in/wrangler.jsonc', name: 'webhook-in', pattern: 'hooks.catalystlab.tech/*', main: '../../src/workers/webhook-in.ts' },
  oauth: { file: 'workers/oauth-callback/wrangler.jsonc', name: 'oauth-callback', pattern: 'auth.catalystlab.tech/*', main: '../../src/workers/oauth-callback.ts' },
} as const;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export async function readRoutingConfigs(root: string): Promise<Record<string, unknown>> {
  const entries = await Promise.all(Object.entries(WORKERS).map(async ([key, { file }]) => {
    const text = await readFile(path.join(root, file), 'utf8');
    const parsed = ts.parseConfigFileTextToJson(file, text);
    if (parsed.error) throw new Error(`${file}: ${ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')}`);
    return [key, parsed.config as unknown] as const;
  }));
  return Object.fromEntries(entries);
}

export function auditRoutingConfigs(configs: Record<string, unknown>): string[] {
  const issues: string[] = [];
  const wildcardOwners: string[] = [];
  for (const [key, expected] of Object.entries(WORKERS)) {
    const root = object(configs[key]);
    if (!root) { issues.push(`${key}: Wrangler configuration is missing or invalid.`); continue; }
    const config = key === 'marketing' ? object(object(root.env)?.production) : root;
    if (!config) { issues.push(`${key}: production environment is missing.`); continue; }
    const effectiveName = key === 'marketing' ? config.name : root.name;
    if (effectiveName !== expected.name) issues.push(`${key}: Worker name must be ${expected.name}.`);
    if (key === 'marketing' && object(config.vars)?.APP_ORIGIN !== 'https://www.catalystlab.tech') issues.push('marketing: APP_ORIGIN must remain https://www.catalystlab.tech.');
    if (config.workers_dev !== false) issues.push(`${key}: workers_dev must be false for production.`);
    if (config.preview_urls !== false) issues.push(`${key}: preview_urls must be false for production.`);
    const main = key === 'marketing' ? config.main ?? root.main : root.main;
    if (typeof main !== 'string' || path.posix.normalize(main) !== path.posix.normalize(expected.main)) issues.push(`${key}: main must point to ${expected.main}.`);
    const routes = (Array.isArray(config.routes) ? config.routes : []).map(object);
    const zoneRoutes = routes.filter((route) => route?.custom_domain !== true);
    const domains = routes.filter((route) => route?.custom_domain === true);
    for (const route of routes) if (route?.pattern === `*.${ZONE}/*`) wildcardOwners.push(key);
    if (key === 'marketing') {
      if (zoneRoutes.length) issues.push('marketing: Worker routes are forbidden; apex/www must remain Custom Domains.');
      if (domains.length !== MARKETING_DOMAINS.length || MARKETING_DOMAINS.some((domain) => domains.filter((route) => route?.pattern === domain).length !== 1)) {
        issues.push(`marketing: apex and www must remain declared as Custom Domains (${MARKETING_DOMAINS.join(' and ')}).`);
      }
    } else {
      if (domains.length) issues.push(`${key}: Custom Domains are forbidden on edge Workers (apex/www must stay on marketing).`);
      const route = zoneRoutes.length === 1 ? zoneRoutes[0] : undefined;
      if (!route || route.pattern !== expected.pattern || route.zone_name !== ZONE || routes.length !== 1) issues.push(`${key}: expected exactly one route ${expected.pattern} in zone ${ZONE}.`);
    }
    if (key === 'tenant') {
      const services = Array.isArray(root.services) ? root.services.map(object) : [];
      const marketing = services.filter((service) => service?.binding === 'MARKETING');
      if (marketing.length !== 1 || marketing[0]?.service !== 'catalystlab') issues.push('tenant: MARKETING must bind exactly once to the catalystlab Worker.');
    }
  }
  if (wildcardOwners.length !== 1) issues.push(`wildcard route must be declared exactly once across all configs; found ${wildcardOwners.length}.`);
  const incorrectOwners = wildcardOwners.filter((key) => key !== 'tenant');
  if (incorrectOwners.length) issues.push(`wildcard route must be owned only by tenant-router; found in ${incorrectOwners.join(', ')}.`);
  return issues;
}

export function auditRoutingDns(snapshot: unknown): { status: 'blocked' | 'complete' | 'invalid'; issues: string[] } {
  const baseline = object(snapshot);
  if (!baseline) return { status: 'invalid', issues: ['DNS snapshot is missing or invalid.'] };
  if (baseline.status === 'blocked') {
    if (baseline.recordCount !== null || !Array.isArray(baseline.records) || baseline.records.length !== 0) return { status: 'invalid', issues: ['A blocked DNS snapshot must not claim records or a count.'] };
    return { status: 'blocked', issues: [] };
  }
  if (baseline.status !== 'complete') return { status: 'invalid', issues: ['DNS snapshot status must be blocked or complete.'] };
  const issues: string[] = [];
  if (baseline.source !== 'cloudflare-api') issues.push('A complete DNS snapshot must come from the Cloudflare API.');
  if (baseline.zone !== ZONE) issues.push(`DNS snapshot must target ${ZONE}.`);
  const rawRecords = Array.isArray(baseline.records) ? baseline.records : [];
  const records = rawRecords.map(object).filter((record): record is Record<string, unknown> => Boolean(record));
  if (!Array.isArray(baseline.records) || baseline.recordCount !== rawRecords.length) issues.push('DNS snapshot recordCount must match its records array.');
  if (rawRecords.some((record) => !object(record))) issues.push('DNS snapshot records must be objects.');
  const byName = (name: string) => records.filter((record) => typeof record.name === 'string' && record.name.toLowerCase().replace(/\.$/, '') === name);
  for (const name of [`*.${ZONE}`, `api.${ZONE}`, `hooks.${ZONE}`, `auth.${ZONE}`]) {
    if (!byName(name).some((record) => record.type === 'AAAA' && record.content === '100::' && record.proxied === true)) issues.push(`${name} must be a proxied AAAA record pointing to 100::.`);
  }
  for (const name of [ZONE, `www.${ZONE}`]) {
    if (!byName(name).some((record) => record.type === 'AAAA' && record.content === '100::' && record.proxied === true)) issues.push(`${name} must remain a proxied AAAA record pointing to 100:: for marketing Custom Domains.`);
  }
  const reserved = new Set(Array.isArray(baseline.reservedLabels) ? baseline.reservedLabels.filter((label): label is string => typeof label === 'string') : []);
  const dnsNames = records.filter((record): record is Record<string, unknown> & { name: string } => typeof record.name === 'string' && (record.name.toLowerCase().replace(/\.$/, '') === ZONE || record.name.toLowerCase().replace(/\.$/, '').endsWith(`.${ZONE}`)));
  const derived = reservedLabels(dnsNames.map((record) => ({ name: record.name.toLowerCase().replace(/\.$/, '') })));
  for (const label of derived) if (!reserved.has(label)) issues.push(`DNS snapshot must reserve ${label}.`);
  return { status: 'complete', issues };
}

export interface LiveRoute { id?: string; pattern?: string; script?: string }
export interface LiveDomain { id?: string; hostname?: string; service?: string; environment?: string; zone_id?: string }
export interface CertificatePack { type?: string; hosts?: string[]; status?: string }
export interface LiveState { routes: LiveRoute[]; domains: LiveDomain[]; certificatePacks: CertificatePack[]; dns: unknown }

export function auditLiveRouting(state: LiveState): string[] {
  const issues: string[] = [];
  if (state.routes.length !== 4) issues.push(`live: expected exactly 4 Worker routes; found ${state.routes.length}.`);
  for (const [key, expected] of Object.entries(WORKERS)) {
    if (key === 'marketing' || !expected.pattern) continue;
    const matching = state.routes.filter((route) => route.pattern === expected.pattern);
    if (matching.length !== 1 || matching[0].script !== expected.name) issues.push(`live: ${expected.pattern} must route to ${expected.name}; found ${matching.map((route) => route.script ?? 'missing').join(', ') || 'missing'}.`);
  }
  for (const hostname of MARKETING_DOMAINS) {
    const matching = state.domains.filter((domain) => domain.hostname?.toLowerCase() === hostname);
    if (matching.length !== 1 || matching[0].service !== 'catalystlab') issues.push(`live: marketing Custom Domain ${hostname} must belong exactly once to catalystlab.`);
  }
  for (const [key, expected] of Object.entries(WORKERS)) {
    if (key === 'marketing') continue;
    for (const domain of state.domains.filter((item) => item.service === expected.name)) issues.push(`live: ${expected.name} must not have Custom Domains (${domain.hostname ?? 'unknown'}).`);
  }
  const universal = state.certificatePacks.filter((pack) => pack.type === 'universal' && pack.status === 'active' && [ZONE, `*.${ZONE}`].every((host) => pack.hosts?.includes(host)));
  if (!universal.length) issues.push('live: active Universal SSL certificate pack must cover catalystlab.tech and *.catalystlab.tech.');
  const dns = auditRoutingDns(state.dns);
  if (dns.status !== 'complete') issues.push('live: authoritative DNS export is incomplete.');
  if (dns.issues.length) issues.push(...dns.issues.map((issue) => `live: ${issue}`));
  const baseline = object(state.dns);
  if (Array.isArray(baseline?.records) && baseline.records.length !== 12) issues.push(`live: expected 12 DNS records; found ${baseline.records.length}.`);
  return issues;
}

interface CloudflareError { code?: number; message?: string; error_chain?: CloudflareError[] }
interface CloudflarePayload { success?: boolean; result?: unknown; result_info?: { page?: number; total_pages?: number; total_count?: number }; errors?: CloudflareError[] }

export class CloudflareApiError extends Error {
  constructor(public readonly status: number, public readonly endpoint: string, public readonly code?: number, public readonly detail?: string) {
    super(`Cloudflare live API request failed (HTTP ${status}${code === undefined ? '' : `, code ${code}`}, ${endpoint})${detail ? `: ${detail}` : '.'}`);
    this.name = 'CloudflareApiError';
  }
}

export async function cloudflare(endpoint: string, token: string, fetchImpl: typeof fetch, options: { method?: string; body?: unknown; includeErrorMessage?: boolean } = {}): Promise<CloudflarePayload> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try { response = await fetchImpl(`https://api.cloudflare.com/client/v4${endpoint}`, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) }); }
  catch { throw new Error(`Cloudflare live API request failed before a response was received (${method} ${endpoint}).`); }
  let payload: CloudflarePayload;
  try { payload = await response.json() as CloudflarePayload; } catch { throw new Error(`Cloudflare live API returned invalid JSON (HTTP ${response.status}, ${method} ${endpoint}).`); }
  if (!response.ok || payload.success !== true) {
    const error = payload.errors?.find((item) => typeof item.code === 'number');
    const messages = (errors: CloudflareError[] = []): string[] => errors.flatMap((item) => [typeof item.message === 'string' ? item.message : '', ...messages(Array.isArray(item.error_chain) ? item.error_chain : [])]).filter(Boolean);
    const detail = options.includeErrorMessage ? messages(payload.errors).join('; ').replaceAll(token, '[REDACTED]').slice(0, 800) : undefined;
    throw new CloudflareApiError(response.status, `${method} ${endpoint}`, error?.code, detail || undefined);
  }
  return payload;
}

export async function liveList(endpoint: string, token: string, fetchImpl: typeof fetch): Promise<Array<Record<string, unknown>>> {
  const results: Array<Record<string, unknown>> = [];
  let page = 1;
  let totalPages = 1;
  let base = 1;
  let first = true;
  let totalCount: number | undefined;
  do {
    const suffix = first ? '' : `${endpoint.includes('?') ? '&' : '?'}page=${page}`;
    const payload = await cloudflare(`${endpoint}${suffix}`, token, fetchImpl);
    if (!Array.isArray(payload.result)) throw new Error(`Cloudflare live API returned an invalid list (${endpoint}).`);
    results.push(...payload.result.map((item) => object(item) ?? {}));
    const meta = payload.result_info;
    if (meta?.total_pages !== undefined) {
      if (!Number.isInteger(meta.total_pages) || meta.total_pages < 0 || meta.total_pages > 100) throw new Error(`Cloudflare live API returned invalid pagination (${endpoint}).`);
      totalPages = meta.total_pages;
    }
    if (first && meta?.page === 0) { base = 0; page = 0; }
    if (meta?.page !== undefined && meta.page !== page) throw new Error(`Cloudflare live API returned an unexpected page (${endpoint}).`);
    if (meta?.total_count !== undefined) {
      if (!Number.isInteger(meta.total_count) || meta.total_count < 0 || (totalCount !== undefined && totalCount !== meta.total_count)) throw new Error(`Cloudflare live API returned inconsistent totals (${endpoint}).`);
      totalCount = meta.total_count;
    }
    first = false;
    page += 1;
  } while (page < base + totalPages);
  if (totalCount !== undefined && results.length !== totalCount) throw new Error(`Cloudflare live API did not return every result (${endpoint}).`);
  return results;
}

export async function fetchLiveRouting(options: { token: string; zoneId?: string; accountId?: string; fetchImpl?: typeof fetch }): Promise<LiveState> {
  if (!options.token.trim()) throw new Error('CLOUDFLARE_API_TOKEN is required for live routing; no live claim.');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const zoneId = options.zoneId ?? 'b7891f7284db0f965348db77264f43de';
  if (!/^[a-f0-9]{32}$/i.test(zoneId)) throw new Error('CLOUDFLARE_ZONE_ID must be a 32-character hexadecimal zone ID.');
  const zone = object((await cloudflare(`/zones/${zoneId}`, options.token, fetchImpl)).result);
  if (zone?.name !== ZONE) throw new Error(`Cloudflare live API did not return zone ${ZONE}.`);
  if (zone.status !== undefined && zone.status !== 'active') throw new Error(`Cloudflare live API returned zone status ${String(zone.status)}; expected active.`);
  const zoneAccount = object(zone.account)?.id;
  if (options.accountId && zoneAccount !== options.accountId) throw new Error(`Cloudflare live API zone account does not match expected account ${options.accountId}.`);
  const accountId = options.accountId ?? zoneAccount;
  if (typeof accountId !== 'string' || !accountId) throw new Error('Cloudflare live API did not return an account ID.');
  const domainsEndpoint = `/accounts/${accountId}/workers/domains`;
  const domainsRequest = liveList(domainsEndpoint, options.token, fetchImpl).catch((error: unknown) => {
    if (error instanceof CloudflareApiError && error.status === 404) return liveList(`${domainsEndpoint}/records`, options.token, fetchImpl);
    throw error;
  });
  const [routes, domains, certificatePacks, dns] = await Promise.all([
    liveList(`/zones/${zoneId}/workers/routes`, options.token, fetchImpl),
    domainsRequest,
    liveList(`/zones/${zoneId}/ssl/certificate_packs?status=all`, options.token, fetchImpl),
    exportDnsBaseline({ token: options.token, zoneId, fetchImpl }),
  ]);
  return {
    routes: routes.map((route) => ({ id: typeof route.id === 'string' ? route.id : undefined, pattern: typeof route.pattern === 'string' ? route.pattern : undefined, script: typeof route.script === 'string' ? route.script : undefined })),
    domains: domains.map((domain) => ({ id: typeof domain.id === 'string' ? domain.id : undefined, hostname: typeof domain.hostname === 'string' ? domain.hostname : undefined, service: typeof domain.service === 'string' ? domain.service : undefined, environment: typeof domain.environment === 'string' ? domain.environment : undefined, zone_id: typeof domain.zone_id === 'string' ? domain.zone_id : undefined })),
    certificatePacks: certificatePacks.map((pack) => ({ type: typeof pack.type === 'string' ? pack.type : undefined, status: typeof pack.status === 'string' ? pack.status : undefined, hosts: Array.isArray(pack.hosts) ? pack.hosts.filter((host): host is string => typeof host === 'string') : [] })),
    dns,
  };
}

async function main(args: string[]): Promise<void> {
  if (args.includes('--help')) {
    console.log('Usage: npm run audit:phase1 -- [--require-complete] [--live]');
    console.log('Default: local Wrangler configs and DNS snapshot; no network. --live: read-only Cloudflare API; requires CLOUDFLARE_API_TOKEN.');
    return;
  }
  if (args.some((arg) => arg !== '--require-complete' && arg !== '--live')) throw new Error('Unknown argument; use --help.');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const configIssues = auditRoutingConfigs(await readRoutingConfigs(root));
  if (configIssues.length) throw new Error(configIssues.join('\n'));
  console.log('[phase1] Local Wrangler routing: 5 Workers verified.');
  if (args.includes('--live')) {
    const state = await fetchLiveRouting({ token: process.env.CLOUDFLARE_API_TOKEN ?? '', zoneId: process.env.CLOUDFLARE_ZONE_ID, accountId: process.env.CLOUDFLARE_ACCOUNT_ID });
    const issues = auditLiveRouting(state);
    if (issues.length) throw new Error(issues.join('\n'));
    console.log('[phase1] Live Cloudflare routing: 12 DNS records, 4 Worker routes, marketing Custom Domains and Universal SSL verified.');
    return;
  }
  const snapshot = JSON.parse(await readFile(path.join(root, 'docs/dns-baseline.json'), 'utf8')) as unknown;
  const dns = auditRoutingDns(snapshot);
  if (dns.status === 'invalid' || dns.issues.length) throw new Error(dns.issues.join('\n'));
  if (dns.status === 'blocked') {
    console.log('[phase1] DNS: blocked (authoritative export unavailable; no live DNS, route ownership or SSL claim).');
    if (args.includes('--require-complete')) throw new Error('Phase 1 DNS snapshot is incomplete; live acceptance remains blocked.');
  } else console.log('[phase1] DNS: snapshot contains the intended proxied records.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`[phase1] ${error instanceof Error ? error.message : 'Unknown failure.'}`);
    process.exitCode = 1;
  });
}
