// @vitest-environment node
import { describe, expect, it } from 'vitest';
import corpus from '../fixtures/scrub-corpus.json';
import { DETECTORS, assertClean, isScrubbed, scrubArtifact, type ScrubbedArtifact } from '../../library/scrub';
import { NotScrubbed, promote, type LibraryStore } from '../../library/promote';
import type { ArtifactSource } from '../../library/indexer';

const source = (over: Partial<ArtifactSource>): ArtifactSource => ({
  id: 'section.hero', kind: 'section', tags: [], tree: 'section>div>h2', classes: ['hero'], tokensUsed: ['--space-4'],
  props: {}, loc: 10, weightKb: 1, variantOf: null, body: '', ...over,
});
const serialise = (value: unknown) => JSON.stringify(value).toLowerCase();

describe('scrubber: hostile corpus', () => {
  for (const item of corpus.cases) {
    it(`${item.name}: ${item.expect}`, () => {
      const result = scrubArtifact(item.source as ArtifactSource, { tenantStrings: item.tenantStrings });
      if (item.expect === 'refused') {
        expect(result.ok).toBe(false);
        return;
      }
      expect(result.ok, JSON.stringify(result.ok ? null : result.violations)).toBe(true);
      if (!result.ok) return;
      const out = serialise(result.artifact);
      for (const word of item.absent) expect(out, `leaked "${word}"`).not.toContain(word.toLowerCase());
      for (const word of item.keep) expect(out, `lost "${word}"`).toContain(word.toLowerCase());
      expect(isScrubbed(result.artifact)).toBe(true);
    });
  }
});

describe('scrubber: the second pass catches what the first pass misses', () => {
  const clean = (over: Partial<ScrubbedArtifact>): ScrubbedArtifact => ({
    id: 'section.hero', kind: 'section', tags: [], tree: 'section>div', classes: ['hero'], tokensUsed: ['--space-4'],
    props: {}, loc: 1, weightKb: 1, variantOf: null, body: '<section class="hero"></section>', ...over,
  });
  const ctx = { tenantStrings: ['Acme'] };

  it('reports a leaked email, URL, phone and colour, by check name', () => {
    expect(assertClean(clean({ props: { contact: 'sarah@acme-corp.com' } }), ctx).map((v) => v.check)).toContain('email');
    expect(assertClean(clean({ body: '<a class="x">https://acme-corp.com/x</a>' }), ctx).map((v) => v.check)).toContain('url');
    expect(assertClean(clean({ body: '<p class="x">+880 1712-345678</p>' }), ctx).map((v) => v.check)).toContain('phone');
    expect(assertClean(clean({ body: corpus.colourBody }), ctx).map((v) => v.check)).toContain('colour-literal');
  });

  it('reports copy text nodes and disallowed attributes in markup', () => {
    expect(assertClean(clean({ body: '<h1 class="x">Hello</h1>' }), ctx).map((v) => v.check)).toContain('text-node');
    expect(assertClean(clean({ body: '<a class="x" href="/x">y</a>' }), ctx).map((v) => v.check)).toContain('attribute');
  });

  it('never echoes the matched text in a violation', () => {
    const violations = assertClean(clean({ props: { contact: 'sarah@acme-corp.com' } }), ctx);
    expect(JSON.stringify(violations)).not.toContain('sarah');
  });

  it('every detector has a fixture that it fires on', () => {
    const fixtures: Record<string, string> = corpus.detectorFixtures;
    for (const detector of DETECTORS) expect(detector.find(fixtures[detector.name] ?? ''), detector.name).not.toHaveLength(0);
  });
});

describe('promotion path', () => {
  const store = (): LibraryStore & { inserted: ScrubbedArtifact[] } => {
    const inserted: ScrubbedArtifact[] = [];
    return { inserted, insert: async (artifact) => { inserted.push(artifact); } };
  };

  it('inserts a scrubbed artifact', async () => {
    const result = scrubArtifact(source({ body: '<section class="hero"></section>' }), { tenantStrings: [] });
    if (!result.ok) throw new Error('fixture should scrub');
    const library = store();
    expect(await promote(result.artifact, library, { tenantStrings: [] })).toBe('inserted');
    expect(library.inserted).toHaveLength(1);
  });

  it('refuses anything that did not come through the scrubber, including a copy of a scrubbed artifact', async () => {
    const library = store();
    const raw = source({ body: '<h1>Acme Corp</h1>' });
    await expect(promote(raw, library, { tenantStrings: [] })).rejects.toBeInstanceOf(NotScrubbed);
    const result = scrubArtifact(source({ body: '<section class="hero"></section>' }), { tenantStrings: [] });
    if (!result.ok) throw new Error('fixture should scrub');
    await expect(promote({ ...result.artifact }, library, { tenantStrings: [] })).rejects.toBeInstanceOf(NotScrubbed);
    expect(library.inserted).toHaveLength(0);
  });

  it('re-checks at the boundary: a scrubbed artifact altered afterwards is refused', async () => {
    const result = scrubArtifact(source({ body: '<section class="hero"></section>' }), { tenantStrings: [] });
    if (!result.ok) throw new Error('fixture should scrub');
    const library = store();
    result.artifact.body = '<p class="x">sarah@acme-corp.com</p>';
    await expect(promote(result.artifact, library, { tenantStrings: [] })).rejects.toThrow(/refusing to promote/);
    expect(library.inserted).toHaveLength(0);
  });
});
