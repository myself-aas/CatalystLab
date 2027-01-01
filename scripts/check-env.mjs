#!/usr/bin/env node
/** Platform environment preflight: template parity and canonical application origin. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const isProd = process.env.NODE_ENV === 'production';
const isCi = Boolean(process.env.CI);

function parseEnvTemplate(filePath) {
  const entries = new Map();
  if (!existsSync(filePath)) return entries;
  for (const line of readFileSync(filePath, 'utf8').split('\n')) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    entries.set(match[1], value);
  }
  return entries;
}

const failures = [];
const warnings = [];
const templates = ['.env.example', '.env.staging.example', '.env.production.example', '.env.local.example'];
const maps = templates.map((name) => parseEnvTemplate(resolve(process.cwd(), name)));

for (let index = 0; index < templates.length; index += 1) {
  if (maps[index].size === 0) failures.push(`Missing or empty ${templates[index]}.`);
}

if (maps.every((map) => map.size > 0)) {
  const expectedKeys = [...maps[0].keys()].sort();
  for (let index = 1; index < maps.length; index += 1) {
    const actualKeys = [...maps[index].keys()].sort();
    if (expectedKeys.join('|') !== actualKeys.join('|')) {
      failures.push(`Environment key mismatch between ${templates[0]} and ${templates[index]}.`);
    }
  }
  if (maps[2].get('APP_ORIGIN') !== 'https://www.catalystlab.tech') {
    failures.push('Production APP_ORIGIN must remain https://www.catalystlab.tech.');
  }
}

// Code census: every environment variable read by application code
// (process.env / import.meta.env, including destructuring) must be
// documented in the templates. Tooling vars under scripts/ and tests are
// out of scope; Vite builtins (DEV/PROD/MODE/SSR/BASE_URL) need no entry.
// NOTE: code that receives an env object as a parameter (e.g.
// publicSupabaseConfigFromEnv) must still only read documented keys —
// keep such readers in sync with the templates manually.
const ENV_BUILTINS = new Set(['DEV', 'PROD', 'MODE', 'SSR', 'BASE_URL']);
function envReadsIn(filePath) {
  const text = readFileSync(filePath, 'utf8');
  const reads = new Set();
  const patterns = [
    /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /process\.env\[['"]([A-Za-z_][A-Za-z0-9_]*)['"]\]/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) reads.add(match[1]);
  }
  for (const match of text.matchAll(/\{\s*([^}]*)\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g)) {
    for (const part of match[1].split(',')) {
      const name = part.split(/[:=]/)[0].trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) reads.add(name);
    }
  }
  return reads;
}
function walkEnvFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'tests') continue;
      out.push(...walkEnvFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs|mts)$/.test(entry.name) && !/\.test\.(ts|tsx|js|jsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}
const census = new Set();
for (const root of ['server.ts', 'server', 'src', 'workers']) {
  const abs = resolve(process.cwd(), root);
  if (!existsSync(abs)) continue;
  const files = statSync(abs).isFile() ? [abs] : walkEnvFiles(abs);
  for (const file of files) for (const name of envReadsIn(file)) census.add(name);
}
if (maps[0]) {
  const documented = new Set(maps[0].keys());
  const undocumented = [...census].filter((name) => !documented.has(name) && !ENV_BUILTINS.has(name)).sort();
  if (undocumented.length) {
    failures.push(`Environment variables read by application code but missing from the templates: ${undocumented.join(', ')}.`);
  }
}

for (const fileName of ['.env.development.local', '.env.production.local', '.env.production', '.env.local', '.env']) {
  const fileMap = parseEnvTemplate(resolve(process.cwd(), fileName));
  for (const [key, value] of fileMap) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const adsensePublisherId = process.env.ADSENSE_PUBLISHER_ID?.trim();
if (adsensePublisherId && !/^pub-\d{16}$/.test(adsensePublisherId)) {
  failures.push('ADSENSE_PUBLISHER_ID must be a real public pub- ID with 16 digits; leave it empty until supplied.');
}

const publicUrl = process.env.VITE_SUPABASE_URL?.trim();
const publicKey = (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
const runtimeUrl = (process.env.SUPABASE_URL || publicUrl)?.trim();
const runtimeKey = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || publicKey)?.trim();
if ((publicUrl || publicKey) && !(publicUrl && publicKey)) {
  const message = 'Partial Supabase browser configuration: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) together.';
  if (isProd || isCi) failures.push(message);
  else warnings.push(message);
}
if ((process.env.SUPABASE_URL || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY) && !(runtimeUrl && runtimeKey)) {
  const message = 'Partial Supabase runtime configuration: set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) together.';
  if (isProd || isCi) failures.push(message);
  else warnings.push(message);
}
if (process.env.DATABASE_URL && !(runtimeUrl && runtimeKey)) warnings.push('DATABASE_URL is set without Supabase runtime verification configuration; workspace requests will fail closed.');
for (const value of [publicUrl, runtimeUrl].filter(Boolean)) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/' || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) failures.push('Supabase project URLs must be HTTPS origins (HTTP is allowed only for localhost), without a path, credentials or query.');
  } catch { failures.push('Supabase project URL is invalid.'); }
}
if (publicUrl && process.env.SUPABASE_URL && publicUrl.replace(/\/+$/, '') !== process.env.SUPABASE_URL.trim().replace(/\/+$/, '')) {
  failures.push('VITE_SUPABASE_URL and SUPABASE_URL must identify the same Supabase project.');
}
for (const value of [publicKey, runtimeKey].filter(Boolean)) {
  let secret = value.startsWith('sb_secret_');
  const parts = value.split('.');
  if (parts.length === 3) {
    try { secret ||= JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'service_role'; } catch { /* Public keys may not be JWTs. */ }
  }
  if (secret) failures.push('Never use a Supabase secret key for browser or workspace verification configuration.');
}

if (!process.env.APP_ORIGIN && !process.env.VITE_APP_ORIGIN) {
  const message = 'Missing APP_ORIGIN or VITE_APP_ORIGIN.';
  if (isCi) {
    // Same canonical origin .github/workflows/ci.yml and the production
    // template enforce; a build-only CI never overrides it at runtime.
    process.env.APP_ORIGIN = 'https://www.catalystlab.tech';
    warnings.push('CI: defaulting APP_ORIGIN to https://www.catalystlab.tech.');
  } else if (isProd) failures.push(message);
  else warnings.push(`${message} (development may use the default origin).`);
}

if (warnings.length) {
  console.warn('[check-env] Environment notices:');
  for (const warning of warnings) console.warn(`  - ${warning}`);
}
if (failures.length) {
  console.error('\n[check-env] Environment validation failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`[check-env] Environment templates are valid (${maps[0].size} shared keys).`);
