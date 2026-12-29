/**
 * rewrite_ratio (Phase 9, measured for stage 7). Stage 7 replaces slot text, so the unit is the section, not the file.
 * A section is touched when polish replaced any of its slots. It is rewritten when polish replaced every slot it holds,
 * which is the section-level analogue of a whole-file rewrite. A targeted edit to one slot of a multi-slot section is
 * touched but not rewritten. A high ratio means polish is redoing whole sections, which points at a stale index.
 */
export interface RewriteRatio { touched: number; rewritten: number; ratio: number }

export function rewriteRatio(sectionSlots: Readonly<Record<string, readonly string[]>>, polished: readonly string[]): RewriteRatio {
  const changed = new Set(polished);
  let touched = 0;
  let rewritten = 0;
  for (const slots of Object.values(sectionSlots)) {
    const hit = slots.filter((slot) => changed.has(slot)).length;
    if (hit === 0) continue;
    touched++;
    if (hit === slots.length) rewritten++;
  }
  return { touched, rewritten, ratio: touched === 0 ? 0 : rewritten / touched };
}
