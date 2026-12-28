import blog from '../../templates/static.blog.v1/manifest.json';
import landing from '../../templates/static.landing.v1/manifest.json';
import portfolio from '../../templates/static.portfolio.v1/manifest.json';

/** Budgets a template declares in its manifest. Sizes are gzip KiB; lighthouse is a score; lcpMs is milliseconds. */
export interface TemplateBudgets { jsKb: number; cssKb: number; lighthouse: number; lcpMs: number }

/** Floor every template must meet. A template declaring less is rejected, not silently relaxed. */
export const LIGHTHOUSE_FLOOR = 90;

const MANIFESTS: Record<string, { budgets: Record<string, unknown> }> = {
  [blog.id]: blog,
  [landing.id]: landing,
  [portfolio.id]: portfolio,
};

const NUMERIC_KEYS: (keyof TemplateBudgets)[] = ['jsKb', 'cssKb', 'lighthouse', 'lcpMs'];

/** Returns the template's declared budgets, or null when the id is unknown or its budgets are incomplete or below floor. */
export function templateBudgets(id: string): TemplateBudgets | null {
  const manifest = Object.prototype.hasOwnProperty.call(MANIFESTS, id) ? MANIFESTS[id] : undefined;
  if (!manifest) return null;
  const declared = manifest.budgets;
  for (const key of NUMERIC_KEYS) if (typeof declared[key] !== 'number' || !Number.isFinite(declared[key] as number)) return null;
  const budgets: TemplateBudgets = { jsKb: declared.jsKb as number, cssKb: declared.cssKb as number, lighthouse: declared.lighthouse as number, lcpMs: declared.lcpMs as number };
  if (budgets.lighthouse < LIGHTHOUSE_FLOOR) return null;
  return budgets;
}

export const TEMPLATE_IDS: readonly string[] = Object.keys(MANIFESTS);
