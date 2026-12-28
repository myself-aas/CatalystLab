/**
 * Static quality gates (Phase 13, step 1, the four that need no browser). They run on a generated output tree
 * (path -> bytes), in milliseconds, with no flakiness. Browser gates (Lighthouse, LCP, CLS, axe) are a separate job.
 */
import { gzipSync } from 'node:zlib';
import { CONTRAST_MIN, contrastRatio } from '../design/contrast';
import { MAX_ENTRY_ASSETS } from '../storage/limits';

export type Tree = ReadonlyMap<string, Uint8Array>;

export interface GateResult {
  gate: 'contrast' | 'js-budget' | 'css-budget' | 'asset-count' | 'reduced-motion';
  pass: boolean;
  value: number | string;
  limit: number | string;
  detail: string;
}

/** Plan Phase 11 manifest example: `budgets: { jsKb: 40, cssKb: 25 }`. Gzip size in KiB. */
export const BUDGETS = { jsKb: 40, cssKb: 25 } as const;

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const gzipKb = (chunks: string[]) => chunks.reduce((sum, chunk) => sum + gzipSync(Buffer.from(chunk, 'utf8')).length, 0) / 1024;
const inlineBlocks = (html: string, tag: 'style' | 'script') =>
  [...html.matchAll(new RegExp(`<${tag}(?![^>]*\\ssrc=)[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => m[1]);
const filesEnding = (tree: Tree, suffix: RegExp) => [...tree.keys()].filter((file) => suffix.test(file)).sort();
const htmlFiles = (tree: Tree) => filesEnding(tree, /\.html?$/i).map((file) => text(tree.get(file)!));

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

/** Contrast: the colour variables a page declares must be hex, declared once, and pass 4.5:1 on the background. */
export function contrastGate(tree: Tree): GateResult {
  const css = [...filesEnding(tree, /\.css$/i).map((f) => text(tree.get(f)!)), ...htmlFiles(tree).flatMap((html) => inlineBlocks(html, 'style'))].join('\n');
  const declared = (name: string) => {
    const values = new Set([...css.matchAll(new RegExp(`${name}\\s*:\\s*([^;}]+)`, 'g'))].map((m) => m[1].trim()));
    return values;
  };
  const colours: Record<string, string> = {};
  for (const name of ['--color-bg', '--color-text', '--color-muted', '--color-brand']) {
    const values = declared(name);
    if (values.size !== 1) return { gate: 'contrast', pass: false, value: values.size, limit: 1, detail: `${name} must be declared exactly once; found ${values.size}` };
    const [value] = [...values];
    if (!/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(value)) return { gate: 'contrast', pass: false, value, limit: 'hex', detail: `${name} is not a hex colour, so it cannot be verified` };
    colours[name] = value;
  }
  const pairs = [
    ['text/bg', colours['--color-text'], colours['--color-bg']],
    ['muted/bg', colours['--color-muted'], colours['--color-bg']],
    ['brand/bg', colours['--color-brand'], colours['--color-bg']],
  ] as const;
  const worst = Math.min(...pairs.map(([, fg, bg]) => contrastRatio(fg, bg)));
  const failing = pairs.filter(([, fg, bg]) => contrastRatio(fg, bg) < CONTRAST_MIN).map(([name]) => name);
  return {
    gate: 'contrast',
    pass: failing.length === 0,
    value: Number(worst.toFixed(2)),
    limit: CONTRAST_MIN,
    detail: failing.length === 0 ? 'every checked pair passes' : `below ${CONTRAST_MIN}:1: ${failing.join(', ')}`,
  };
}

export function jsBudgetGate(tree: Tree, limitKb: number = BUDGETS.jsKb): GateResult {
  const scripts = [...filesEnding(tree, /\.m?js$/i).map((f) => text(tree.get(f)!)), ...htmlFiles(tree).flatMap((html) => inlineBlocks(html, 'script'))];
  const kb = gzipKb(scripts);
  return { gate: 'js-budget', pass: kb <= limitKb, value: Number(kb.toFixed(2)), limit: limitKb, detail: 'gzip KiB, all .js files and inline scripts' };
}

export function cssBudgetGate(tree: Tree, limitKb: number = BUDGETS.cssKb): GateResult {
  const sheets = [...filesEnding(tree, /\.css$/i).map((f) => text(tree.get(f)!)), ...htmlFiles(tree).flatMap((html) => inlineBlocks(html, 'style'))];
  const kb = gzipKb(sheets);
  return { gate: 'css-budget', pass: kb <= limitKb, value: Number(kb.toFixed(2)), limit: limitKb, detail: 'gzip KiB, all .css files and inline styles' };
}

/** Distinct asset references from HTML: img/script src and link href. Placeholders count, because a page with one is not finished. */
export function assetCountGate(tree: Tree, limit: number = MAX_ENTRY_ASSETS): GateResult {
  const refs = new Set<string>();
  for (const html of htmlFiles(tree)) {
    for (const match of html.matchAll(/<(?:img|script)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) refs.add(match[1]);
    for (const match of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) refs.add(match[1]);
  }
  return { gate: 'asset-count', pass: refs.size <= limit, value: refs.size, limit, detail: 'distinct asset references in HTML' };
}

const MOTION = /(?:^|[\s;{}])(?:transition|animation)(?:-[a-z-]+)?\s*:|@keyframes\b|scroll-behavior\s*:\s*smooth/i;
const MOTION_OFF = /(?:animation|transition)(?:-duration)?\s*:\s*(?:none|0s?|0ms|0\.01ms)\b/i;

/** If any non-essential motion exists, a prefers-reduced-motion block must switch it off. */
export function reducedMotionGate(tree: Tree): GateResult {
  const sheets = [...filesEnding(tree, /\.css$/i).map((f) => text(tree.get(f)!)), ...htmlFiles(tree).flatMap((html) => inlineBlocks(html, 'style'))];
  const css = sheets.join('\n');
  if (!MOTION.test(css)) return { gate: 'reduced-motion', pass: true, value: 'no motion', limit: 'reduced-motion block when motion exists', detail: 'no transitions, animations or smooth scrolling' };
  const blocks = mediaBodies(css, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/);
  const pass = blocks.some((body) => MOTION_OFF.test(body));
  return { gate: 'reduced-motion', pass, value: pass ? 'disabled' : 'missing', limit: 'reduced-motion block when motion exists', detail: pass ? 'motion is switched off under reduce' : 'motion exists but no prefers-reduced-motion block disables it' };
}
