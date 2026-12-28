import { type GateResult, type Tree, assetCountGate, contrastGate, cssBudgetGate, jsBudgetGate, reducedMotionGate } from './static';

export { type GateResult, type Tree } from './static';
export { type TemplateBudgets, LIGHTHOUSE_FLOOR, TEMPLATE_IDS, templateBudgets } from './templates';

/** The size budgets the static gates enforce (gzip KiB). Templates declare theirs; untemplated uploads use the platform ceiling below. */
export interface StaticBudgets { jsKb: number; cssKb: number }

/**
 * Ceiling for uploads that are not built from a template. These are platform limits, not template budgets, and they
 * exist because the budget gates protect egress for every version. Judgement call: 100 KiB JS and 50 KiB CSS gzipped,
 * roughly 2.5 and 2 times the strictest template. Revisit against measured egress per app.
 */
export const UNTEMPLATED_BUDGETS: StaticBudgets = { jsKb: 100, cssKb: 50 };

/**
 * What a publish must pass. Budget and asset-count gates run on every version: they need no design tokens, and they
 * protect egress. Contrast needs the tokens a template declares, so it runs only for template-built versions.
 */
export interface PublishPolicy { budgets: StaticBudgets; contrast: boolean }

export function runPublishGates(tree: Tree, policy: PublishPolicy): GateResult[] {
  const results = [jsBudgetGate(tree, policy.budgets.jsKb), cssBudgetGate(tree, policy.budgets.cssKb), assetCountGate(tree), reducedMotionGate(tree)];
  return policy.contrast ? [contrastGate(tree), ...results] : results;
}

/** Every static gate, for the CLI and for a template check. Publish uses runPublishGates. */
export function runStaticGates(tree: Tree, budgets: StaticBudgets): GateResult[] {
  return [contrastGate(tree), ...runPublishGates(tree, { budgets, contrast: false })];
}

export class PublishBlocked extends Error {
  constructor(readonly failing: GateResult[]) {
    super(`Publish blocked by ${failing.length} gate(s): ${failing.map((g) => `${g.gate} (${g.detail})`).join('; ')}`);
    this.name = 'PublishBlocked';
  }
}

/** A version that fails any gate in its policy does not publish. Throws PublishBlocked listing every failing gate. */
export function assertPublishable(tree: Tree, policy: PublishPolicy): GateResult[] {
  const results = runPublishGates(tree, policy);
  const failing = results.filter((result) => !result.pass);
  if (failing.length > 0) throw new PublishBlocked(failing);
  return results;
}
