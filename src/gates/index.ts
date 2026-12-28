import { type GateResult, type Tree, assetCountGate, contrastGate, cssBudgetGate, jsBudgetGate, reducedMotionGate } from './static';

export { type GateResult, type Tree, BUDGETS } from './static';

export function runStaticGates(tree: Tree): GateResult[] {
  return [contrastGate(tree), jsBudgetGate(tree), cssBudgetGate(tree), assetCountGate(tree), reducedMotionGate(tree)];
}

export class PublishBlocked extends Error {
  constructor(readonly failing: GateResult[]) {
    super(`Publish blocked by ${failing.length} gate(s): ${failing.map((g) => `${g.gate} (${g.detail})`).join('; ')}`);
    this.name = 'PublishBlocked';
  }
}

/** A generation that fails any gate does not publish. Throws PublishBlocked listing every failing gate. */
export function assertPublishable(tree: Tree): GateResult[] {
  const results = runStaticGates(tree);
  const failing = results.filter((result) => !result.pass);
  if (failing.length > 0) throw new PublishBlocked(failing);
  return results;
}
