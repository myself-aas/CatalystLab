// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type GenerationRecord } from '../../library/capture';
import { hashingEmbedder, HASHING_SIMILARITY_THRESHOLD, type Embedder } from '../../library/embed';
import { type ArtifactSource } from '../../library/indexer';
import { embeddingText, ingest, memoryIngestStore } from '../../library/ingest';
import { decide } from '../../library/similarity';

const base = { kind: 'section', tags: ['hero', 'split'], tree: 'stack > [h1, p, a]', classes: ['hero-split'], tokensUsed: ['--space-section', '--color-text'], props: { cta: 'primary' }, loc: 40, weightKb: 1, variantOf: null, body: '<section class="hero-split"></section>' } as const;
const section = (id: string, over: Partial<ArtifactSource> = {}): ArtifactSource => ({ ...base, id, ...over }) as ArtifactSource;
const record = (sections: ArtifactSource[]): GenerationRecord => ({ id: 'gen-1', brief: 'portfolio for a photographer', projectName: 'Ana Studio', subdomain: 'ana', connectorIds: [], sections });

const embedder = hashingEmbedder();
/** The same hashing embedder with a semantic-style threshold. Shows the threshold is the embedder's to set. */
const lenient: Embedder = { ...hashingEmbedder(), similarityThreshold: 0.9 };

const hero = section('hero.split.a');
const copyOfHero = section('hero.split.copy', { body: '<section>different copy, same structure</section>' });
const oneWordChanged = section('hero.split.b', { tags: ['hero', 'split', 'bold'] });
const sameShape = section('hero.split.c', { classes: ['hero-split-two'], props: { cta: 'secondary' } });
const gallery = section('gallery.grid.a', { tags: ['gallery', 'grid'], tree: 'grid > [figure*]', classes: ['gallery-grid'], tokensUsed: ['--space-4'], props: { columns: '3' } });

describe('decide: the merge rule', async () => {
  const vec = async (text: string) => await embedder.embed(text);

  it('merges a candidate at or above the given threshold as a variant of its best match', async () => {
    const library = [{ id: 'hero.split.a', embedding: await vec('hero split headline cta') }];
    expect(decide(await vec('hero split headline cta bold'), library, 0.5)).toMatchObject({ action: 'variant', parentId: 'hero.split.a' });
  });

  it('inserts when nothing in the library reaches the threshold, and when the library is empty', async () => {
    expect(decide(await vec('gallery grid'), [{ id: 'hero.split.a', embedding: await vec('hero split headline cta') }], 0.99)).toEqual({ action: 'insert' });
    expect(decide(await vec('gallery grid'), [], 0.99)).toEqual({ action: 'insert' });
  });

  it('merges exactly at the threshold and not one step above it', async () => {
    const library = [{ id: 'x', embedding: new Float32Array([1, 0]) }];
    expect(decide(new Float32Array([1, 0]), library, 1)).toMatchObject({ action: 'variant', parentId: 'x' });
    expect(decide(new Float32Array([0.6, 0.8]), library, 0.61)).toEqual({ action: 'insert' });
    expect(decide(new Float32Array([0.6, 0.8]), library, 0.6)).toMatchObject({ action: 'variant' });
  });

  it('picks the best match, and breaks an exact tie on the lower id so the result is deterministic', async () => {
    const v = new Float32Array([1, 0]);
    expect(decide(v, [{ id: 'b', embedding: v }, { id: 'a', embedding: v }], 0.9)).toMatchObject({ parentId: 'a' });
    expect(decide(v, [{ id: 'a', embedding: new Float32Array([0.6, 0.8]) }, { id: 'b', embedding: v }], 0.5)).toMatchObject({ parentId: 'b' });
  });

  it('refuses a threshold outside (0, 1], since 0 merges everything and above 1 merges nothing', async () => {
    const probe = await vec('x');
    for (const bad of [0, -0.1, 1.01, Number.NaN]) expect(() => decide(probe, [], bad)).toThrow(/similarity threshold/);
  });
});

