#!/usr/bin/env node
/**
 * Pre-deploy binding assertion. Reads the Workers settings JSON (the
 * `/accounts/<id>/workers/scripts/<name>/settings` response) and fails when a
 * required binding is missing or has the wrong type. Runs offline on a saved file.
 *
 * Usage: node scripts/check-worker-bindings.mjs --worker tenant-router --file settings.json [--expect-sha <40-hex>]
 * Exit: 0 = all required bindings present, 1 = at least one problem.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SHA = /^[a-f0-9]{40}$/i;

/** Each requirement: name, allowed binding types. `forbid` names must not appear at all. */
export const REQUIREMENTS = {
  'tenant-router': {
    require: [
      { name: 'DB', types: ['d1'] },
      { name: 'MARKETING', types: ['service'] },
      { name: 'SUPABASE_URL', types: ['plain_text'] },
      { name: 'ASSET_STORE', types: ['plain_text'], text: 'supabase' },
    ],
    // The router reads public assets; the write key must never reach the request path.
    forbid: ['SUPABASE_ASSET_WRITE_KEY'],
  },
  'deploy-api': {
    require: [
      { name: 'DB', types: ['d1'] },
      { name: 'PUBLISH_QUEUE', types: ['queue'] },
      { name: 'SUPABASE_URL', types: ['plain_text'] },
      { name: 'SUPABASE_ASSET_WRITE_KEY', types: ['secret_text'] },
      { name: 'SUPABASE_PUBLISHABLE_KEY', types: ['plain_text', 'secret_text'] },
    ],
    forbid: [],
  },
  'webhook-in': { require: [], forbid: [] },
  'oauth-callback': { require: [], forbid: [] },
};

/** Returns a list of problems; an empty list means the bindings pass. */
export function checkBindings(bindings, worker, { expectedSha } = {}) {
  const spec = REQUIREMENTS[worker];
  if (!spec) return [`unknown worker: ${worker}`];
  const problems = [];
  const byName = new Map();
  for (const binding of bindings) byName.set(binding.name, binding);

  const sha = byName.get('BUILD_SHA');
  if (!sha) problems.push('BUILD_SHA is missing');
  else if (sha.type !== 'plain_text' || typeof sha.text !== 'string' || !SHA.test(sha.text)) problems.push('BUILD_SHA must be a plain_text 40-character hex SHA');
  else if (expectedSha && sha.text.toLowerCase() !== expectedSha.toLowerCase()) problems.push(`BUILD_SHA is ${sha.text}, expected ${expectedSha}`);

  for (const requirement of spec.require) {
    const binding = byName.get(requirement.name);
    if (!binding) { problems.push(`${requirement.name} is missing`); continue; }
    if (!requirement.types.includes(binding.type)) problems.push(`${requirement.name} has type ${binding.type}, expected ${requirement.types.join(' or ')}`);
    if (requirement.text !== undefined && binding.text !== requirement.text) problems.push(`${requirement.name} must be "${requirement.text}"`);
  }
  for (const name of spec.forbid) if (byName.has(name)) problems.push(`${name} must not be bound to ${worker}`);
  return problems;
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 2) args[argv[index].replace(/^--/, '')] = argv[index + 1];
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.worker || !args.file) {
    console.error('Usage: check-worker-bindings.mjs --worker <name> --file <settings.json> [--expect-sha <sha>]');
    process.exit(2);
  }
  const payload = JSON.parse(readFileSync(args.file, 'utf8'));
  const bindings = payload?.result?.bindings ?? payload?.bindings;
  if (!Array.isArray(bindings)) { console.error('Settings file has no bindings array.'); process.exit(2); }
  const problems = checkBindings(bindings, args.worker, { expectedSha: args['expect-sha'] });
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${args.worker}: ${problem}`);
    process.exit(1);
  }
  console.log(`✓ ${args.worker}: required bindings present (${bindings.length} total, values not printed)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
