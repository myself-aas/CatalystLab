/**
 * Runs the static quality gates against a generated output directory. Exit code 1 if any gate fails.
 *   npm run gates:static -- <dir> <templateId>
 *   The budgets are the template's declared manifest budgets; an unknown template id exits 2.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { runStaticGates, templateBudgets, type Tree } from '../src/gates';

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

const [dir, templateId] = process.argv.slice(2);
if (!dir || !templateId) {
  console.error('Usage: npm run gates:static -- <dir> <templateId>');
  process.exit(2);
}
const budgets = templateBudgets(templateId);
if (!budgets) {
  console.error(`Unknown template or invalid budgets: ${templateId}`);
  process.exit(2);
}
const results = await runStaticGates(await load(path.resolve(dir)), budgets);
for (const result of results) {
  console.log(`${result.pass ? 'PASS' : 'FAIL'}  ${result.gate.padEnd(14)} ${String(result.value).padStart(8)} / ${result.limit}  ${result.detail}`);
}
process.exitCode = results.every((result) => result.pass) ? 0 : 1;
