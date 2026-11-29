#!/usr/bin/env node
/**
 * CatalystLab environment preflight.
 *
 * Verifies:
 *   1. Key-set parity across `.env.example`, `.env.staging.example` and
 *      `.env.production.example` (zero schema drift).
 *   2. Canonical production origin in `.env.production.example`.
 *   3. Presence of required runtime variables in `NODE_ENV=production` / `CI`.
 *
 * The affiliate platform has no secrets in the critical path: with an empty
 * template the site builds and serves fine; only the Amazon Associates tag
 * (non-secret, client-visible) needs a real value at deploy time.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const isProd = process.env.NODE_ENV === 'production';
const isCi = Boolean(process.env.CI);

function parseEnvTemplate(filePath) {
  const map = new Map();
  if (!existsSync(filePath)) return map;
  for (const line of readFileSync(filePath, 'utf8').split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map.set(m[1], val);
  }
  return map;
}

const failures = [];
const warnings = [];

const baseTemplatePath = resolve(process.cwd(), '.env.example');
const stagingTemplatePath = resolve(process.cwd(), '.env.staging.example');
const prodTemplatePath = resolve(process.cwd(), '.env.production.example');

const baseMap = parseEnvTemplate(baseTemplatePath);
const stagingMap = parseEnvTemplate(stagingTemplatePath);
const prodMap = parseEnvTemplate(prodTemplatePath);

if (baseMap.size === 0) failures.push('Missing or empty `.env.example` template.');
if (stagingMap.size === 0) failures.push('Missing or empty `.env.staging.example` template.');
if (prodMap.size === 0) failures.push('Missing or empty `.env.production.example` template.');

if (baseMap.size > 0 && stagingMap.size > 0 && prodMap.size > 0) {
  const compareKeys = (labelA, mapA, labelB, mapB) => {
    for (const key of mapA.keys()) {
      if (!mapB.has(key)) {
        failures.push(`Env template parity mismatch: key "${key}" present in ${labelA} is missing from ${labelB}`);
      }
    }
  };
  compareKeys('.env.example', baseMap, '.env.staging.example', stagingMap);
  compareKeys('.env.staging.example', stagingMap, '.env.example', baseMap);
  compareKeys('.env.staging.example', stagingMap, '.env.production.example', prodMap);
  compareKeys('.env.production.example', prodMap, '.env.staging.example', stagingMap);

  if (prodMap.get('APP_ORIGIN') !== 'https://www.catalystlab.tech') {
    failures.push(
      `Invalid APP_ORIGIN in .env.production.example: expected "https://www.catalystlab.tech", found "${prodMap.get('APP_ORIGIN') || ''}"`
    );
  }
}

// --- Load local `.env*` overrides without mutating already-set env ----------
for (const f of ['.env.production.local', '.env.production', '.env.local', '.env']) {
  const fileMap = parseEnvTemplate(resolve(process.cwd(), f));
  for (const [k, v] of fileMap.entries()) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

const required = {
  'APP_ORIGIN or VITE_APP_ORIGIN': () => Boolean(process.env.APP_ORIGIN || process.env.VITE_APP_ORIGIN)
};

for (const [name, check] of Object.entries(required)) {
  if (!check()) {
    const msg = `Missing required runtime setting: ${name}`;
    if (isProd || isCi) failures.push(msg);
    else warnings.push(`${msg} (dev allows missing; production/CI will fail)`);
  }
}

const tag = process.env.VITE_AMAZON_ASSOCIATE_TAG || 'catalystlab-20';
if (!/^[a-z0-9][a-z0-9-]{2,40}-20$/i.test(tag)) {
  warnings.push(`VITE_AMAZON_ASSOCIATE_TAG "${tag}" does not look like an Associates tag (expected something like "catalystlab-20").`);
}

if (warnings.length) {
  console.warn('[check-env] Environment notices:');
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (failures.length) {
  console.error('\n[check-env] Environment / template parity check failed:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(
  `[check-env] Environment preflight passed (${baseMap.size} parity-verified keys across .env, .env.staging & .env.production${isProd ? ', mode=production' : ''}).`
);
