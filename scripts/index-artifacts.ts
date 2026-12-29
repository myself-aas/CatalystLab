/**
 * Builds the derived artifact index from templates/. The index is derived: delete dist/artifact-index.json and rerun.
 * Usage: npm run index:artifacts [-- --query "portfolio for a photographer"]
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { hashingEmbedder } from '../src/library/embed';
import { skeletonTokens } from '../src/library/indexer';
import { buildIndex, phaseA } from '../src/library/retrieve';
import { loadTemplates, resolveTokens, type TemplateFs } from '../src/library/templates';

const ROOT = path.resolve('templates');
const OUTPUT = path.resolve('dist/artifact-index.json');

const fsAdapter: TemplateFs = {
  list: (dir) => readdirSync(dir).filter((name) => statSync(path.join(dir, name)).isDirectory()).sort().map((name) => path.join(dir, name)),
  read: (file) => readFileSync(file, 'utf8'),
};

async function main(): Promise<void> {
  const templates = loadTemplates(ROOT, fsAdapter);
  const problems: string[] = [];
  for (const template of templates) {
    for (const variant of template.manifest.variants) {
      const tokens = resolveTokens(template.tokens, variant);
      for (const source of template.sources) for (const token of source.tokensUsed) {
        if (!(token in tokens)) problems.push(`${template.manifest.id} (${variant}): ${source.id} uses ${token}, which is not defined.`);
      }
    }
  }
  const sources = templates.flatMap((template) => template.sources);
  const embedder = hashingEmbedder(256);
  const index = await buildIndex(sources, embedder);
  const covered = new Set(index.map((entry) => entry.skeleton.id));
  const expected = templates.flatMap((template) => template.manifest.sections);
  const uncovered = expected.filter((id) => !covered.has(id));
  const skeletonSizes = index.map((entry) => skeletonTokens(entry.skeleton));
  const report = {
    templates: templates.map((template) => ({ id: template.manifest.id, variants: template.manifest.variants.length, sections: template.manifest.sections.length })),
    artifacts: index.length,
    coverage: { expected: expected.length, covered: expected.length - uncovered.length, uncovered },
    skeletonTokens: { min: Math.min(...skeletonSizes), max: Math.max(...skeletonSizes), mean: Math.round(skeletonSizes.reduce((a, b) => a + b, 0) / skeletonSizes.length) },
    problems,
    embedder: embedder.name,
  };
  mkdirSync(path.dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify({ report, skeletons: index.map((entry) => JSON.parse(entry.skeletonText)) }, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));

  const queryIndex = process.argv.indexOf('--query');
  if (queryIndex !== -1 && process.argv[queryIndex + 1]) {
    const query = process.argv[queryIndex + 1];
    const { hits, tokens } = await phaseA(query, index, embedder);
    console.log(`\nPhase A for "${query}" (${tokens} skeleton tokens):`);
    for (const hit of hits) console.log(`  ${hit.entry.skeleton.id}  similarity ${hit.similarity.toFixed(3)}  score ${hit.score.toFixed(3)}`);
  }
  if (problems.length > 0 || uncovered.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
