/**
 * Generates src/templates/registry.generated.json from templates/. Workers cannot read disk, so every template's files are
 * inlined as data. It is JSON, not TypeScript: palettes carry hex values, and the colour ratchet (check:colors) blocks hex
 * literals in .ts files. JSON imports bundle with no loader configuration.
 *
 *   tsx scripts/build-registry.ts          write the registry (refuses invalid templates)
 *   tsx scripts/build-registry.ts --check  fail if the committed registry is stale or a template is invalid
 *
 * The build runs --check, so an invalid template or a stale registry cannot be bundled.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTemplate, type TemplateSource } from '../src/templates/check';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATES = path.join(ROOT, 'templates');
const OUT = path.join(ROOT, 'src/templates/registry.generated.json');

function readJson(file: string): any {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function loadSources(): TemplateSource[] {
  if (!existsSync(TEMPLATES)) return [];
  return readdirSync(TEMPLATES).sort().map((id) => {
    const dir = path.join(TEMPLATES, id);
    const manifest = readJson(path.join(dir, 'manifest.json'));
    const tokens = readJson(path.join(dir, 'tokens.json'));
    const index = readJson(path.join(dir, 'sections/index.json'));
    const sectionHtml: Record<string, string> = {};
    for (const section of [...manifest.sections, ...manifest.optionalSections] as string[]) {
      if (index[section]) sectionHtml[section] = readFileSync(path.join(dir, 'sections', index[section].file), 'utf8');
    }
    return { id, manifest, index, base: tokens.base, variants: tokens.variants, sectionHtml, wireframe: readJson(path.join(dir, 'wireframe.json')) };
  });
}

export function render(sources: TemplateSource[]): string {
  return `${JSON.stringify({ generatedBy: 'scripts/build-registry.ts', note: 'Do not edit: run npm run registry:build', templates: sources }, null, 2)}\n`;
}

function main(): void {
  const check = process.argv.includes('--check');
  const sources = loadSources();
  const problems = sources.flatMap((source) => checkTemplate(source).map((problem) => `${source.id}: ${problem}`));
  if (problems.length > 0) {
    console.error(`Invalid template(s); refusing to build the registry:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  const generated = render(sources);
  if (check) {
    const committed = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
    if (committed !== generated) {
      console.error(`${path.relative(ROOT, OUT)} is stale. Run \`npm run registry:build\` and commit the result.`);
      process.exit(1);
    }
    console.log(`registry: ${sources.length} template(s), up to date`);
    return;
  }
  writeFileSync(OUT, generated);
  console.log(`registry: wrote ${sources.length} template(s) to ${path.relative(ROOT, OUT)}`);
}

main();
