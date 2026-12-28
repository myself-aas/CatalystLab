/**
 * Scores agent section selection against pre-registered expectations. This is an eval, not a unit gate:
 * the picks come from a model run, so nothing here calls a model. Expectations are fixed before any run.
 */
export interface NeedCase {
  template: string;
  need: string;
  expect: string;
}

export interface Pick {
  need: string;
  /** Section id the agent picked, or null when it picked nothing. */
  id: string | null;
}

export interface SelectionScore {
  total: number;
  correct: number;
  accuracy: number;
  misses: { need: string; expected: string; picked: string | null }[];
}

export function scoreSelection(cases: readonly NeedCase[], picks: readonly Pick[]): SelectionScore {
  const needs = new Set<string>();
  for (const entry of cases) {
    if (needs.has(entry.need)) throw new Error(`Duplicate need in eval set: "${entry.need}".`);
    needs.add(entry.need);
  }
  const picked = new Map<string, string | null>();
  for (const pick of picks) {
    if (!needs.has(pick.need)) throw new Error(`Pick for an unknown need: "${pick.need}".`);
    if (picked.has(pick.need)) throw new Error(`Duplicate pick for need: "${pick.need}".`);
    picked.set(pick.need, pick.id);
  }
  const misses: SelectionScore['misses'] = [];
  let correct = 0;
  for (const entry of cases) {
    // A need with no pick counts as a miss, so an incomplete run cannot score well.
    const choice = picked.get(entry.need) ?? null;
    if (choice === entry.expect) correct += 1;
    else misses.push({ need: entry.need, expected: entry.expect, picked: choice });
  }
  const total = cases.length;
  return { total, correct, accuracy: total === 0 ? 0 : correct / total, misses };
}
