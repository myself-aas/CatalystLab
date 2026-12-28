// @vitest-environment node
import { describe, expect, it } from 'vitest';
import generations from '../fixtures/generations.json';
import { capture, type GenerationRecord } from '../../library/capture';
import { insertArtifact, type LibraryStore } from '../../library/promote';
import { type ScrubbedArtifact, type SealedArtifact } from '../../library/scrub';

const recordStore = () => {
  const inserted: SealedArtifact[] = [];
  const store: LibraryStore = { insert: async (artifact) => { inserted.push(artifact); } };
  return { inserted, store };
};

describe('capture on synthetic generations', () => {
  for (const item of generations.generations) {
    it(item.name, () => {
      const result = capture(item.record as GenerationRecord);
      expect(result.sealed.map((a) => a.id)).toEqual(item.expectSealed);
      expect(result.refused.map((r) => r.sourceId)).toEqual(item.expectRefused);
    });
  }

  it('the refusal reason names the field and check, never the tenant text', () => {
    const copy = generations.generations[2].record as GenerationRecord;
    const result = capture(copy);
    const reasons = result.refused.map((r) => r.reason).join(' ');
    expect(reasons).toMatch(/refusing to promote/);
    for (const word of ['lumen', 'works']) expect(reasons.toLowerCase()).not.toContain(word);
  });

  it('every sealed artifact can be written, and the library receives exactly the sealed set', async () => {
    const { inserted, store } = recordStore();
    for (const item of generations.generations) {
      for (const artifact of capture(item.record as GenerationRecord).sealed) await insertArtifact(artifact, store);
    }
    const expected = generations.generations.reduce((n, item) => n + item.expectSealed.length, 0);
    expect(inserted).toHaveLength(expected);
  });
});

describe('the library write accepts only sealed artifacts', () => {
  it('refuses a plain object cast to the sealed type (runtime check for untyped callers)', async () => {
    const { inserted, store } = recordStore();
    const forged = { id: 'section.x', kind: 'section', tags: [], tree: 'section', classes: [], tokensUsed: [], props: {}, loc: 1, weightKb: 1, variantOf: null, body: '' } as unknown as SealedArtifact;
    await expect(insertArtifact(forged, store)).rejects.toThrow(/not sealed/);
    expect(inserted).toHaveLength(0);
  });

  it('an unscrubbed artifact does not compile as an insert (type-level)', () => {
    // Annotated, so only the missing brand makes this fail to compile (not a widened literal type).
    const plain: ScrubbedArtifact = { id: 'section.x', kind: 'section', tags: [], tree: 'section', classes: [], tokensUsed: [], props: {}, loc: 1, weightKb: 1, variantOf: null, body: '' };
    const { store } = recordStore();
    // @ts-expect-error an unbranded ScrubbedArtifact literal cannot be inserted; only scrubArtifact issues the seal
    const attempt = () => insertArtifact(plain, store);
    void attempt;
  });
});
