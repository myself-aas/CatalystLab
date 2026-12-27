import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ZONE = 'catalystlab.tech';

const WORKERS = {
  marketing: { name: 'catalystlab', pattern: 'www.catalystlab.tech/*', main: './server/cloudflare-worker.ts' },
  tenant: { name: 'tenant-router', pattern: '*.catalystlab.tech/*', main: '../../src/workers/tenant-router.ts' },
  deploy: { name: 'deploy-api', pattern: 'api.catalystlab.tech/*', main: '../../src/workers/deploy-api.ts' },
  webhook: { name: 'webhook-in', pattern: 'hooks.catalystlab.tech/*', main: '../../src/workers/webhook-in.ts' },
  oauth: { name: 'oauth-callback', pattern: 'auth.catalystlab.tech/*', main: '../../src/workers/oauth-callback.ts' },
} as const;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

const CONFIG_FILES = {
  marketing: 'wrangler.jsonc',
  tenant: 'workers/tenant-router/wrangler.jsonc',
  deploy: 'workers/deploy-api/wrangler.jsonc',
  webhook: 'workers/webhook-in/wrangler.jsonc',
  oauth: 'workers/oauth-callback/wrangler.jsonc',
} as const;

export async function readRoutingConfigs(root: string): Promise<Record<string, unknown>> {
  const entries = await Promise.all(Object.entries(CONFIG_FILES).map(async ([key, file]) => {
    const text = await readFile(path.join(root, file), 'utf8');
    const parsed = ts.parseConfigFileTextToJson(file, text);
    if (parsed.error) throw new Error(`${file}: ${ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')}`);
    return [key, parsed.config as unknown] as const;
  }));
  return Object.fromEntries(entries);
}

export function auditRoutingConfigs(configs: Record<string, unknown>): string[] {
  const issues: string[] = [];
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
    const routes = Array.isArray(config.routes) ? config.routes : [];
    const route = routes.length === 1 ? object(routes[0]) : undefined;
    if (!route || route.pattern !== expected.pattern || route.zone_name !== ZONE) issues.push(`${key}: expected exactly one route ${expected.pattern} in zone ${ZONE}.`);
    if (key === 'tenant') {
      const services = Array.isArray(root.services) ? root.services.map(object) : [];
      const marketing = services.filter((service) => service?.binding === 'MARKETING');
      if (marketing.length !== 1 || marketing[0]?.service !== 'catalystlab') issues.push('tenant: MARKETING must bind exactly once to the catalystlab Worker.');
    }
  }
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
  const marketing = byName(`www.${ZONE}`);
  if (!marketing.length) issues.push(`www.${ZONE} must remain present in the DNS snapshot.`);
  else if (!marketing.some((record) => record.proxied === true)) issues.push(`www.${ZONE} must remain proxied for the marketing Worker route.`);
  const reserved = new Set(Array.isArray(baseline.reservedLabels) ? baseline.reservedLabels.filter((label): label is string => typeof label === 'string') : []);
  for (const label of ['@', 'www', 'staging', 'api', 'hooks', 'auth']) {
    if (!reserved.has(label)) issues.push(`DNS snapshot must reserve ${label}.`);
  }
  return { status: 'complete', issues };
}

async function main(args: string[]): Promise<void> {
  if (args.includes('--help')) {
    console.log('Usage: npm run audit:phase1 -- [--require-complete]');
    console.log('Checks local Wrangler production routes and the DNS snapshot; it makes no network calls.');
    return;
  }
  if (args.some((arg) => arg !== '--require-complete')) throw new Error('Unknown argument; use --help.');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const configIssues = auditRoutingConfigs(await readRoutingConfigs(root));
  if (configIssues.length) throw new Error(configIssues.join('\n'));
  console.log('[phase1] Local Wrangler routing: 5 Workers verified.');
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
