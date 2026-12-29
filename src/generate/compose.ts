/**
 * Stage 4 — compose (deterministic). Enables optional sections, orders the sections, and applies the token patch by
 * compiling it (contrast is checked there). It never invents a section: an enable or order that names something the
 * template does not declare is refused.
 */
import { type TokenPatch } from '../design/patch';
import { type CompileResult, compileTokenPatch } from '../design/compile';

export interface ComposableManifest {
  id: string;
  sections: string[];
  optionalSections: string[];
}

export interface ComposeInput {
  enableOptional?: string[];
  /** Full section order. Must be a permutation of the required sections plus the enabled optional ones. */
  order?: string[];
}

export type ComposeResult =
  | { ok: true; sections: string[]; tokens: CompileResult }
  | { ok: false; reason: string };

export function compose(manifest: ComposableManifest, patch: TokenPatch, input: ComposeInput = {}): ComposeResult {
  const enable = input.enableOptional ?? [];
  for (const name of enable) {
    if (!manifest.optionalSections.includes(name)) return { ok: false, reason: `"${name}" is not an optional section of ${manifest.id}` };
  }
  const enabled = new Set(enable);
  const defaultOrder = [...manifest.sections, ...manifest.optionalSections.filter((name) => enabled.has(name))];
  if (input.order === undefined) return { ok: true, sections: defaultOrder, tokens: compileTokenPatch(patch) };

  const expected = [...defaultOrder].sort();
  const requested = [...input.order].sort();
  if (requested.length !== expected.length || requested.some((name, i) => name !== expected[i])) {
    return { ok: false, reason: 'order is not a permutation of the required and enabled sections' };
  }
  return { ok: true, sections: [...input.order], tokens: compileTokenPatch(patch) };
}
