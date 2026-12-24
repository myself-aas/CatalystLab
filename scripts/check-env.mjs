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
// CI systems without this repository's secret store (for example Cloudflare
// Workers Builds) get the same stand-in .github/workflows/ci.yml injects, so
// the contract stays present instead of failing a build for missing dash config.
if (isCi && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON && !process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
  const standIn = './.github/fixtures/ci-service-account.json';
  if (existsSync(resolve(process.cwd(), standIn))) {
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH = standIn;
    warnings.push(`CI: defaulting FIREBASE_SERVICE_ACCOUNT_PATH to ${standIn}.`);
  } else {
    failures.push(
      'CI requires FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH (use ./.github/fixtures/ci-service-account.json as the non-credential stand-in).',
    );
  }
}

const adsensePublisherId = process.env.ADSENSE_PUBLISHER_ID?.trim();
if (adsensePublisherId && !/^pub-\d{16}$/.test(adsensePublisherId)) {
  failures.push('ADSENSE_PUBLISHER_ID must be a real public pub- ID with 16 digits; leave it empty until supplied.');
}

const firebaseKeys = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID'];
if (firebaseKeys.some((key) => process.env[key]) && !firebaseKeys.every((key) => process.env[key])) {
  const message = 'Partial Firebase web configuration: set VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID and VITE_FIREBASE_APP_ID together.';
  if (isProd || isCi) failures.push(message);
  else warnings.push(message);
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
