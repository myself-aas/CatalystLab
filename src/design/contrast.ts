import palettes from '../../design-system/palettes.json';

/** WCAG 2.x contrast for #rgb and #rrggbb colours. Enforcement only: nothing here is a model judgement. */
export const CONTRAST_MIN = 4.5;

export function parseHex(color: string): [number, number, number] {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(color);
  if (!match) throw new Error(`Not a hex colour: "${color}".`);
  const digits = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as [number, number, number];
}

export function luminance(color: string): number {
  const [r, g, b] = parseHex(color).map((channel) => {
    const v = channel / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function mix(color: string, target: string, t: number): string {
  const from = parseHex(color);
  const to = parseHex(target);
  const channels = from.map((c, i) => Math.round(c + (to[i] - c) * t));
  return '#' + channels.map((c) => c.toString(16).padStart(2, '0')).join('');
}

export interface ContrastResult {
  color: string;
  ratio: number;
  adjusted: boolean;
}

/**
 * Returns `color` unchanged if it already meets `min` against `background`. Otherwise it moves `color` toward
 * black or white (whichever raises contrast against the background) in fixed steps until it passes. Some colour
 * always passes against any background: black or white is at least 4.5:1 against every colour.
 */
export function ensureContrast(color: string, background: string, min = CONTRAST_MIN): ContrastResult {
  const start = contrastRatio(color, background);
  if (start >= min) return { color, ratio: start, adjusted: false };
  // Pick the pole that contrasts more with this background. A luminance threshold picks white for mid-tones where black wins.
  const target = contrastRatio(palettes.ink, background) >= contrastRatio(palettes.paper, background) ? palettes.ink : palettes.paper;
  for (let step = 1; step <= 100; step += 1) {
    const candidate = mix(color, target, step / 100);
    const ratio = contrastRatio(candidate, background);
    if (ratio >= min) return { color: candidate, ratio, adjusted: true };
  }
  throw new Error(`No colour reaches ${min}:1 against ${background}.`);
}
