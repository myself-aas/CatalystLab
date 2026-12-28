import { type GateResult, type Tree, assetCountGate, contrastGate, cssBudgetGate, jsBudgetGate, reducedMotionGate } from './static';

export { type GateResult, type Tree } from './static';
export { type TemplateBudgets, LIGHTHOUSE_FLOOR, TEMPLATE_IDS, templateBudgets } from './templates';

/** The size budgets the static gates enforce. Callers pass a template's declared budgets; there is no default. */
export interface StaticBudgets { jsKb: number; cssKb: number }

export function runStaticGates(tree: Tree, budgets: StaticBudgets): GateResult[] {
  return [contrastGate(tree), jsBudgetGate(tree, budgets.jsKb), cssBudgetGate(tree, budgets.cssKb), assetCountGate(tree), reducedMotionGate(tree)];
}

export class PublishBlocked extends Error {
  constructor(readonly failing: GateResult[]) {
    super(`Publish blocked by ${failing.length} gate(s): ${failing.map((g) => `${g.gate} (${g.detail})`).join('; ')}`);
    this.name = 'PublishBlocked';
  }
}

/** A generation that fails any gate does not publish. Throws PublishBlocked listing every failing gate. */
export function assertPublishable(tree: Tree, budgets: StaticBudgets): GateResult[] {
  const results = runStaticGates(tree, budgets);
  const failing = results.filter((result) => !result.pass);
  if (failing.length > 0) throw new PublishBlocked(failing);
  return results;
}
