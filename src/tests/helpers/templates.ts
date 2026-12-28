import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { type RenderTemplate } from '../../render/render';

export const TEMPLATE_ROOT = path.resolve(__dirname, '../../../templates');

export interface TemplateFiles {
  id: string;
  manifest: Record<string, any>;
  index: Record<string, { file: string }>;
  base: Record<string, string>;
  variants: Record<string, Record<string, string>>;
  sectionHtml: Record<string, string>;
  wireframe: { root?: Record<string, unknown>; children: { id: string; component: string; [key: string]: unknown }[] };
  render: RenderTemplate;
}

export function templateIds(): string[] {
  return readdirSync(TEMPLATE_ROOT).sort();
}

export function readTemplate(id: string): TemplateFiles {
  const dir = path.join(TEMPLATE_ROOT, id);
  const read = (file: string) => readFileSync(path.join(dir, file), 'utf8');
  const manifest = JSON.parse(read('manifest.json'));
  const tokens = JSON.parse(read('tokens.json'));
  const index = JSON.parse(read('sections/index.json'));
  const sectionHtml: Record<string, string> = {};
  for (const id of [...manifest.sections, ...manifest.optionalSections]) {
    if (index[id]) sectionHtml[id] = read(`sections/${index[id].file}`);
  }
  return {
    id,
    manifest,
    index,
    base: tokens.base,
    variants: tokens.variants,
    sectionHtml,
    wireframe: JSON.parse(read('wireframe.json')),
    render: {
      id,
      sections: manifest.sections,
      optionalSections: manifest.optionalSections,
      capabilities: manifest.capabilities,
      cspProfile: manifest.cspProfile,
      layoutTokens: tokens.base,
      sectionHtml,
    },
  };
}
