import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BUDGET_RESOURCES = [
  'Workers requests', 'Workers CPU', 'Workers subrequests', 'D1', 'KV', 'R2', 'Queues',
  'Durable Objects', 'Cron Triggers', 'GitHub Actions', 'Supabase',
] as const;

function cell(value: string): string {
  return value.trim().replace(/[`*]/g, '');
}

export function validateBudget(markdown: string): { assetStore: 'r2' | 'supabase' | null; issues: string[] } {
  const issues: string[] = [];
  const decision = [...markdown.matchAll(/^[-*] Decision: `ASSET_STORE=(r2|supabase)`\s*$/gm)];
  if (decision.length !== 1) issues.push('BUDGET.md must contain exactly one ASSET_STORE decision (r2 or supabase).');
  const assetStore = decision.length === 1 ? decision[0][1] as 'r2' | 'supabase' : null;
  const rows = new Map<string, string[]>();
  let inCeilingTable = false;
  let foundCeilingTable = false;
  for (const line of markdown.split('\n')) {
    if (/^## /.test(line)) {
      if (inCeilingTable) break;
      if (line.trim() === '## Part 2 ceiling table') { foundCeilingTable = true; inCeilingTable = true; }
      continue;
    }
    if (!inCeilingTable || !line.trim().startsWith('|')) continue;
    const columns = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell);
    if (!BUDGET_RESOURCES.includes(columns[0] as typeof BUDGET_RESOURCES[number])) continue;
    if (rows.has(columns[0])) issues.push(`${columns[0]} appears more than once.`);
    rows.set(columns[0], columns);
  }
  if (!foundCeilingTable) issues.push('BUDGET.md is missing the Part 2 ceiling table section.');
  for (const resource of BUDGET_RESOURCES) {
    const row = rows.get(resource);
    if (!row) { issues.push(`${resource} is missing from the ceiling table.`); continue; }
    if (!row[1]) issues.push(`${resource} is missing its ceiling.`);
    const unavailable = /^unavailable(\s|$|—)/.test(row[2]);
    if (row[2] !== 'verified' && row[2] !== 'assumed' && !unavailable) issues.push(`${resource} must be marked verified, assumed or unavailable.`);
    if (row[2] === 'verified' && (!row[5] || !/^\d{4}-\d{2}-\d{2}$/.test(row[5]))) issues.push(`${resource} is verified and needs an ISO verification date.`);
    if ((row[2] === 'assumed' || unavailable) && (!row[3] || /^(none|n\/a|—|-)$/i.test(row[3]))) issues.push(`${resource} is ${row[2]} and needs a named fallback.`);
  }
  return { assetStore, issues };
}

const ZONE = 'catalystlab.tech';
const RESERVED_LABELS = ['@', 'www', 'staging', 'api', 'hooks', 'auth'];

export interface DnsRecord {
  id: string;
  type: string;
  name: string;
  content: string | null;
  ttl: number;
  proxied: boolean;
  priority?: number;
  data?: Record<string, unknown>;
}

export interface DnsBaseline {
  schemaVersion: 1;
  zone: string;
  source: 'cloudflare-api' | 'workspace-placeholder';
  status: 'complete' | 'blocked';
  recordCount: number | null;
  records: DnsRecord[];
  reservedLabels: string[];
  reason?: string;
}

function dnsRecord(raw: unknown): DnsRecord {
  if (!raw || typeof raw !== 'object') throw new Error('Cloudflare returned an invalid DNS record.');
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== 'string' || typeof record.type !== 'string' || typeof record.name !== 'string' || typeof record.ttl !== 'number' || typeof record.proxied !== 'boolean') throw new Error('Cloudflare returned an invalid DNS record.');
  const name = record.name.toLowerCase().replace(/\.$/, '');
  if (name !== ZONE && !name.endsWith(`.${ZONE}`)) throw new Error('Cloudflare returned a DNS record outside the target zone.');
  if (typeof record.content !== 'string' && record.content !== null && record.content !== undefined) throw new Error('Cloudflare returned an invalid DNS record content.');
  const data = record.data && typeof record.data === 'object' && !Array.isArray(record.data) ? record.data as Record<string, unknown> : undefined;
  if ((record.content === undefined || record.content === null) && !data) throw new Error('Cloudflare returned a DNS record without content or data.');
  return {
    id: record.id, type: record.type, name, content: typeof record.content === 'string' ? record.content : null, ttl: record.ttl, proxied: record.proxied,
    ...(typeof record.priority === 'number' ? { priority: record.priority } : {}),
    ...(data ? { data } : {}),
  };
}

export function reservedLabels(records: Array<Pick<DnsRecord, 'name'>>): string[] {
  const labels = new Set(RESERVED_LABELS);
  for (const record of records) {
    if (record.name === ZONE) { labels.add('@'); continue; }
    const relative = record.name.slice(0, -(ZONE.length + 1));
    labels.add(relative);
    if (relative.includes('.')) labels.add(relative.split('.')[0]);
  }
  return [...labels].sort();
}

interface CloudflareResponse {
  success?: boolean;
  result?: unknown;
  result_info?: { page?: number; total_pages?: number; total_count?: number };
  errors?: Array<{ code?: number }>;
}

async function cloudflare(path: string, token: string, fetchImpl: typeof fetch): Promise<CloudflareResponse> {
  let response: Response;
  try {
    response = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
  } catch { throw new Error('Cloudflare DNS API request failed before a response was received.'); }
  let payload: CloudflareResponse;
  try { payload = await response.json() as CloudflareResponse; } catch { throw new Error(`Cloudflare returned invalid JSON (HTTP ${response.status}).`); }
  if (!response.ok || payload.success !== true) {
    const code = payload.errors?.find((error) => typeof error.code === 'number')?.code;
    throw new Error(`Cloudflare API request failed (HTTP ${response.status}${code === undefined ? '' : `, code ${code}`}).`);
  }
  return payload;
}

export async function exportDnsBaseline(options: { token: string; zoneId?: string; fetchImpl?: typeof fetch }): Promise<DnsBaseline> {
  if (!options.token.trim()) throw new Error('CLOUDFLARE_API_TOKEN is required to export DNS.');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  let zoneId = options.zoneId;
  if (zoneId && !/^[a-f0-9]{32}$/i.test(zoneId)) throw new Error('CLOUDFLARE_ZONE_ID must be a 32-character hexadecimal zone ID.');
  if (!zoneId) {
    const response = await cloudflare(`/zones?name=${ZONE}&status=active`, options.token, fetchImpl);
    if (!Array.isArray(response.result)) throw new Error('Cloudflare returned an invalid zone list.');
    const zones = response.result.filter((zone) => zone && typeof zone === 'object' && (zone as { name?: string }).name === ZONE) as Array<{ id?: string }>;
    if (zones.length !== 1 || typeof zones[0].id !== 'string' || !/^[a-f0-9]{32}$/i.test(zones[0].id)) throw new Error('Could not uniquely identify the active catalystlab.tech zone.');
    zoneId = zones[0].id;
  }
  const records: DnsRecord[] = [];
  const ids = new Set<string>();
  let totalCount: number | undefined;
  let page = 1;
  let totalPages = 1;
  do {
    const response = await cloudflare(`/zones/${zoneId}/dns_records?per_page=100&page=${page}`, options.token, fetchImpl);
    if (!Array.isArray(response.result) || !response.result_info || !Number.isInteger(response.result_info.total_pages) || response.result_info.total_pages! < 0) throw new Error('Cloudflare returned incomplete DNS pagination metadata.');
    totalPages = response.result_info.total_pages!;
    if (response.result_info.total_count !== undefined) {
      if (!Number.isInteger(response.result_info.total_count) || response.result_info.total_count < 0 || (totalCount !== undefined && totalCount !== response.result_info.total_count)) throw new Error('Cloudflare returned inconsistent DNS record counts.');
      totalCount = response.result_info.total_count;
    }
    if (response.result_info.page !== undefined && response.result_info.page !== page) throw new Error('Cloudflare returned an unexpected DNS page.');
    for (const raw of response.result) {
      const record = dnsRecord(raw);
      if (ids.has(record.id)) throw new Error('Cloudflare returned a duplicate DNS record ID.');
      ids.add(record.id);
      records.push(record);
    }
    if (totalPages === 0 && (records.length !== 0 || (totalCount !== undefined && totalCount !== 0))) throw new Error('Cloudflare returned inconsistent DNS pagination.');
    page += 1;
  } while (page <= totalPages);
  if (totalCount !== undefined && totalCount !== records.length) throw new Error('Cloudflare DNS pagination did not return every record.');
  records.sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
  return { schemaVersion: 1, zone: ZONE, source: 'cloudflare-api', status: 'complete', recordCount: records.length, records, reservedLabels: reservedLabels(records) };
}

export function validateDnsBaseline(input: unknown): { complete: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!input || typeof input !== 'object') return { complete: false, issues: ['DNS baseline must be a JSON object.'] };
  const baseline = input as Partial<DnsBaseline>;
  if (baseline.schemaVersion !== 1) issues.push('DNS baseline schemaVersion must be 1.');
  if (baseline.zone !== ZONE) issues.push(`DNS baseline zone must be ${ZONE}.`);
  if (baseline.status !== 'complete' && baseline.status !== 'blocked') issues.push('DNS baseline status must be complete or blocked.');
  if (baseline.source !== 'cloudflare-api' && baseline.source !== 'workspace-placeholder') issues.push('DNS baseline source must identify Cloudflare or the workspace placeholder.');
  if (!Array.isArray(baseline.records)) issues.push('DNS baseline records must be an array.');
  if (!Array.isArray(baseline.reservedLabels) || baseline.reservedLabels.some((label) => typeof label !== 'string')) issues.push('DNS baseline reservedLabels must be an array of strings.');
  if (Array.isArray(baseline.reservedLabels)) {
    for (const label of RESERVED_LABELS) if (!baseline.reservedLabels.includes(label)) issues.push(`DNS baseline is missing reserved label ${label}.`);
  }
  if (baseline.status === 'blocked') {
    if (baseline.source !== 'workspace-placeholder' || baseline.recordCount !== null || (Array.isArray(baseline.records) && baseline.records.length !== 0) || typeof baseline.reason !== 'string' || !baseline.reason.trim()) issues.push('A blocked DNS baseline must identify its reason and must not claim records or a count.');
  }
  if (baseline.status === 'complete') {
    if (baseline.source !== 'cloudflare-api') issues.push('A complete DNS baseline must come from the Cloudflare API.');
    if (!Array.isArray(baseline.records) || baseline.recordCount !== baseline.records.length) issues.push('DNS record count does not match the exported records.');
    if (Array.isArray(baseline.records)) {
      try {
        const records = baseline.records.map(dnsRecord);
        if (new Set(records.map((record) => record.id)).size !== records.length) issues.push('DNS baseline contains duplicate record IDs.');
        if (Array.isArray(baseline.reservedLabels)) {
          for (const label of reservedLabels(records)) if (!baseline.reservedLabels.includes(label)) issues.push(`DNS baseline is missing reserved label ${label}.`);
        }
      } catch { issues.push('DNS baseline contains an invalid record.'); }
    }
  }
  return { complete: baseline.status === 'complete' && issues.length === 0, issues };
}

async function main(args: string[]): Promise<void> {
  if (args.includes('--help')) {
    console.log('Usage: npm run audit:phase0 -- [--export-dns] [--require-complete]');
    console.log('--export-dns reads CLOUDFLARE_API_TOKEN and optional CLOUDFLARE_ZONE_ID from the environment.');
    return;
  }
  if (args.some((arg) => arg !== '--export-dns' && arg !== '--require-complete')) throw new Error('Unknown argument; use --help.');
  const budgetUrl = new URL('../BUDGET.md', import.meta.url);
  const dnsUrl = new URL('../docs/dns-baseline.json', import.meta.url);
  const budget = validateBudget(await readFile(budgetUrl, 'utf8'));
  if (budget.issues.length) throw new Error(budget.issues.join('\n'));
  console.log(`[phase0] Budget: ${BUDGET_RESOURCES.length} resources accounted for; ASSET_STORE=${budget.assetStore}.`);

  if (args.includes('--export-dns')) {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!token) throw new Error('CLOUDFLARE_API_TOKEN is required to export DNS; existing baseline was not changed.');
    const baseline = await exportDnsBaseline({ token, zoneId: process.env.CLOUDFLARE_ZONE_ID });
    const validation = validateDnsBaseline(baseline);
    if (validation.issues.length) throw new Error(validation.issues.join('\n'));
    const temporary = `${fileURLToPath(dnsUrl)}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(baseline, null, 2)}\n`, { mode: 0o644 });
      await rename(temporary, dnsUrl);
    } finally { await rm(temporary, { force: true }); }
    console.log(`[phase0] DNS: exported ${baseline.recordCount} records from Cloudflare.`);
  }

  const baseline = JSON.parse(await readFile(dnsUrl, 'utf8')) as DnsBaseline;
  const dns = validateDnsBaseline(baseline);
  if (dns.issues.length) throw new Error(dns.issues.join('\n'));
  if (!dns.complete) {
    console.log(`[phase0] DNS: blocked (${baseline.reason ?? 'no reason recorded'}).`);
    if (args.includes('--require-complete')) throw new Error('Phase 0 DNS export is incomplete; external gates remain blocked.');
  } else console.log(`[phase0] DNS: complete (${baseline.recordCount} records).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`[phase0] ${error instanceof Error ? error.message : 'Unknown failure.'}`);
    process.exitCode = 1;
  });
}
