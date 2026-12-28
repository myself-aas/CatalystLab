// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compose, type ComposableManifest } from '../../generate/compose';
import { type TokenPatch } from '../../design/patch';

const manifest: ComposableManifest = { id: 'test.v1', sections: ['hero', 'footer'], optionalSections: ['pricing', 'faq'] };
const patch: TokenPatch = { preset: 'minimal', color: {}, type: {} };

describe('stage 4: compose', () => {
  it('uses the required sections in manifest order by default', () => {
    const result = compose(manifest, patch);
    expect(result).toMatchObject({ ok: true, sections: ['hero', 'footer'] });
  });

  it('enables an optional section and appends it after the required ones', () => {
    const result = compose(manifest, patch, { enableOptional: ['faq'] });
    expect(result).toMatchObject({ ok: true, sections: ['hero', 'footer', 'faq'] });
  });

  it('refuses an optional section the template does not declare', () => {
    expect(compose(manifest, patch, { enableOptional: ['testimonials'] })).toMatchObject({ ok: false, reason: expect.stringContaining('not an optional section') });
  });

  it('accepts a reorder that is a permutation of the sections', () => {
    expect(compose(manifest, patch, { order: ['footer', 'hero'] })).toMatchObject({ ok: true, sections: ['footer', 'hero'] });
  });

  it('refuses an order that drops a required section', () => {
    expect(compose(manifest, patch, { order: ['hero'] })).toMatchObject({ ok: false });
  });

  it('refuses an order that adds a section the template does not enable', () => {
    expect(compose(manifest, patch, { order: ['hero', 'footer', 'pricing'] })).toMatchObject({ ok: false });
  });

  it('refuses an order that repeats a section', () => {
    expect(compose(manifest, patch, { order: ['hero', 'hero'] })).toMatchObject({ ok: false });
  });

  it('applies the patch by compiling it, so the result carries the tokens', () => {
    const result = compose(manifest, patch);
    expect(result.ok && result.tokens.css).toContain(':root');
  });
});
