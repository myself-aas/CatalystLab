#!/usr/bin/env node
/** Platform environment preflight: template parity and canonical application origin. */
import { existsSync, readFileSync } from 'node:fs';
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
const templates = ['.env.example', '.env.staging.example', '.env.production.example'];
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

for (const fileName of ['.env.development.local', '.env.production.local', '.env.production', '.env.local', '.env']) {
  const fileMap = parseEnvTemplate(resolve(process.cwd(), fileName));
  for (const [key, value] of fileMap) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

// Firebase ID token verification fails closed without a service account, so CI
// requires the contract to be present. The only acceptable CI value is the
// deliberate non-credential stand-in .github/fixtures/ci-service-account.json
// (real deployments inject FIREBASE_SERVICE_ACCOUNT_JSON or a real path).
if (isCi && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON && !process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
  failures.push(
    'CI requires FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH (use ./.github/fixtures/ci-service-account.json as the non-credential stand-in).',
  );
}

if (!process.env.APP_ORIGIN && !process.env.VITE_APP_ORIGIN) {
  const message = 'Missing APP_ORIGIN or VITE_APP_ORIGIN.';
  if (isProd || isCi) failures.push(message);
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
