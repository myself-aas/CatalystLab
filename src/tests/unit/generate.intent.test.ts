// @vitest-environment node
import { describe, expect, it } from 'vitest';
import cases from '../fixtures/intent-cases.json';
import { parseTokenPatch } from '../../generate/intent';

describe('stage 3: intent validation', () => {
  it('accepts a complete valid patch', () => {
    const result = parseTokenPatch(cases.validPatch, []);
    expect(result).toMatchObject({ ok: true, clamped: [] });
    if (result.ok) expect(result.patch.preset).toBe('editorial');
  });

  it('rejects a brand that is not a 6-digit hex value', () => {
    expect(parseTokenPatch(cases.badBrand, [])).toMatchObject({ ok: false, reason: expect.stringContaining('hex') });
  });

  it('rejects a 3-digit hex value rather than expanding it', () => {
    expect(parseTokenPatch(cases.shortHexRejected, [])).toMatchObject({ ok: false });
  });

  it('rejects a font name that would break out of a CSS declaration', () => {
    expect(parseTokenPatch(cases.cssInjectionFont, [])).toMatchObject({ ok: false, reason: expect.stringContaining('font stack') });
  });

  it('rejects unknown top-level fields', () => {
    expect(parseTokenPatch(cases.unknownTopKey, [])).toMatchObject({ ok: false, reason: 'unknown field "layout"' });
  });

  it('rejects an out-of-enum value', () => {
    expect(parseTokenPatch(cases.outOfEnumRadius, [])).toMatchObject({ ok: false, reason: 'radius is outside its enum' });
  });

  it('rejects unknown colour fields', () => {
    expect(parseTokenPatch(cases.unknownColourField, [])).toMatchObject({ ok: false });
  });

  it('clamps an unknown preset to the nearest preset from the brief, and reports the clamp', () => {
    const result = parseTokenPatch(cases.badPresetClamped, ['a', 'luxury', 'hotel']);
    expect(result).toMatchObject({ ok: true, clamped: ['preset'] });
    if (result.ok) expect(result.patch.preset).toBe('luxury');
  });

  it('rejects a non-object', () => {
    expect(parseTokenPatch('minimal', [])).toMatchObject({ ok: false });
  });
});
