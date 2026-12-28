// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NotScrubbed, promote } from '../../library/promote';
import * as scrub from '../../library/scrub';
import type { ArtifactSource } from '../../library/indexer';

vi.mock('../../library/scrub', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../library/scrub')>();
  return { ...actual, scrubArtifact: vi.fn(actual.scrubArtifact) };
});

const source = (over: Partial<ArtifactSource> = {}): ArtifactSource => ({
  id: 'section.hero', kind: 'section', tags: [], tree: 'section>div>h2', classes: ['hero'], tokensUsed: ['--space-4'],
  props: {}, loc: 10, weightKb: 1, variantOf: null, body: '<section class="hero"></section>', ...over,
});

describe('promote: boundary re-check', () => {
  it('refuses when scrubArtifact returned a tenant string (stubbed first pass)', () => {
    const dirty = { ...source(), body: 'Acme Corp — book a demo' } as unknown as scrub.SealedArtifact;
    vi.mocked(scrub.scrubArtifact).mockReturnValueOnce({ ok: true, artifact: dirty });
    expect(() => promote(source(), { tenantStrings: ['Acme Corp'] })).toThrow(NotScrubbed);
  });

  it('refuses a source whose id carries a tenant string (real scrubber)', () => {
    expect(() => promote(source({ id: 'acme-corp.hero' }), { tenantStrings: ['Acme Corp'] })).toThrow(NotScrubbed);
  });

  it('returns a sealed artifact for a clean source', () => {
    const artifact = promote(source(), { tenantStrings: ['Acme Corp'] });
    expect(scrub.isScrubbed(artifact)).toBe(true);
  });
});
