/**
 * Per-file gate facts. They are measured from a file's bytes once, at upload, and stored. Activation then decides from
 * the stored facts alone, so it reads nothing from storage. Every gate in static.ts is a function of these facts.
 *
 * Budgets sum per-chunk gzip sizes (each file, and each inline script or style block, is compressed on its own). That
 * matches the earlier joined-tree gate, which also summed per-chunk sizes.
 */
import { MAX_ENTRY_ASSETS } from '../storage/limits';

export const COLOUR_VARS = ['--color-bg', '--color-text', '--color-muted', '--color-brand'] as const;
export type ColourVar = (typeof COLOUR_VARS)[number];

export interface FileFacts {
  /** Gzip bytes of script text: a .js file body, or each inline script block of an HTML file. */
  js: number;
  /** Gzip bytes of stylesheet text: a .css file, or each inline style block of an HTML file. */
  css: number;
  /** HTML only: distinct asset references, truncated to MAX_ENTRY_ASSETS + 1. Truncation keeps pass/fail exact. */
  refs: string[];
  /** Every declared value of each colour variable, from stylesheets and inline styles. */
  colours: Partial<Record<ColourVar, string[]>>;
  /** Some non-essential motion is declared in this file. */
  motion: boolean;
  /** A prefers-reduced-motion block in this file switches motion off. */
  motionOff: boolean;
}

export const EMPTY_FACTS: FileFacts = { js: 0, css: 0, refs: [], colours: {}, motion: false, motionOff: false };

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Gzip size in bytes, from the web-standard CompressionStream so it runs in the Worker without nodejs_compat. */
export async function gzipLength(data: string): Promise<number> {
  if (data.length === 0) return 0;
  const stream = new Blob([new TextEncoder().encode(data)]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

const inlineBlocks = (html: string, tag: 'style' | 'script') =>
  [...html.matchAll(new RegExp(`<${tag}(?![^>]*\\ssrc=)[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => m[1]);

/** Returns the body of every `@media <query>` block, matching braces so nested rules are included. */
export function mediaBodies(css: string, query: RegExp): string[] {
  const bodies: string[] = [];
  const pattern = new RegExp(query.source, 'gi');
  for (const match of css.matchAll(pattern)) {
    const open = css.indexOf('{', (match.index ?? 0) + match[0].length);
    if (open === -1) continue;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          bodies.push(css.slice(open + 1, i));
          break;
        }
      }
    }
  }
  return bodies;
}

export const MOTION = /(?:^|[\s;{}])(?:transition|animation)(?:-[a-z-]+)?\s*:|@keyframes\b|scroll-behavior\s*:\s*smooth/i;
export const MOTION_OFF = /(?:animation|transition)(?:-duration)?\s*:\s*(?:none|0s?|0ms|0\.01ms)\b/i;

/** Colour declarations in one stylesheet. A ';' is appended so a value cannot run into the next file. */
function colourDeclarations(sheet: string): Partial<Record<ColourVar, string[]>> {
  const found: Partial<Record<ColourVar, string[]>> = {};
  for (const name of COLOUR_VARS) {
    const values = [...new Set([...(sheet + ';').matchAll(new RegExp(`${name}\\s*:\\s*([^;}]+)`, 'g'))].map((m) => m[1].trim()))];
    if (values.length > 0) found[name] = values;
  }
  return found;
}

/** Measures one file. Non-text files have empty facts, but they are still recorded, so every manifest row is measured. */
export async function measureFile(path: string, bytes: Uint8Array): Promise<FileFacts> {
  if (/\.html?$/i.test(path)) {
    const html = text(bytes);
    const scripts = inlineBlocks(html, 'script');
    const styles = inlineBlocks(html, 'style');
    let js = 0;
    for (const script of scripts) js += await gzipLength(script);
    let css = 0;
    for (const style of styles) css += await gzipLength(style);
    const refs = new Set<string>();
    for (const match of html.matchAll(/<(?:img|script)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) refs.add(match[1]);
    for (const match of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) refs.add(match[1]);
    const sheet = styles.join('\n');
    return {
      js,
      css,
      refs: [...refs].slice(0, MAX_ENTRY_ASSETS + 1),
      colours: colourDeclarations(sheet),
      motion: MOTION.test(sheet),
      motionOff: mediaBodies(sheet, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/).some((body) => MOTION_OFF.test(body)),
    };
  }
  if (/\.css$/i.test(path)) {
    const sheet = text(bytes);
    return {
      ...EMPTY_FACTS,
      css: await gzipLength(sheet),
      colours: colourDeclarations(sheet),
      motion: MOTION.test(sheet),
      motionOff: mediaBodies(sheet, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/).some((body) => MOTION_OFF.test(body)),
    };
  }
  if (/\.m?js$/i.test(path)) return { ...EMPTY_FACTS, js: await gzipLength(text(bytes)) };
  return EMPTY_FACTS;
}
