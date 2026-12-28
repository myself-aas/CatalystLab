import palettes from '../../design-system/palettes.json';

/**
 * TokenPatch (Phase 10): the only design input the agent emits. Presets are a deterministic table; the agent picks
 * a preset and optional overrides, and the compiler (compile.ts) turns that into CSS. The agent never writes CSS.
 */
export const PRESETS = ['minimal', 'editorial', 'playful', 'brutalist', 'luxury', 'technical'] as const;
export type Preset = (typeof PRESETS)[number];
export type Radius = 'none' | 'sm' | 'md' | 'lg' | 'full';
export type Motion = 'none' | 'subtle' | 'expressive';
export type Density = 'tight' | 'default' | 'airy';
export type Scale = 'compact' | 'default' | 'generous';
export type Surface = 'light' | 'dark' | 'tinted';

export interface TokenPatch {
  preset: Preset;
  color: { brand?: string; accent?: string; surface?: Surface };
  type: { display?: string; body?: string; scale?: Scale };
  radius?: Radius;
  motion?: Motion;
  density?: Density;
}

interface PresetDefaults {
  radius: Radius;
  motion: Motion;
  density: Density;
  scale: Scale;
  display: string;
  body: string;
}

/** The plan's sentiment table (Phase 10, step 4), plus `editorial` as its own preset. */
export const PRESET_DEFAULTS: Record<Preset, PresetDefaults> = {
  minimal: { radius: 'sm', motion: 'subtle', density: 'default', scale: 'compact', display: 'Inter, Geist, system-ui, sans-serif', body: 'Inter, Geist, system-ui, sans-serif' },
  editorial: { radius: 'none', motion: 'subtle', density: 'airy', scale: 'default', display: 'Georgia, serif', body: 'Georgia, serif' },
  playful: { radius: 'lg', motion: 'expressive', density: 'default', scale: 'generous', display: "'Nunito', system-ui, sans-serif", body: "'Nunito', system-ui, sans-serif" },
  brutalist: { radius: 'none', motion: 'expressive', density: 'tight', scale: 'default', display: "'Courier New', monospace", body: "'Courier New', monospace" },
  luxury: { radius: 'none', motion: 'subtle', density: 'airy', scale: 'generous', display: 'Georgia, serif', body: 'system-ui, sans-serif' },
  technical: { radius: 'sm', motion: 'none', density: 'tight', scale: 'compact', display: 'ui-monospace, monospace', body: 'system-ui, sans-serif' },
};

/** Keyword → preset, from the plan's sentiment table. The first preset with the most keyword hits wins; no hit means `minimal`. */
export const SENTIMENT_KEYWORDS: Record<Preset, string[]> = {
  minimal: ['clean', 'minimal', 'professional', 'corporate'],
  editorial: ['editorial'],
  playful: ['bold', 'playful', 'fun', 'colorful', 'colourful'],
  brutalist: ['brutalist', 'raw', 'experimental'],
  luxury: ['elegant', 'luxury', 'premium'],
  technical: ['developer', 'technical', 'api', 'docs'],
};

export function presetForSentiment(words: string[]): Preset {
  const lowered = words.map((word) => word.toLowerCase());
  let best: Preset = 'minimal';
  let bestHits = 0;
  for (const preset of PRESETS) {
    const hits = SENTIMENT_KEYWORDS[preset].filter((keyword) => lowered.includes(keyword)).length;
    if (hits > bestHits) {
      best = preset;
      bestHits = hits;
    }
  }
  return best;
}

export const SURFACES: Record<Surface, { bg: string; text: string; muted: string }> = palettes.surfaces as Record<Surface, { bg: string; text: string; muted: string }>;

export const RADIUS_VALUES: Record<Radius, string> = { none: '0px', sm: '4px', md: '8px', lg: '16px', full: '9999px' };
export const MOTION_VALUES: Record<Motion, string> = { none: '0ms', subtle: '150ms', expressive: '400ms' };
/** Density scales the primitive spacing scale (design-system/tokens.css). */
export const DENSITY_FACTOR: Record<Density, number> = { tight: 0.75, default: 1, airy: 1.25 };
/** Scale changes the small text size used by captions and footers. */
export const SCALE_SMALL: Record<Scale, string> = { compact: '.85rem', default: '.9rem', generous: '.95rem' };

/** Resolves a patch with its preset defaults applied. Explicit fields always win over the preset. */
export function resolvePatch(patch: TokenPatch) {
  const defaults = PRESET_DEFAULTS[patch.preset];
  return {
    preset: patch.preset,
    surface: patch.color.surface ?? 'light',
    brand: patch.color.brand,
    accent: patch.color.accent,
    display: patch.type.display ?? defaults.display,
    body: patch.type.body ?? defaults.body,
    scale: patch.type.scale ?? defaults.scale,
    radius: patch.radius ?? defaults.radius,
    motion: patch.motion ?? defaults.motion,
    density: patch.density ?? defaults.density,
  };
}
