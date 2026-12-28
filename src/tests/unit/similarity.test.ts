// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hashingEmbedder } from '../../library/embed';
import { type ArtifactSource } from '../../library/indexer';
import { memoryIngestStore, ingest } from '../../library/ingest';
import { SIMILARITY_MERGE_THRESHOLD, decide } from '../../library/similarity';
import { type GenerationRecord } from '../../library/capture';

const base = { kind: 'section', tags: ['hero', 'split'], tree: 'stack > [h1, p, a]', classes: ['hero-split'], tokensUsed: ['--space-section', '--color-text'], props: { cta: 'primary' }, loc: 40, weightKb: 1, variantOf: null, body: '<section class="hero-split"></section>' } as const;
const section = (id: string, over: Partial<ArtifactSource> = {}): ArtifactSource => ({ ...base, id, ...over }) as ArtifactSource;
const record = (sections: ArtifactSource[]): GenerationRecord => ({ id: 'gen-1', brief: 'portfolio for a photographer', projectName: 'Ana Studio', subdomain: 'ana', connectorIds: [], sections });

const hero = section('hero.split.a');
const oneWordChanged = section('hero.split.b', { tags: ['hero', 'split', 'bold'] });
const gallery = section('gallery.grid.a', { kind: 'section', tags: ['gallery', 'grid'], tree: 'grid > [figure*]', classes: ['gallery-grid'], tokensUsed: ['--space-4'], props: { columns: '3' } });
const embedder = hashingEmbedder();

describe('decide: the merge rule', () => {
  const vec = (text: string) => embedder.embed(text);

  it('merges a candidate at or above the threshold as a variant of its best match', () => {
    const library = [{ id: 'hero.split.a', embedding: vec('hero split headline cta') }];
    const decision = decide(vec('hero split headline cta bold'), library, 0.5);
    expect(decision).toMatchObject({ action: 'variant', parentId: 'hero.split.a' });
  });

  it('inserts when nothing in the library reaches the threshold, and when the library is empty', () => {
    expect(decide(vec('gallery grid'), [{ id: 'hero.split.a', embedding: vec('hero split headline cta') }])).toEqual({ action: 'insert' });
    expect(decide(vec('gallery grid'), [])).toEqual({ action: 'insert' });
  });

  it('merges exactly at the threshold and not one step above it', () => {
    const library = [{ id: 'x', embedding: new Float32Array([1, 0]) }];
    const candidate = new Float32Array([1, 0]);
    expect(decide(candidate, library, 1)).toMatchObject({ action: 'variant', parentId: 'x' });
    expect(decide(new Float32Array([0.6, 0.8]), library, 0.61)).toEqual({ action: 'insert' });
    expect(decide(new Float32Array([0.6, 0.8]), library, 0.6)).toMatchObject({ action: 'variant' });
  });

  it('picks the best match, and breaks an exact tie on the lower id so the result is deterministic', () => {
    const v = new Float32Array([1, 0]);
    const library = [{ id: 'b', embedding: v }, { id: 'a', embedding: v }];
    expect(decide(v, library, 0.9)).toMatchObject({ parentId: 'a' });
    const better = [{ id: 'a', embedding: new Float32Array([0.6, 0.8]) }, { id: 'b', embedding: v }];
    expect(decide(v, better, 0.5)).toMatchObject({ parentId: 'b' });
  });

  it('refuses a threshold outside (0, 1], since 0 merges everything and above 1 merges nothing', () => {
    for (const bad of [0, -0.1, 1.01, Number.NaN]) expect(() => decide(vec('x'), [], bad)).toThrow(/similarity threshold/);
  });

  it('uses the stated starting threshold by default', () => {
    expect(SIMILARITY_MERGE_THRESHOLD).toBe(0.9);
  });
});

describe('ingest: capture with the rule in the write path', () => {
  it('stores a near-duplicate as a variant of the first section, not as a sibling', async () => {
    const store = memoryIngestStore();
    const result = await ingest(record([hero, oneWordChanged]), { store, embedder });
    expect(result.inserted).toEqual([{ id: 'hero.split.a', parentId: null }]);
    expect(result.variants).toHaveLength(1);
    expect(result.variants[0]).toMatchObject({ id: 'hero.split.b', parentId: 'hero.split.a' });
    expect(result.variants[0].similarity).toBeGreaterThanOrEqual(0.9);
    expect(store.rows.map((row) => [row.artifact.id, row.placement.parentId])).toEqual([['hero.split.a', null], ['hero.split.b', 'hero.split.a']]);
  });

  it('inserts an unrelated section as a new sibling', async () => {
    const store = memoryIngestStore();
    const result = await ingest(record([hero, gallery]), { store, embedder });
    expect(result.inserted.map((row) => row.id)).toEqual(['hero.split.a', 'gallery.grid.a']);
    expect(result.variants).toEqual([]);
  });

  it('compares only within a kind, so a near-identical component never merges into a section', async () => {
    const store = memoryIngestStore();
    const component = section('hero.split.component', { kind: 'component' });
    const result = await ingest(record([hero, component]), { store, embedder });
    expect(result.variants).toEqual([]);
    expect(result.inserted.map((row) => row.id)).toEqual(['hero.split.a', 'hero.split.component']);
  });

  it('applies the threshold passed in: a higher threshold keeps the near-duplicate as a sibling', async () => {
    const store = memoryIngestStore();
    const result = await ingest(record([hero, oneWordChanged]), { store, embedder, threshold: 0.99 });
    expect(result.variants).toEqual([]);
    expect(result.inserted.map((row) => row.id)).toEqual(['hero.split.a', 'hero.split.b']);
  });

  it('refuses a section that does not scrub and writes nothing for it, so a refused section cannot become a match', async () => {
    const store = memoryIngestStore();
    // Refusal applies to tenant strings in id or variantOf; copy in body is stripped instead.
    const leaky = section('hero.split.leaky', { variantOf: 'ana' });
    const result = await ingest(record([leaky, oneWordChanged]), { store, embedder });
    expect(result.refused.map((row) => row.sourceId)).toEqual(['hero.split.leaky']);
    expect(store.rows.map((row) => row.artifact.id)).toEqual(['hero.split.b']);
    expect(result.inserted).toEqual([{ id: 'hero.split.b', parentId: null }]);
  });
});
