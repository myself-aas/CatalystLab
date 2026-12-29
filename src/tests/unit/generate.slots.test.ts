// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NON_MODEL_PLACEHOLDERS, SLOT_SCHEMAS, limitsFor, slotProblem } from '../../generate/slots';
import { MANIFESTS } from '../../generate/select';
import { categoryFromCapabilities } from '../../generate/category';

const placeholdersIn = (templateId: string): Set<string> => {
  const dir = join(process.cwd(), 'templates', templateId.replace(/\.v1$/, '.v1'), 'sections');
  const names = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
    for (const match of readFileSync(join(dir, file), 'utf8').matchAll(/\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g)) names.add(match[1]);
  }
  return names;
};

describe('slot schemas cover every template placeholder', () => {
  for (const templateId of Object.keys(MANIFESTS)) {
    it(`${templateId}: every placeholder is a schema slot or a named non-model placeholder`, () => {
      const schema = new Set(Object.keys(SLOT_SCHEMAS[templateId] ?? {}));
      const nonModel = new Set(NON_MODEL_PLACEHOLDERS[templateId] ?? []);
      const uncovered = [...placeholdersIn(templateId)].filter((name) => !schema.has(name) && !nonModel.has(name));
      expect(uncovered, `placeholders with no schema`).toEqual([]);
    });

    it(`${templateId}: no schema slot is also listed as non-model, and every schema entry is well formed`, () => {
      const schema = SLOT_SCHEMAS[templateId] ?? {};
      for (const [name, entry] of Object.entries(schema)) {
        expect(NON_MODEL_PLACEHOLDERS[templateId] ?? []).not.toContain(name);
        expect(limitsFor(entry).maxWords).toBeGreaterThan(0);
      }
    });
  }
});

describe('slot kind assertions', () => {
  const headline = { kind: 'headline' as const };
  const paragraph = { kind: 'paragraph' as const };

  it('a headline is refused above its word limit', () => {
    expect(slotProblem(headline, Array.from({ length: 13 }, () => 'a').join(' '))).toMatch(/13 words/);
  });

  it('a headline is accepted at its limit', () => {
    expect(slotProblem(headline, Array.from({ length: 12 }, () => 'a').join(' '))).toBeNull();
  });

  it('a paragraph must end a sentence', () => {
    expect(slotProblem(paragraph, 'A paragraph with no ending')).toMatch(/does not end a sentence/);
    expect(slotProblem(paragraph, 'A paragraph with an ending.')).toBeNull();
  });

  it('a headline must not end with a full stop', () => {
    expect(slotProblem(headline, 'A headline.')).toMatch(/full stop/);
  });

  it('a per-slot maxWords override applies', () => {
    expect(slotProblem({ kind: 'paragraph', maxWords: 3 }, 'One two three four.')).toMatch(/4 words/);
  });

  it('rejects a line break, markup, and an empty value', () => {
    expect(slotProblem(headline, 'two\nlines')).toMatch(/more than one line/);
    expect(slotProblem(headline, 'a & b')).toMatch(/markup/);
    expect(slotProblem(headline, '   ')).toMatch(/empty/);
  });

  it('a non-string value is refused', () => {
    expect(slotProblem(headline, 42)).toMatch(/not text/);
  });
});

describe('category is derived from capabilities', () => {
  it('every manifest category equals the category its capabilities imply', () => {
    for (const manifest of Object.values(MANIFESTS)) {
      expect(categoryFromCapabilities(manifest.capabilities), manifest.id).toBe(manifest.category);
    }
  });

  it.each([
    [{ needsDb: true, needsAuth: true }, 'data_app'],
    [{ needsAuth: true }, 'gated'],
    [{ cacheTtl: 300 }, 'integration'],
    [{ spa: true }, 'spa'],
    [{ needsApi: true }, 'static_form'],
    [{}, 'static'],
  ] as const)('%j -> %s', (caps, category) => {
    expect(categoryFromCapabilities({ ...caps })).toBe(category);
  });
});