describe('the threshold is the embedder\'s', () => {
  it('the hashing embedder declares the near-exact threshold, and nothing in the rule supplies a default', async () => {
    expect(embedder.similarityThreshold).toBe(HASHING_SIMILARITY_THRESHOLD);
    expect(HASHING_SIMILARITY_THRESHOLD).toBe(0.99);
  });

  it('at 0.99 a same-shape but different section is kept as a sibling; at 0.9 the same pair would merge', async () => {
    const strict = memoryIngestStore();
    const strictResult = await ingest(record([hero, sameShape]), { store: strict, embedder });
    expect(strictResult.variants).toEqual([]);

    const loose = memoryIngestStore();
    const looseResult = await ingest(record([hero, sameShape]), { store: loose, embedder: lenient });
    expect(looseResult.variants).toHaveLength(1);
  });
});

describe('ingest: capture with the rule in the write path', async () => {
  it('stores an identical-structure section as a variant of the first, not as a sibling', async () => {
    const store = memoryIngestStore();
    const result = await ingest(record([hero, copyOfHero]), { store, embedder });
    expect(result.inserted).toEqual([{ id: 'hero.split.a', parentId: null }]);
    expect(result.variants).toHaveLength(1);
    expect(result.variants[0]).toMatchObject({ id: 'hero.split.copy', parentId: 'hero.split.a' });
    expect(result.variants[0].similarity).toBeGreaterThanOrEqual(0.99);
    expect(store.rows.map((row) => [row.artifact.id, row.placement.parentId])).toEqual([['hero.split.a', null], ['hero.split.copy', 'hero.split.a']]);
  });

  it('a one-word change is not near-exact at 0.99, so it is kept as a sibling', async () => {
    const result = await ingest(record([hero, oneWordChanged]), { store: memoryIngestStore(), embedder });
    expect(result.variants).toEqual([]);
    expect(result.inserted.map((row) => row.id)).toEqual(['hero.split.a', 'hero.split.b']);
  });

  it('inserts an unrelated section as a new sibling', async () => {
    const result = await ingest(record([hero, gallery]), { store: memoryIngestStore(), embedder });
    expect(result.inserted.map((row) => row.id)).toEqual(['hero.split.a', 'gallery.grid.a']);
    expect(result.variants).toEqual([]);
  });

  it('compares only within a kind, so a near-identical component never merges into a section', async () => {
    const component = section('hero.split.component', { kind: 'component' });
    const result = await ingest(record([hero, component]), { store: memoryIngestStore(), embedder });
    expect(result.variants).toEqual([]);
  });

  it('never compares across embedders: rows written by one model are invisible to another', async () => {
    const store = memoryIngestStore();
    await ingest(record([hero]), { store, embedder });
    const other = { ...hashingEmbedder(64), name: 'other-model' };
    const result = await ingest(record([copyOfHero]), { store, embedder: other });
    expect(result.variants).toEqual([]);
  });

  it('the embedding text leaves out the per-generation id, so identical sections look identical', async () => {
    expect(embeddingText({ ...hero, id: 'hero.split.a.gen1' } as ArtifactSource)).toBe(embeddingText({ ...hero, id: 'hero.split.a.gen2' } as ArtifactSource));
  });

  it('refuses a section that does not scrub and writes nothing for it, so a refused section cannot become a match', async () => {
    const store = memoryIngestStore();
    // Refusal applies to tenant strings in id or variantOf; copy in body is stripped instead.
    const leaky = section('hero.split.leaky', { variantOf: 'ana' });
    const result = await ingest(record([leaky, copyOfHero]), { store, embedder });
    expect(result.refused.map((row) => row.sourceId)).toEqual(['hero.split.leaky']);
    expect(store.rows.map((row) => row.artifact.id)).toEqual(['hero.split.copy']);
  });
});
