import { type FileFacts, measureFile } from './facts';
import { type GateResult, type Tree, assetCountFromFacts, contrastFromFacts, cssBudgetFromFacts, jsBudgetFromFacts, reducedMotionFromFacts } from './static';

export { type GateResult, type Tree } from './static';
export { type FileFacts, measureFile } from './facts';
export { type TemplateBudgets, LIGHTHOUSE_FLOOR, TEMPLATE_IDS, templateBudgets } from './templates';

/** The size budgets the static gates enforce (gzip KiB). Templates declare theirs; untemplated uploads use the platform ceiling below. */
export interface StaticBudgets { jsKb: number; cssKb: number }

/**
 * Ceiling for uploads that are not built from a template. It is a sanity bound on one app's page weight, not a control on
 * shared egress. The per-app egress counter is the control. 200 KiB JS admits a normal SPA (React, a router, a UI kit),
 * and 60 KiB CSS admits a normal stylesheet. Revisit only if a real app is refused.
 */
export const UNTEMPLATED_BUDGETS: StaticBudgets = { jsKb: 200, cssKb: 60 };

/**
 * What a publish must pass. Budget and asset-count gates run on every version: they need no design tokens and bound the
 * weight of each page. Contrast needs the tokens a template declares, so it runs only for template-built versions.
 */
export interface PublishPolicy { budgets: StaticBudgets; contrast: boolean }

export function runPublishGates(files: readonly FileFacts[], policy: PublishPolicy): GateResult[] {
  const results = [jsBudgetFromFacts(files, policy.budgets.jsKb), cssBudgetFromFacts(files, policy.budgets.cssKb), assetCountFromFacts(files), reducedMotionFromFacts(files)];
  return policy.contrast ? [contrastFromFacts(files), ...results] : results;
}

export class PublishBlocked extends Error {
  constructor(readonly failing: GateResult[]) {
    super(`Publish blocked by ${failing.length} gate(s): ${failing.map((g) => `${g.gate} (${g.detail})`).join('; ')}`);
    this.name = 'PublishBlocked';
  }
}

/** Activation's gate. It reads only stored facts: no storage access, no byte bound. Throws PublishBlocked listing every failing gate. */
export function assertPublishableFacts(files: readonly FileFacts[], policy: PublishPolicy): GateResult[] {
  const results = runPublishGates(files, policy);
  const failing = results.filter((result) => !result.pass);
  if (failing.length > 0) throw new PublishBlocked(failing);
  return results;
}

/** Tree form for tests and tooling: measures every file, then applies the same gate as activation. */
export async function assertPublishable(tree: Tree, policy: PublishPolicy): Promise<GateResult[]> {
  const files: FileFacts[] = [];
  for (const path of [...tree.keys()].sort()) files.push(await measureFile(path, tree.get(path)!));
  return assertPublishableFacts(files.length === 0 ? [] : files, policy);
}

/** Every static gate on a tree, for the CLI and tests. */
export async function runStaticGates(tree: Tree, budgets: StaticBudgets): Promise<GateResult[]> {
  const files: FileFacts[] = [];
  for (const path of [...tree.keys()].sort()) files.push(await measureFile(path, tree.get(path)!));
  return [contrastFromFacts(files), ...runPublishGates(files, { budgets, contrast: false })];
}
