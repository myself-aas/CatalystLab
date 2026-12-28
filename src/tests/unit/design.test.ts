// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compileTokenPatch } from '../../design/compile';
import { CONTRAST_MIN, contrastRatio, ensureContrast } from '../../design/contrast';
import { PRESETS, SURFACES, presetForSentiment, type TokenPatch } from '../../design/patch';
import palettes from '../../../design-system/palettes.json';

const FIX = palettes.fixtures;

/** Deterministic pseudo-random colours so failures are reproducible. */
function colours(count: number, seed: number): string[] {
  let state = seed;
  const next = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state;
  };
  return Array.from({ length: count }, () => '#' + [next(), next(), next()].map((n) => (n % 256).toString(16).padStart(2, '0')).join(''));
}

describe('contrast enforcement', () => {
  it('leaves a colour unchanged when it already passes', () => {
    expect(ensureContrast(FIX.navy, palettes.paper)).toEqual({ color: FIX.navy, ratio: contrastRatio(FIX.navy, palettes.paper), adjusted: false });
  });

  it('moves a failing colour until it passes 4.5:1, for 300 random pairs', () => {
    const fg = colours(300, 7);
    const bg = colours(300, 99);
    for (let i = 0; i < fg.length; i += 1) {
      const result = ensureContrast(fg[i], bg[i]);
      expect(result.ratio, `${fg[i]} on ${bg[i]}`).toBeGreaterThanOrEqual(CONTRAST_MIN);
      expect(contrastRatio(result.color, bg[i])).toBeGreaterThanOrEqual(CONTRAST_MIN);
    }
  });

  it('adjusts a near-white brand on white and says so', () => {
    const result = ensureContrast(FIX.nearWhite, palettes.paper);
    expect(result.adjusted).toBe(true);
    expect(result.ratio).toBeGreaterThanOrEqual(CONTRAST_MIN);
  });
});

describe('TokenPatch compiler', () => {
  it('every preset on every surface produces a palette that passes 4.5:1 on its own surface', () => {
    for (const preset of PRESETS) for (const surface of Object.keys(SURFACES) as (keyof typeof SURFACES)[]) {
      const patch: TokenPatch = { preset, color: { brand: FIX.nearWhite, accent: FIX.yellow, surface }, type: {} };
      const { checks } = compileTokenPatch(patch);
      for (const check of checks) expect(check.ratio, `${preset} ${surface} ${check.pair}`).toBeGreaterThanOrEqual(CONTRAST_MIN);
    }
  });

  it('reports every colour it moved, so the adjustment is visible', () => {
    const { adjustments, palette } = compileTokenPatch({ preset: 'minimal', color: { brand: FIX.nearWhite }, type: {} });
    expect(adjustments.map((a) => a.variable)).toContain('--color-brand');
    expect(palette.brand).not.toBe(FIX.nearWhite);
  });

  it('a TokenPatch changes the variables every template section reads', () => {
    const minimal = compileTokenPatch({ preset: 'minimal', color: { brand: FIX.navy }, type: {}, radius: 'sm' }).css;
    const playful = compileTokenPatch({ preset: 'playful', color: { brand: FIX.brick }, type: {} }).css;
    expect(minimal).toContain(`--color-brand: ${FIX.navy};`);
    expect(playful).toContain(`--color-brand: ${FIX.brick};`);
    expect(playful).toContain('--radius-md: 16px;');
    expect(minimal).toContain('--radius-md: 4px;');
  });

  it('keeps the preset fonts unless the patch overrides them', () => {
    const css = compileTokenPatch({ preset: 'brutalist', color: {}, type: { display: 'Arial, sans-serif' } }).css;
    expect(css).toContain('--font-display: Arial, sans-serif;');
    expect(css).toContain("--font-body: 'Courier New', monospace;");
  });
});

describe('sentiment to preset table (deterministic)', () => {
  it('maps the plan\'s signal words to their presets', () => {
    expect(presetForSentiment(['clean', 'professional'])).toBe('minimal');
    expect(presetForSentiment(['bold', 'fun'])).toBe('playful');
    expect(presetForSentiment(['elegant', 'premium'])).toBe('luxury');
    expect(presetForSentiment(['brutalist', 'raw'])).toBe('brutalist');
    expect(presetForSentiment(['developer', 'api'])).toBe('technical');
  });

  it('falls back to minimal when no signal word matches, and ignores case', () => {
    expect(presetForSentiment(['xylophone'])).toBe('minimal');
    expect(presetForSentiment(['BOLD', 'Fun'])).toBe('playful');
  });
});
