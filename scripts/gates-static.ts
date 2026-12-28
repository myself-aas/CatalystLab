/**
 * Runs the static quality gates against a generated output directory. Exit code 1 if any gate fails.
 *   npm run gates:static -- <dir>
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { runStaticGates, type Tree } from '../src/gates';

function load(root: string): Tree {
  const files = new Map<string, Uint8Array>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else files.set(path.relative(root, full).split(path.sep).join('/'), readFileSync(full));
    }
  };
  walk(root);
  return files;
}

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: npm run gates:static -- <dir>');
  process.exit(2);
}
const results = runStaticGates(load(path.resolve(dir)));
for (const result of results) {
  console.log(`${result.pass ? 'PASS' : 'FAIL'}  ${result.gate.padEnd(14)} ${String(result.value).padStart(8)} / ${result.limit}  ${result.detail}`);
}
process.exitCode = results.every((result) => result.pass) ? 0 : 1;
