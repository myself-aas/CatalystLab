#!/usr/bin/env node
/**
 * Offline, config-only pre-flight for the production Worker configs that Phase 1 deploys. It reads the top-level
 * (production) wrangler.jsonc files and fails until the operator has supplied each real value. It never reads
 * credentials and makes no network calls. Dashboard or API-only bindings do NOT satisfy it, by design: the deploy
 * must be reproducible from the repository config.
 *
 * Secrets (SUPABASE_ASSET_WRITE_KEY) are not in config and are checked after deploy by check-worker-bindings.mjs.
 *
 * Usage: node scripts/check-wrangler-preflight.mjs            (checks tenant-router and deploy-api)
 *        node scripts/check-wrangler-preflight.mjs <file>     (checks one config; the worker is inferred from its name)
 * Exit: 0 = every required value is present, 1 = at least one problem.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER = /^(<.*>|REPLACE.*|TODO.*|0{8}-0{4}-0{4}-0{4}-0{12})$/i;
const CONFIGS = ['workers/tenant-router/wrangler.jsonc', 'workers/deploy-api/wrangler.jsonc'];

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
function d1Problem(databases, name) {
  const db = (Array.isArray(databases) ? databases : []).find((entry) => entry?.binding === 'DB');
  if (!db) return `${name}: no d1_databases entry with binding "DB"; the Worker cannot read the control plane.`;
  const id = String(db.database_id ?? '');
  if (!id) return `${name}: DB has no database_id; create the remote D1 database and set its UUID.`;
  if (PLACEHOLDER.test(id) || !UUID.test(id)) return `${name}: DB database_id "${id}" is a placeholder or not a UUID; replace it with the real remote D1 UUID.`;
  return null;
}
function supabaseUrlProblem(vars, name) {
  return realUrl(vars.SUPABASE_URL) ? null : `${name}: vars.SUPABASE_URL must be the real https project URL (currently "${vars.SUPABASE_URL ?? '(unset)'}"); it is public, not a secret.`;
}

/** tenant-router production config. Empty array means pass. */
export function checkTenantRouterConfig(config) {
  const problems = [];
  const name = 'tenant-router';
  const dbProblem = d1Problem(config.d1_databases, name); if (dbProblem) problems.push(dbProblem);
  const vars = config.vars ?? {};
  if (vars.ASSET_STORE !== 'supabase') problems.push(`${name}: vars.ASSET_STORE must be "supabase" in production, found "${vars.ASSET_STORE ?? '(unset)'}".`);
  const urlProblem = supabaseUrlProblem(vars, name); if (urlProblem) problems.push(urlProblem);
  const services = Array.isArray(config.services) ? config.services : [];
  if (!services.some((entry) => entry?.binding === 'MARKETING')) problems.push(`${name}: no MARKETING service binding.`);
  return problems;
}

/** deploy-api production config. Empty array means pass. */
export function checkDeployApiConfig(config) {
  const problems = [];
  const name = 'deploy-api';
  const dbProblem = d1Problem(config.d1_databases, name); if (dbProblem) problems.push(dbProblem);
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

const CHECKS = { 'tenant-router': checkTenantRouterConfig, 'deploy-api': checkDeployApiConfig };

function main() {
  const files = process.argv[2] ? [process.argv[2]] : CONFIGS;
  let failed = false;
  for (const file of files) {
    const worker = Object.keys(CHECKS).find((name) => file.includes(`/${name}/`));
    if (!worker) { console.error(`::error::no check defined for ${file}`); failed = true; continue; }
    const problems = CHECKS[worker](parseJsonc(readFileSync(file, 'utf8')));
    if (problems.length === 0) { console.log(`ok: ${file} is complete for production.`); continue; }
    failed = true;
    for (const problem of problems) console.error(`::error file=${file}::${problem}`);
  }
  if (failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
