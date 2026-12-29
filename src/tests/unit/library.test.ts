// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cosine, hashingEmbedder, packVector, unpackVector } from '../../library/embed';
import { type ArtifactSource, renderSkeleton, skeletonFor, skeletonTokens } from '../../library/indexer';
import { BODY_TOKEN_BUDGET, FULL_INDEX_CEILING_TOKENS, PHASE_A_LIMIT, SKELETON_TOKEN_BUDGET, buildIndex, contextPlan, lighthouseFactor, phaseA, phaseB, rankScore } from '../../library/retrieve';
import { estimateTokens } from '../../library/tokens';

const embedder = hashingEmbedder(256);

function source(overrides: Partial<ArtifactSource> & { id: string }): ArtifactSource {
  return {
    kind: 'section',
    tags: [],
    tree: 'stack > [h1, p]',
    classes: [`${overrides.id.replace(/\./g, '-')}`],
    tokensUsed: ['--space-section'],
    props: {},
    loc: 40,
    weightKb: 1.2,
    variantOf: null,
    body: `<section class="${overrides.id}"><h1>Body of ${overrides.id}</h1></section>`,
    ...overrides,
  };
}

// Hand-authored test corpus. It is not the Phase 11 template library.
const CORPUS: ArtifactSource[] = [
  source({ id: 'section.hero.photo', tags: ['hero', 'photographer', 'portfolio', 'photo', 'split', 'image-right', 'cta'], tree: 'stack > [eyebrow, h1, p, button] | media' }),
  source({ id: 'section.gallery.masonry', tags: ['gallery', 'photographer', 'portfolio', 'photo', 'grid', 'masonry'], tree: 'grid > [figure*]' }),
  source({ id: 'section.about.photographer', tags: ['about', 'photographer', 'portfolio', 'bio', 'portrait'], tree: 'split > [img, stack > [h2, p]]' }),
  source({ id: 'section.pricing.saas', tags: ['pricing', 'saas', 'tiers', 'subscription'], tree: 'grid > [card*]' }),
  source({ id: 'section.menu.restaurant', tags: ['menu', 'restaurant', 'dishes', 'prices'], tree: 'stack > [group*]' }),
  source({ id: 'section.faq.accordion', tags: ['faq', 'questions', 'accordion'], tree: 'stack > [details*]' }),
  source({ id: 'section.contact.form', tags: ['contact', 'form', 'email', 'message'], tree: 'stack > [h2, form]' }),
  source({ id: 'section.footer.simple', tags: ['footer', 'links', 'legal'], tree: 'row > [nav, p]' }),
  source({ id: 'section.testimonial.quote', tags: ['testimonial', 'quote', 'review', 'client'], tree: 'stack > [blockquote, cite]' }),
  source({ id: 'section.stats.counter', tags: ['stats', 'numbers', 'counter'], tree: 'row > [stat*]' }),
];

describe('skeleton projection', async () => {
  it('keeps the plan fields and drops the body, usage and lighthouse', async () => {
    const skeleton = skeletonFor({ ...CORPUS[0], usageCount: 9, lighthouse: 92 });
    expect(Object.keys(skeleton).sort()).toEqual(['classes', 'id', 'kind', 'loc', 'props', 'tags', 'tokensUsed', 'tree', 'variantOf', 'weightKb']);
    expect(renderSkeleton(skeleton)).not.toContain('Body of');
    expect(renderSkeleton(skeleton)).not.toContain('"usageCount"');
  });

  it('normalizes tag case and order so the same artifact always produces the same signature', async () => {
    const a = skeletonFor(source({ id: 'section.x', tags: ['B', 'a'] }));
    const b = skeletonFor(source({ id: 'section.x', tags: ['a', 'b'] }));
    expect(renderSkeleton(a)).toBe(renderSkeleton(b));
  });

  it('rejects malformed ids, unknown kinds, bad lighthouse and bad weights at index time', async () => {
    expect(() => skeletonFor(source({ id: 'Section Hero' }))).toThrow(/lowercase/);
    expect(() => skeletonFor({ ...source({ id: 'section.a' }), kind: 'widget' as never })).toThrow(/unknown kind/);
    expect(() => skeletonFor({ ...source({ id: 'section.a' }), lighthouse: 101 })).toThrow(/lighthouse/);
    expect(() => skeletonFor({ ...source({ id: 'section.a' }), weightKb: -1 })).toThrow(/weightKb/);
  });

  it('measures the skeleton cost against the ~120-token target (estimator: 4 characters per token)', async () => {
    const sizes = CORPUS.map((item) => skeletonTokens(skeletonFor(item)));
    const mean = sizes.reduce((sum, value) => sum + value, 0) / sizes.length;
    // The plan's target is about 120 tokens. This asserts the corpus stays in a sane band, not an exact figure.
    expect(mean).toBeGreaterThan(40);
    expect(Math.max(...sizes)).toBeLessThan(200);
  });
});

describe('ranking', async () => {
  it('does not zero an artifact that has never been used', async () => {
    expect(rankScore(0.8, 0, null)).toBeGreaterThan(0);
    expect(rankScore(0.8, 0, null)).toBe(rankScore(0.8, 1, null));
  });

  it('prefers a proven artifact over a merely similar one, and scales lighthouse linearly', async () => {
    expect(rankScore(0.7, 50, null)).toBeGreaterThan(rankScore(0.7, 1, null));
    expect(lighthouseFactor(null)).toBe(1);
    expect(lighthouseFactor(0)).toBe(0.5);
    expect(lighthouseFactor(100)).toBe(1);
  });

  it('never makes an inactive artifact retrievable', async () => {
    const index = await buildIndex([...CORPUS, source({ id: 'section.hero.dormant', tags: ['photographer', 'portfolio', 'hero'], status: 'dormant' })], embedder);
    expect(index.some((entry) => entry.skeleton.id === 'section.hero.dormant')).toBe(false);
  });

  it('rejects duplicate ids', async () => {
    await expect(buildIndex([CORPUS[0], CORPUS[0]], embedder)).rejects.toThrow(/Duplicate/);
  });
});

