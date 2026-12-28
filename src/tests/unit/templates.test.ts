// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashingEmbedder } from '../../library/embed';
import { buildIndex, phaseA, phaseB } from '../../library/retrieve';
import { loadTemplates, resolveTokens, type LoadedTemplate, type TemplateFs } from '../../library/templates';

const ROOT = path.resolve('templates');
const fsAdapter: TemplateFs = {
  list: (dir) => readdirSync(dir).filter((name) => statSync(path.join(dir, name)).isDirectory()).sort().map((name) => path.join(dir, name)),
  read: (file) => readFileSync(file, 'utf8'),
};
const templates: LoadedTemplate[] = loadTemplates(ROOT, fsAdapter);

/** WCAG relative luminance and contrast ratio for #rrggbb colors. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('static templates (Phase 11 minimum: three templates)', () => {
  it('ships exactly the three planned templates, each named after its directory', () => {
    expect(templates.map((template) => template.manifest.id)).toEqual(['static.blog.v1', 'static.landing.v1', 'static.portfolio.v1']);
  });

  it('gives every template at least three variants, each defined in tokens.json', () => {
    for (const template of templates) {
      expect(template.manifest.variants.length).toBeGreaterThanOrEqual(3);
      for (const variant of template.manifest.variants) expect(() => resolveTokens(template.tokens, variant)).not.toThrow();
    }
  });

  it('covers 100% of manifest sections with a skeleton-ready source', () => {
    for (const template of templates) {
      expect(template.sources.map((source) => source.id)).toEqual(template.manifest.sections);
    }
  });

  it('defines every token a section uses, in every variant (no dangling var())', () => {
    for (const template of templates) for (const variant of template.manifest.variants) {
      const tokens = resolveTokens(template.tokens, variant);
      for (const source of template.sources) for (const token of source.tokensUsed) expect(tokens, `${source.id} ${variant}`).toHaveProperty(token);
    }
  });

  it('meets the declared WCAG AA contrast minimum for body text and button text in every variant', () => {
    for (const template of templates) for (const variant of template.manifest.variants) {
      const tokens = resolveTokens(template.tokens, variant);
      const min = template.manifest.a11y.contrastMin;
      expect(contrast(tokens['--color-text'], tokens['--color-bg']), `${template.manifest.id} ${variant} text`).toBeGreaterThanOrEqual(min);
      expect(contrast(tokens['--color-bg'], tokens['--color-brand']), `${template.manifest.id} ${variant} button`).toBeGreaterThanOrEqual(min);
    }
  });

  it('derives classes and tokens from the markup, not from hand-typed metadata', () => {
    const hero = templates.flatMap((template) => template.sources).find((source) => source.id === 'section.hero.split');
    expect(hero?.classes).toEqual(expect.arrayContaining(['hero', 'hero--split', 'hero__headline', 'button']));
    expect(hero?.tokensUsed).toEqual(expect.arrayContaining(['--color-brand', '--space-section']));
  });
});

describe('retrieval over the real templates', () => {
  const sources = templates.flatMap((template) => template.sources);
  const embedder = hashingEmbedder(256);
  const index = buildIndex(sources, embedder);

  it('retrieves portfolio sections for a portfolio query, within the phase A budget (mechanics)', () => {
    const { hits, tokens } = phaseA('portfolio for a photographer', index, embedder);
    const ids = hits.map((hit) => hit.entry.skeleton.id);
    // Hashing embedder: lexical overlap only. Two of the three expected sections must reach the top three.
    const expected = ['section.hero.split', 'section.gallery.grid', 'section.about.portrait'];
    expect(ids.slice(0, 3).filter((id) => expected.includes(id)).length).toBeGreaterThanOrEqual(2);
    expect(tokens).toBeLessThanOrEqual(1000);
  });

  // KNOWN GAP (Phase 8 acceptance is NOT met). A lexical hashing embedder cannot know that a gallery suits a photographer,
  // and it ranks a short footer above gallery.grid. This test passes while the gap exists and fails once it is closed;
  // at that point, delete the `.fails`. It must not be closed by editing tags to match the query.
  it.fails('acceptance: the photographer query returns the hero, gallery and about sections in the top three', () => {
    const { hits } = phaseA('portfolio for a photographer', index, embedder);
    const top3 = hits.slice(0, 3).map((hit) => hit.entry.skeleton.id);
    expect(top3).toEqual(expect.arrayContaining(['section.hero.split', 'section.gallery.grid', 'section.about.portrait']));
  });

  it('measures the worst-case retrieval cost on real bodies against the 3,500-token ceiling', () => {
    const { hits, tokens: skeletonCost } = phaseA('portfolio for a photographer', index, embedder);
    const targets = hits.slice(0, 4).map((hit) => hit.entry.skeleton.id);
    const bodyCost = phaseB(targets, index, hits).tokens;
    expect(skeletonCost + bodyCost).toBeLessThanOrEqual(3500);
  });
});
