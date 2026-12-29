#!/usr/bin/env node
/**
 * Offline, config-only pre-flight for the production Cloudflare configs that the Phase 1 workflow applies.
 * It reads three wrangler.jsonc files and fails until every real value is in config:
 *   - wrangler.d1.jsonc                       the migration config (applies 0001-0007 before any deploy)
 *   - workers/tenant-router/wrangler.jsonc    DB, SUPABASE_URL, ASSET_STORE, MARKETING
 *   - workers/deploy-api/wrangler.jsonc       DB, SUPABASE_URL, PUBLISH_QUEUE producer+consumer, cron
 * All three must name the same D1 UUID. No credentials, no network calls.
 *
 * Dashboard or API-only bindings do NOT satisfy it, by design: deploys must be reproducible from config.
 * Secrets (SUPABASE_ASSET_WRITE_KEY) are not in config and are checked after deploy by check-worker-bindings.mjs.
 * `keep_vars: true` is a transition setting: it is reported as a warning (non-blocking) until removed.
 *
 * Usage: node scripts/check-wrangler-preflight.mjs
 * Exit: 0 = complete (warnings allowed), 1 = at least one problem.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER = /^(<.*>|REPLACE.*|TODO.*|0{8}-0{4}-0{4}-0{4}-0{12})$/i;
const DATABASE_NAME = 'clab-control-plane';
export const CONFIG_FILES = {
  migrations: 'wrangler.d1.jsonc',
  'tenant-router': 'workers/tenant-router/wrangler.jsonc',
  'deploy-api': 'workers/deploy-api/wrangler.jsonc',
};

/** Strip // and block comments outside strings, drop trailing commas, so JSONC parses. */
export function parseJsonc(text) {
  let out = ''; let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]; const next = text[i + 1];
    if (inString) { out += ch; if (ch === '\\') { out += next ?? ''; i += 1; } else if (ch === '"') inString = false; continue; }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i += 1; out += '\n'; continue; }
    if (ch === '/' && next === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1; i += 1; continue; }
    out += ch;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

