// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import corpus from '../fixtures/scrub-corpus.json';
import { DETECTORS, assertClean, isScrubbed, scrubArtifact, type ScrubbedArtifact } from '../../library/scrub';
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

describe('scrubArtifact calls the second pass (call-site test)', () => {
  it('refuses when the second pass reports a violation, even if the first pass cleaned the artifact', () => {
    const verify = vi.fn(() => [{ field: 'body', check: 'injected' }]);
    const result = scrubArtifact(source({ body: '<section class="hero"></section>' }), { tenantStrings: [] }, { verify });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
  });

  it('seals only what the second pass accepted', () => {
    const verify = vi.fn(() => []);
    const result = scrubArtifact(source({ body: '<section class="hero"></section>' }), { tenantStrings: [] }, { verify });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(isScrubbed(result.ok ? result.artifact : null)).toBe(true);
  });
});
