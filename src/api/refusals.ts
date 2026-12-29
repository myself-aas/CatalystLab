/**
 * Why a generation did not reach publish. The reason column takes only these values, so user input cannot reach it:
 * the type prevents the mistake, the way the seal prevents an unscrubbed artifact from being inserted. Free text is not
 * accepted anywhere on this path.
 */
export const REFUSAL_REASONS = [
  'no-template', // no rule or template serves the request (select, category, or a no-match clarification)
  'ambiguous', // two rules place the request in different subcategories, so we asked instead of guessing
  'invalid-intent', // the model's intent, composition, content or polish did not validate
  'missing-assets', // the site's own inputs (URLs for images and links) are absent or mismatched
  'gate-blocked', // the rendered site failed a publish gate
  'publish-failed', // the API refused or failed the publish after the gates passed
  'no-model', // configuration: no generation model bound (never recorded)
  'no-registry', // configuration: no template registry bound (never recorded)
  'empty-registry', // configuration: registry bound but empty (never recorded)
] as const;

export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** The configuration reasons answer 503 before any pipeline result exists, so they are never written to the database. */
export type DemandRefusal = Exclude<RefusalReason, 'no-model' | 'no-registry' | 'empty-registry'>;

/** Pipeline stage names (src/generate/pipeline.ts) mapped to the closed reasons. */
const STAGE_REASON: Record<string, DemandRefusal> = {
  select: 'no-template',
  category: 'no-template',
  intent: 'invalid-intent',
  compose: 'invalid-intent',
  capabilities: 'invalid-intent',
  content: 'invalid-intent',
  polish: 'invalid-intent',
};

export function reasonForStage(stage: string): DemandRefusal {
  return STAGE_REASON[stage] ?? 'invalid-intent';
}

export function reasonForClarify(reason: 'no-match' | 'ambiguous'): DemandRefusal {
  return reason === 'no-match' ? 'no-template' : 'ambiguous';
}

export interface RefusalRow {
  ownerId: string;
  promptKey: string;
  status: 'refused' | 'clarify' | 'blocked' | 'failed';
  stage: string;
  reason: DemandRefusal;
  now: number;
}

/** One insert. The prompt is never stored: promptKey is the pipeline's normalised hash. */
export async function recordRefusal(db: { prepare(sql: string): any }, row: RefusalRow, id: string): Promise<void> {
  await db.prepare(
    'INSERT INTO generations (id, owner_id, prompt_hash, status, refusal_stage, refusal_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, row.ownerId, row.promptKey, row.status, row.stage, row.reason, row.now).run();
}
