// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileTokenPatch } from '../../design/compile';
import { categoryFromCapabilities } from '../../generate/category';
import { LIST_SCHEMAS, NON_MODEL_PLACEHOLDERS, SLOT_SCHEMAS } from '../../generate/slots';
import { readTemplate, templateIds } from '../helpers/templates';

const TEMPLATES = templateIds().map(readTemplate);
const compiledOwned = new Set(
  [...compileTokenPatch({ preset: 'minimal', color: {}, type: {} }).css.matchAll(/(--[a-z0-9-]+):/g)].map((match) => match[1]),
);

function placeholdersOf(html: string): string[] {
  return [...html.matchAll(/\{\{#each ([A-Za-z]+)\}\}|\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g)].map((match) => match[2]).filter(Boolean);
}

describe.each(TEMPLATES.map((template) => [template.id, template] as const))('template consistency: %s', (_id, template) => {
  const { manifest } = template;

  it('has a category that is derived from its capabilities', () => {
    expect(manifest.category).toBe(categoryFromCapabilities(manifest.capabilities));
  });

  it('renders an endpoint exactly when it declares needsApi', () => {
    const endpoints = [...manifest.sections, ...manifest.optionalSections].filter((id) => template.sectionHtml[id]?.includes('{{endpoint}}'));
    if (manifest.capabilities.needsApi === true) {
      expect(endpoints.length).toBeGreaterThan(0);
      for (const id of endpoints) expect(template.sectionHtml[id]).toMatch(/data-form="[a-z][a-z0-9-]{0,31}"/);
    } else {
      expect(endpoints).toEqual([]);
    }
  });

  it('lists every manifest section in the index, with a file on disk', () => {
    for (const id of [...manifest.sections, ...manifest.optionalSections]) {
      expect(template.index[id], id).toBeDefined();
      expect(template.sectionHtml[id], id).toBeDefined();
    }
  });

  it('names wireframe components that are real manifest sections', () => {
    const wireframe = JSON.parse(readFileSafe(`${template.id}/wireframe.json`));
    for (const child of wireframe.children) {
      expect(manifest.sections, child.component).toContain(`section.${child.component}`);
    }
  });

  it('covers every placeholder with a slot schema, a non-model placeholder, or a list field', () => {
    const covered = new Set([
      ...Object.keys(SLOT_SCHEMAS[template.id] ?? {}),
      ...(NON_MODEL_PLACEHOLDERS[template.id] ?? []),
      ...Object.values(LIST_SCHEMAS[template.id] ?? {}).flatMap((list) => Object.keys(list.fields)),
    ]);
    for (const id of [...manifest.sections, ...manifest.optionalSections]) {
      for (const name of placeholdersOf(template.sectionHtml[id] ?? '')) {
        expect(covered.has(name), `${id} uses {{${name}}}`).toBe(true);
      }
    }
  });

  it('defines every layout token its sections use, either in the template or the compiler', () => {
    const defined = new Set([...Object.keys(template.base), ...compiledOwned]);
    for (const id of manifest.sections) {
      for (const match of (template.sectionHtml[id] ?? '').matchAll(/var\((--[a-z0-9-]+)\)/g)) {
        expect(defined.has(match[1]), `${id} uses ${match[1]}`).toBe(true);
      }
    }
  });

  it('overrides only names the compiler owns, so using base layout tokens loses nothing', () => {
    for (const [variant, overrides] of Object.entries(template.variants)) {
      for (const name of Object.keys(overrides)) expect(compiledOwned.has(name), `${variant} overrides ${name}`).toBe(true);
    }
  });
});

function readFileSafe(relative: string): string {
  return readFileSync(path.join(__dirname, '../../../templates', relative), 'utf8');
}
