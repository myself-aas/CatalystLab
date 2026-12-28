#!/usr/bin/env node
/**
 * Offline pre-flight for the tenant-router production config. Runs before `wrangler deploy`
 * and fails until the operator has replaced the D1 placeholder with the real database UUID.
 * It never reads credentials and makes no network calls.
 *
 * Usage: node scripts/check-wrangler-preflight.mjs [path/to/wrangler.jsonc]
 * Exit: 0 = production config binds DB with a real UUID, 1 = a required binding is missing or a placeholder.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER = /^(<.*>|REPLACE.*|TODO.*|0{8}-0{4}-0{4}-0{4}-0{12})$/i;

/** Strip // and /* *\/ comments outside strings so JSONC parses. */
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

/** Returns a list of problems in the production (top-level) tenant-router config. Empty means pass. */
export function checkTenantRouterConfig(config) {
  const problems = [];
  const databases = Array.isArray(config.d1_databases) ? config.d1_databases : [];
  const db = databases.find((entry) => entry?.binding === 'DB');
  if (!db) {
    problems.push('tenant-router production config has no d1_databases entry with binding "DB"; the router cannot resolve tenants.');
  } else {
    const id = String(db.database_id ?? '');
    if (!id) problems.push('DB has no database_id; create the remote D1 database and set its UUID.');
    else if (PLACEHOLDER.test(id) || !UUID.test(id)) problems.push(`DB database_id "${id}" is a placeholder or not a UUID; replace it with the real remote D1 UUID.`);
  }
  const vars = config.vars ?? {};
  if (vars.ASSET_STORE !== 'supabase') problems.push(`ASSET_STORE must be "supabase" in production, found "${vars.ASSET_STORE ?? '(unset)'}".`);
  const services = Array.isArray(config.services) ? config.services : [];
  if (!services.some((entry) => entry?.binding === 'MARKETING')) problems.push('tenant-router production config has no MARKETING service binding.');
  return problems;
}

function main() {
  const file = process.argv[2] ?? 'workers/tenant-router/wrangler.jsonc';
  const problems = checkTenantRouterConfig(parseJsonc(readFileSync(file, 'utf8')));
  if (problems.length === 0) { console.log(`ok: ${file} binds DB and ASSET_STORE for production.`); return; }
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