function placeholder(value) { return typeof value !== 'string' || value.trim() === '' || /[<>]|REPLACE|TODO/i.test(value); }
function realUrl(value) {
  if (placeholder(value)) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
function databaseEntry(config) { return (Array.isArray(config.d1_databases) ? config.d1_databases : []).find((entry) => entry?.binding === 'DB'); }
function d1Problem(config, name) {
  const db = databaseEntry(config);
  if (!db) return `${name}: no d1_databases entry with binding "DB".`;
  const id = String(db.database_id ?? '');
  if (!id) return `${name}: DB has no database_id; create the remote D1 database and set its UUID.`;
  if (PLACEHOLDER.test(id) || !UUID.test(id)) return `${name}: DB database_id "${id}" is a placeholder or not a UUID; replace it with the real remote D1 UUID.`;
  return null;
}
function supabaseUrlProblem(vars, name) {
  return realUrl(vars.SUPABASE_URL) ? null : `${name}: vars.SUPABASE_URL must be the real https project URL (currently "${vars.SUPABASE_URL ?? '(unset)'}"); it is public, not a secret.`;
}

/** The migration config. Empty array means pass. */
export function checkMigrationConfig(config) {
  const problems = [];
  const db = databaseEntry(config);
  if (db && db.database_name !== DATABASE_NAME) problems.push(`migrations: DB database_name must be "${DATABASE_NAME}", found "${db.database_name ?? '(unset)'}".`);
  const problem = d1Problem(config, 'migrations'); if (problem) problems.push(problem);
  return problems;
}

/** R2 is removed permanently: a production config that still binds an R2 bucket is a stale copy of a dead option. */
export function r2Problem(config, name) {
  const buckets = Array.isArray(config.r2_buckets) ? config.r2_buckets : [];
  return buckets.length > 0 ? `${name}: r2_buckets is set; R2 is removed (no billing profile). Delete the binding.` : null;
}

/** tenant-router production config. Empty array means pass. */
/** RATE_LIMITER must be a top-level production binding (not only env.local). namespace_id is a positive-integer string; simple.period is 10 or 60. */
export function rateLimiterProblem(config, name) {
  const entry = (Array.isArray(config.ratelimits) ? config.ratelimits : []).find((item) => item?.name === 'RATE_LIMITER');
  if (!entry) return `${name}: no top-level ratelimits entry named \"RATE_LIMITER\" (production); env.local alone is not enough.`;
  const id = String(entry.namespace_id ?? '');
  if (!/^[1-9]\d*$/.test(id)) return `${name}: RATE_LIMITER namespace_id \"${id}\" must be a positive integer string.`;
  if (![10, 60].includes(entry.simple?.period)) return `${name}: RATE_LIMITER simple.period must be 10 or 60, found \"${entry.simple?.period ?? '(unset)'}\".`;
  return null;
}

export function checkTenantRouterConfig(config) {
  const problems = [];
  const name = 'tenant-router';
  const dbProblem = d1Problem(config, name); if (dbProblem) problems.push(dbProblem);
  const r2 = r2Problem(config, name); if (r2) problems.push(r2);
  const vars = config.vars ?? {};
  if (vars.ASSET_STORE !== 'supabase') problems.push(`${name}: vars.ASSET_STORE must be "supabase" in production, found "${vars.ASSET_STORE ?? '(unset)'}".`);
  const urlProblem = supabaseUrlProblem(vars, name); if (urlProblem) problems.push(urlProblem);
  const services = Array.isArray(config.services) ? config.services : [];
  if (!services.some((entry) => entry?.binding === 'MARKETING')) problems.push(`${name}: no MARKETING service binding.`);
  const rl = rateLimiterProblem(config, name); if (rl) problems.push(rl);
  return problems;
}

/** deploy-api production config. Empty array means pass. */
export function checkDeployApiConfig(config) {
  const problems = [];
  const name = 'deploy-api';
  const dbProblem = d1Problem(config, name); if (dbProblem) problems.push(dbProblem);
  const r2 = r2Problem(config, name); if (r2) problems.push(r2);
  const vars = config.vars ?? {};
  const urlProblem = supabaseUrlProblem(vars, name); if (urlProblem) problems.push(urlProblem);
  const queues = config.queues ?? {};
  const producer = (queues.producers ?? []).find((entry) => entry?.binding === 'PUBLISH_QUEUE');
  if (!producer) problems.push(`${name}: no queues.producers entry with binding "PUBLISH_QUEUE".`);
  else if (placeholder(producer.queue) || /-local$/.test(producer.queue)) problems.push(`${name}: PUBLISH_QUEUE queue name "${producer.queue ?? ''}" must be the real production queue name.`);
  const consumers = Array.isArray(queues.consumers) ? queues.consumers : [];
  if (!producer || !consumers.some((entry) => entry?.queue === producer.queue)) problems.push(`${name}: no queues.consumers entry for the PUBLISH_QUEUE queue; messages would never be processed.`);
  // scheduled() is the only retry for pending post-deploy jobs. Without a cron trigger it never runs.
  const crons = config.triggers?.crons;
  if (!Array.isArray(crons) || crons.length === 0) problems.push(`${name}: no triggers.crons; the pending post-deploy retry sweep would never run.`);
  return problems;
}

/** All three configs must name the same D1 database UUID, or the migration would target a different DB than the Workers bind. */
export function checkDatabaseAgreement(configs) {
  const ids = Object.entries(configs).map(([name, config]) => [name, String(databaseEntry(config)?.database_id ?? '')]);
  const distinct = new Set(ids.map(([, id]) => id));
  if (distinct.size <= 1) return [];
  return [`D1 database_id differs across configs (${ids.map(([name, id]) => `${name}=${id}`).join(', ')}); they must all name the same database.`];
}

/** Transition warnings. Non-blocking, so they stay visible on every run until keep_vars is removed deliberately. */
export function keepVarsWarnings(configs) {
  return Object.entries(configs).filter(([, config]) => config.keep_vars === true).map(([name]) =>
    `${name}: keep_vars is true (dashboard-set vars survive config deploys). Remove it once every var is in config; that removal is a deliberate change.`);
}

function main() {
  const configs = {};
  for (const [name, file] of Object.entries(CONFIG_FILES)) configs[name] = parseJsonc(readFileSync(file, 'utf8'));
  const problems = [
    ...checkMigrationConfig(configs.migrations),
    ...checkTenantRouterConfig(configs['tenant-router']),
    ...checkDeployApiConfig(configs['deploy-api']),
    ...checkDatabaseAgreement(configs),
  ];
  for (const warning of keepVarsWarnings(configs)) console.log(`::warning::${warning}`);
  if (problems.length === 0) { console.log('ok: migration, tenant-router and deploy-api configs are complete and agree on the D1 database.'); return; }
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
