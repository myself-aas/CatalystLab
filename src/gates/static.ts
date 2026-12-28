/**
 * Static quality gates (Phase 13, step 1). Each gate is a pure function of per-file facts (see facts.ts), so the same
 * verdict comes from a tree in a test or CLI and from facts stored at upload. Browser gates are a separate job.
 */
import { CONTRAST_MIN, contrastRatio } from '../design/contrast';
import { MAX_ENTRY_ASSETS } from '../storage/limits';
import { COLOUR_VARS, EMPTY_FACTS, measureFile, mediaBodies, type ColourVar, type FileFacts } from './facts';

export { mediaBodies };
export type Tree = ReadonlyMap<string, Uint8Array>;

export interface GateResult {
  gate: 'contrast' | 'js-budget' | 'css-budget' | 'asset-count' | 'reduced-motion';
  pass: boolean;
  value: number | string;
  limit: number | string;
  detail: string;
}

/** Defaults for the tree wrappers used by tests and the CLI only. Publish always passes explicit budgets. */
export const BUDGETS = { jsKb: 40, cssKb: 25 } as const;

/** Contrast: each colour variable must be declared once across the version, hex, and pass 4.5:1 on the background. */
export function contrastFromFacts(files: readonly FileFacts[]): GateResult {
  const colours: Partial<Record<ColourVar, string>> = {};
  for (const name of COLOUR_VARS) {
    const values = new Set(files.flatMap((file) => file.colours[name] ?? []));
    if (values.size !== 1) return { gate: 'contrast', pass: false, value: values.size, limit: 1, detail: `${name} must be declared exactly once; found ${values.size}` };
    const [value] = [...values];
    if (!/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(value)) return { gate: 'contrast', pass: false, value, limit: 'hex', detail: `${name} is not a hex colour, so it cannot be verified` };
    colours[name] = value;
  }
  const bg = colours['--color-bg']!;
  const pairs = [
    ['text/bg', colours['--color-text']!, bg],
    ['muted/bg', colours['--color-muted']!, bg],
    ['brand/bg', colours['--color-brand']!, bg],
  ] as const;
  const worst = Math.min(...pairs.map(([, fg, back]) => contrastRatio(fg, back)));
  const failing = pairs.filter(([, fg, back]) => contrastRatio(fg, back) < CONTRAST_MIN).map(([name]) => name);
  return {
    gate: 'contrast',
    pass: failing.length === 0,
    value: Number(worst.toFixed(2)),
    limit: CONTRAST_MIN,
    detail: failing.length === 0 ? 'every checked pair passes' : `below ${CONTRAST_MIN}:1: ${failing.join(', ')}`,
  };
}

export function jsBudgetFromFacts(files: readonly FileFacts[], limitKb: number): GateResult {
  const kb = files.reduce((sum, file) => sum + file.js, 0) / 1024;
  return { gate: 'js-budget', pass: kb <= limitKb, value: Number(kb.toFixed(2)), limit: limitKb, detail: 'gzip KiB, all .js files and inline scripts' };
}

export function cssBudgetFromFacts(files: readonly FileFacts[], limitKb: number): GateResult {
  const kb = files.reduce((sum, file) => sum + file.css, 0) / 1024;
  return { gate: 'css-budget', pass: kb <= limitKb, value: Number(kb.toFixed(2)), limit: limitKb, detail: 'gzip KiB, all .css files and inline styles' };
}

/** Distinct asset references from HTML: img/script src and link href. Placeholders count, because a page with one is not finished. */
export function assetCountFromFacts(files: readonly FileFacts[], limit: number = MAX_ENTRY_ASSETS): GateResult {
  const refs = new Set(files.flatMap((file) => file.refs));
  return { gate: 'asset-count', pass: refs.size <= limit, value: refs.size, limit, detail: 'distinct asset references in HTML' };
}

/** If any non-essential motion exists, a prefers-reduced-motion block must switch it off. */
export function reducedMotionFromFacts(files: readonly FileFacts[]): GateResult {
  const motion = files.some((file) => file.motion);
  if (!motion) return { gate: 'reduced-motion', pass: true, value: 'no motion', limit: 'reduced-motion block when motion exists', detail: 'no transitions, animations or smooth scrolling' };
  const pass = files.some((file) => file.motionOff);
  return { gate: 'reduced-motion', pass, value: pass ? 'disabled' : 'missing', limit: 'reduced-motion block when motion exists', detail: pass ? 'motion is switched off under reduce' : 'motion exists but no prefers-reduced-motion block disables it' };
}

/** Measures every file of a tree, in path order. Tests and the CLI use this; publish uses facts stored at upload. */
export async function factsOfTree(tree: Tree): Promise<FileFacts[]> {
  const facts: FileFacts[] = [];
  for (const path of [...tree.keys()].sort()) facts.push(await measureFile(path, tree.get(path)!));
  return facts.length === 0 ? [EMPTY_FACTS] : facts;
}

export async function contrastGate(tree: Tree): Promise<GateResult> { return contrastFromFacts(await factsOfTree(tree)); }
export async function jsBudgetGate(tree: Tree, limitKb: number = BUDGETS.jsKb): Promise<GateResult> { return jsBudgetFromFacts(await factsOfTree(tree), limitKb); }
export async function cssBudgetGate(tree: Tree, limitKb: number = BUDGETS.cssKb): Promise<GateResult> { return cssBudgetFromFacts(await factsOfTree(tree), limitKb); }
export async function assetCountGate(tree: Tree, limit: number = MAX_ENTRY_ASSETS): Promise<GateResult> { return assetCountFromFacts(await factsOfTree(tree), limit); }
export async function reducedMotionGate(tree: Tree): Promise<GateResult> { return reducedMotionFromFacts(await factsOfTree(tree)); }