describe('two-phase retrieval', async () => {
  const index = await buildIndex(CORPUS, embedder);

  it('returns nothing rather than padding with zero-score sections when the query has no signal', async () => {
    // A query with no word tokens embeds to the zero vector, so every score is zero. (A nonsense word does not
    // qualify: hashed buckets can collide with real tags and give a small non-zero similarity.)
    const { hits, tokens } = await phaseA('!!! ???', index, embedder);
    expect(hits).toEqual([]);
    expect(tokens).toBe(0);
  });

  it('caps phase A at eight skeletons and at the skeleton token budget', async () => {
    const many = await buildIndex(Array.from({ length: 30 }, (_, i) => source({ id: `section.item${i}`, tags: ['photographer', 'portfolio'] })), embedder);
    const { hits, tokens } = await phaseA('portfolio for a photographer', many, embedder);
    expect(hits.length).toBeLessThanOrEqual(PHASE_A_LIMIT);
    expect(tokens).toBeLessThanOrEqual(SKELETON_TOKEN_BUDGET);
  });

  it('stops at the skeleton budget rather than skipping ahead to a smaller entry', async () => {
    const big = Array.from({ length: 8 }, (_, i) => source({ id: `section.big${i}`, tags: ['photographer', 'portfolio'], tree: 'x'.repeat(400) }));
    const idx = await buildIndex(big, embedder);
    const { hits, tokens } = await phaseA('photographer portfolio', idx, embedder);
    expect(tokens).toBeLessThanOrEqual(SKELETON_TOKEN_BUDGET);
    expect(hits.length).toBeLessThan(8);
  });

  it('serves bodies only for 1–4 targets that phase A returned', async () => {
    const { hits } = await phaseA('portfolio for a photographer', index, embedder);
    const targets = hits.slice(0, 2).map((hit) => hit.entry.skeleton.id);
    const result = phaseB(targets, index, hits);
    expect(result.bodies.map((body) => body.id)).toEqual(targets);
    expect(() => phaseB([], index, hits)).toThrow(/1–4/);
    expect(() => phaseB(['a', 'b', 'c', 'd', 'e'], index, hits)).toThrow(/1–4/);
    expect(() => phaseB(['section.stats.counter'], index, hits.slice(0, 2))).toThrow(/not returned by phase A/);
  });

  it('refuses a body request over the body budget instead of truncating', async () => {
    const heavy = await buildIndex([source({ id: 'section.heavy', tags: ['photographer'], body: 'x'.repeat(BODY_TOKEN_BUDGET * 4 + 40) })], embedder);
    const { hits } = await phaseA('photographer', heavy, embedder);
    expect(() => phaseB(['section.heavy'], heavy, hits)).toThrow(/budget/);
  });

  it('measures the worst-case retrieval cost against the 3,500-token ceiling', async () => {
    const { hits, tokens: skeletonCost } = await phaseA('portfolio for a photographer', index, embedder);
    const targets = hits.slice(0, 4).map((hit) => hit.entry.skeleton.id);
    const bodyCost = phaseB(targets, index, hits).tokens;
    expect(skeletonCost + bodyCost).toBeLessThanOrEqual(3500);
  });
});

describe('embeddings', async () => {
  it('round-trips a vector through the BLOB format without loss', async () => {
    const vector = await embedder.embed('portfolio photographer gallery');
    const back = unpackVector(packVector(vector), embedder.dimensions);
    expect(Array.from(back)).toEqual(Array.from(vector));
  });

  it('rejects a stored BLOB of the wrong size', async () => {
    expect(() => unpackVector(new Uint8Array(12), embedder.dimensions)).toThrow(/expected/);
  });

  it('rejects cosine across mismatched dimensions', async () => {
    expect(() => cosine(new Float32Array(8), new Float32Array(16))).toThrow(/mismatch/);
  });

  it('is deterministic and scores identical text as 1', async () => {
    const a = await embedder.embed('hero split photographer');
    expect(cosine(a, await embedder.embed('hero split photographer'))).toBeCloseTo(1, 5);
  });

  it('estimates tokens at four characters each, rounded up', async () => {
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
  });
});

describe('context planner (full read below the ceiling, retrieval above it)', async () => {
  const base = {
    tags: ['t'], tree: 'x', classes: [], tokensUsed: [], props: {}, loc: 1, weightKb: 0.1, variantOf: null,
    kind: 'section' as const,
  };
  const make = (count: number, bodyChars: number) =>
    Array.from({ length: count }, (_, i) => ({ ...base, id: `section.s${i}`, body: 'x'.repeat(bodyChars) }));

  it('reads the full index when it fits the ceiling', async () => {
    const index = await buildIndex(make(5, 10), hashingEmbedder(64));
    const plan = contextPlan(index);
    expect(plan.mode).toBe('full');
    expect(plan.indexTokens).toBe(index.reduce((sum, entry) => sum + entry.skeletonTokens, 0));
  });

  it('switches to retrieval when the full index exceeds the ceiling', async () => {
    const index = await buildIndex(make(400, 10), hashingEmbedder(64));
    expect(index.reduce((sum, entry) => sum + entry.skeletonTokens, 0)).toBeGreaterThan(FULL_INDEX_CEILING_TOKENS);
    expect(contextPlan(index).mode).toBe('retrieve');
  });
});
