/**
 * Token → CSS compiler (Phase 10, step 7). Turns a TokenPatch into a :root block. Every colour pair the templates
 * use is checked with ensureContrast; any adjustment is returned so it is visible, never silent.
 */
import palettes from '../../design-system/palettes.json';
import { type ContrastResult, ensureContrast, contrastRatio } from './contrast';
import { DENSITY_FACTOR, MOTION_VALUES, RADIUS_VALUES, SCALE_SMALL, SURFACES, type TokenPatch, resolvePatch } from './patch';

const PRIMITIVE_SPACE = { '--space-1': 0.25, '--space-2': 0.5, '--space-3': 0.75, '--space-4': 1, '--space-5': 1.25, '--space-6': 1.5, '--space-8': 2 } as const;

export interface CompiledPalette {
  bg: string;
  text: string;
  muted: string;
  brand: string;
  accent: string;
}

export interface CompileResult {
  css: string;
  palette: CompiledPalette;
  /** Every colour that was moved to meet 4.5:1, with its original value. Empty when the request already passed. */
  adjustments: { variable: string; from: string; to: string }[];
  /** Ratios of the checked pairs after compilation. Every value here is at least 4.5. */
  checks: { pair: string; ratio: number }[];
}

export function compileTokenPatch(patch: TokenPatch): CompileResult {
  const resolved = resolvePatch(patch);
  const surface = SURFACES[resolved.surface];
  const adjustments: CompileResult['adjustments'] = [];
  const adjust = (variable: string, color: string, background: string): string => {
    const result: ContrastResult = ensureContrast(color, background);
    if (result.adjusted) adjustments.push({ variable, from: color, to: result.color });
    return result.color;
  };

  const brandStart = resolved.brand ?? palettes.fallbackBrand;
  const accentStart = resolved.accent ?? brandStart;
  const brand = adjust('--color-brand', brandStart, surface.bg);
  const accent = adjust('--color-accent', accentStart, surface.bg);
  const text = adjust('--color-text', surface.text, surface.bg);
  const muted = adjust('--color-muted', surface.muted, surface.bg);

  const palette: CompiledPalette = { bg: surface.bg, text, muted, brand, accent };
  const checks = [
    { pair: 'text/bg', ratio: contrastRatio(text, surface.bg) },
    { pair: 'muted/bg', ratio: contrastRatio(muted, surface.bg) },
    { pair: 'brand/bg', ratio: contrastRatio(brand, surface.bg) },
    { pair: 'accent/bg', ratio: contrastRatio(accent, surface.bg) },
  ];

  const space = Object.entries(PRIMITIVE_SPACE).map(([name, rem]) => `  ${name}: ${(rem * DENSITY_FACTOR[resolved.density]).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}rem;`);
  const lines = [
    '/* Compiled from a TokenPatch. Do not edit by hand. */',
    ':root {',
    `  --color-bg: ${surface.bg};`,
    `  --color-text: ${text};`,
    `  --color-muted: ${muted};`,
    `  --color-brand: ${brand};`,
    `  --color-accent: ${accent};`,
    `  --font-display: ${resolved.display};`,
    `  --font-body: ${resolved.body};`,
    `  --radius-md: ${RADIUS_VALUES[resolved.radius]};`,
    `  --motion-duration: ${MOTION_VALUES[resolved.motion]};`,
    `  --font-size-sm: ${SCALE_SMALL[resolved.scale]};`,
    ...space,
    '}',
  ];
  return { css: lines.join('\n') + '\n', palette, adjustments, checks };
}
