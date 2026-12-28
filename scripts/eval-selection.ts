/**
 * Selection eval (Phase 8, criterion 4). Not a CI gate: it needs a model run, done by an operator or on demand.
 *   npm run eval:selection -- --render                       print the full index and the needs (no expected ids)
 *   npm run eval:selection -- --score picks.json --model L   score picks ([{need,id}]) and append to evals/results/selection.jsonl
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { skeletonFor } from '../src/library/indexer';
import { hashingEmbedder } from '../src/library/embed';
import { buildIndex, contextPlan } from '../src/library/retrieve';
import { loadTemplates, type TemplateFs } from '../src/library/templates';
import { type NeedCase, type Pick, scoreSelection } from '../src/library/selectionEval';

const FIXTURE = path.resolve('evals/selection/section-needs.json');
const RESULTS = path.resolve('evals/results/selection.jsonl');
const fsAdapter: TemplateFs = {
  list: (dir) => readdirSync(dir).filter((name) => statSync(path.join(dir, name)).isDirectory()).sort().map((name) => path.join(dir, name)),
  read: (file) => readFileSync(file, 'utf8'),
};

function argValue(flag: string): string | undefined {
  const at = process.argv.indexOf(flag);
  return at === -1 ? undefined : process.argv[at + 1];
}

async function main(): Promise<void> {
  const raw = readFileSync(FIXTURE, 'utf8');
  const cases = (JSON.parse(raw) as { needs: NeedCase[] }).needs;

  if (process.argv.includes('--render')) {
    const templates = loadTemplates(path.resolve('templates'), fsAdapter);
    const index = await buildIndex(templates.flatMap((template) => template.sources), hashingEmbedder(256));
    const plan = contextPlan(index);
    console.log(`Index mode: ${plan.mode} (${plan.indexTokens} estimated tokens)`);
    for (const entry of index) console.log(JSON.stringify(skeletonFor(templates.flatMap((t) => t.sources).find((s) => s.id === entry.skeleton.id)!)));
    console.log('\nNeeds (expected ids withheld):');
    for (const entry of cases) console.log(`- [${entry.template}] ${entry.need}`);
    return;
  }

  const picksFile = argValue('--score');
  const model = argValue('--model');
  if (!picksFile || !model) throw new Error('Usage: --score <picks.json> --model <label>');
  const picks = JSON.parse(readFileSync(path.resolve(picksFile), 'utf8')) as Pick[];
  const score = scoreSelection(cases, picks);
  const record = {
    at: new Date().toISOString(),
    model,
    fixtureSha256: createHash('sha256').update(raw).digest('hex'),
    // Lets a drop in accuracy be attributed to the fixture, the model, or the code. A dirty tree means the commit alone does not describe the run.
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    treeDirty: execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim().length > 0,
    total: score.total,
    correct: score.correct,
    accuracy: Number(score.accuracy.toFixed(3)),
    misses: score.misses,
  };
  mkdirSync(path.dirname(RESULTS), { recursive: true });
  appendFileSync(RESULTS, JSON.stringify(record) + '\n');
  console.log(JSON.stringify(record, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
