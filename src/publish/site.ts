/**
 * The generate → render → gate → publish flow. A generation supplies text; the site supplies URLs (images, links),
 * because no model may choose a URL. The renderer produces the tree, the gates run on that tree before anything is
 * written, and only then is it published through the same deploy client the CLI uses. The generation row is written at
 * the end, whatever the outcome, so a refusal is recorded as well as a success.
 *
 * Every outcome is a value, not an exception: 'refused' (render or publish stage), 'blocked' (gates), 'published'.
 */
import { randomUUID } from 'node:crypto';
import { deployTree, type DeployResult } from '../../packages/cli/src/deploy';
import type { BuiltManifest } from '../../packages/cli/src/manifest';
import { type Embedder } from '../library/embed';
import { type GenerationRecord } from '../library/capture';
import { type IngestResult, type IngestStore, ingest } from '../library/ingest';
import { sectionsFromHtml } from './sections';
import { type DemandRefusal } from '../api/refusals';
import type { D1Database } from '../api/apps';
import { LIST_SCHEMAS } from '../generate/slots';
import type { Generation } from '../generate/pipeline';
import { rewriteRatio, type RewriteRatio } from '../generate/rewriteRatio';
import { assertPublishable, PublishBlocked, templateBudgets, type GateResult, type PublishPolicy } from '../gates';
import { RenderError, render, slotsBySection, type RenderInput, type RenderTemplate } from '../render/render';

/** URLs the site supplies. `urls` fills top-level placeholders; `listUrls[list][i]` fills item i of a repeated list. */
export interface SiteAssets {
  urls: Record<string, string>;
  listUrls: Record<string, Record<string, string>[]>;
}

export class SiteInputError extends Error {}

/** Joins a generation's text with the site's URLs into what the renderer takes. Mismatches are refused, never guessed. */
export function buildRenderInput(generation: Generation, template: RenderTemplate, assets: SiteAssets): RenderInput {
  for (const name of Object.keys(assets.urls)) {
    if (name in generation.slots) throw new SiteInputError(`"${name}" is supplied as both text and a URL`);
  }
  const schemas = LIST_SCHEMAS[generation.templateId] ?? {};
  const lists: Record<string, Record<string, string>[]> = {};
  for (const [name, items] of Object.entries(generation.lists)) {
    const urls = assets.listUrls[name] ?? [];
    if (urls.length !== 0 && urls.length !== items.length) throw new SiteInputError(`list "${name}" has ${items.length} items but ${urls.length} URL sets`);
    lists[name] = items.map((item, index) => {
      const extra = urls[index] ?? {};
      for (const key of Object.keys(extra)) if (!(key in (schemas[name]?.fields ?? {}))) throw new SiteInputError(`list "${name}" has no field "${key}"`);
      return { ...item, ...extra };
    });
  }
  return {
    template,
    sections: generation.sections,
    tokens: generation.tokens,
    content: {
      // The hero headline is the page title: it is already a short, schema-checked headline.
      pageTitle: generation.slots.headline ?? '',
      slots: { ...generation.slots, ...assets.urls },
      lists,
    },
  };
}

export interface PublishInput {
  generation: Generation;
  template: RenderTemplate;
  assets: SiteAssets;
  ownerId: string;
  token: string;
  subdomain?: string;
  appId?: string;
  api?: string;
  fetch?: typeof fetch;
  /** Defaults to the template's declared budgets with the contrast gate on. Tests may narrow it to prove the refusal. */
  policy?: PublishPolicy;
  /** When given, the generation row is written here, including refusals and blocks. */
  db?: D1Database;
  now?: () => number;
  /**
   * Where the sections of a successfully activated site are captured. `null` means capture is off, and must be said
   * explicitly: a publish that skips the library is a decision, not a default. The brief and project name are tenant
   * strings for the scrubber.
   */
  library: { store: IngestStore; embedder: Embedder; brief: string; projectName: string } | null;
  /** Injected for tests, which stub the deploy to prove what runs before activation. Defaults to the CLI's deployTree. */
  deploy?: typeof deployTree;
}

export type PublishOutcome =
  | { status: 'published'; generationId: string; appId: string; versionId: string; ratio: RewriteRatio; gates: GateResult[]; result: DeployResult | BuiltManifest; captured: IngestResult | { error: string } | null }
  | { status: 'blocked'; generationId: string; ratio: RewriteRatio; gates: GateResult[] }
  | { status: 'refused'; generationId: string; stage: 'site' | 'render' | 'gates' | 'publish'; reason: string; ratio: RewriteRatio };

function tokensIn(generation: Generation): number {
  return generation.usage.intent.tokensIn + generation.usage.content.tokensIn + generation.usage.polish.tokensIn;
}

function tokensOut(generation: Generation): number {
  return generation.usage.intent.tokensOut + generation.usage.content.tokensOut + generation.usage.polish.tokensOut;
}

/** Writes one generation row. Failures here are reported to the caller rather than hidden. */
export async function persistGeneration(db: D1Database, row: {
  id: string; ownerId: string; generation: Generation; status: string; ratio: RewriteRatio; gates: GateResult[] | null; now: number;
  refusal?: { stage: string; reason: DemandRefusal };
}): Promise<string> {
  const id = row.id;
  await db.prepare(
    'INSERT INTO generations (id, owner_id, prompt_hash, category, subcategory, patch, token_patch, tokens_in, tokens_out, rewrite_ratio, gates, status, created_at, refusal_stage, refusal_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(
    id,
    row.ownerId,
    row.generation.promptKey,
    row.generation.category,
    row.generation.subcategory,
    JSON.stringify(row.generation.patch),
    JSON.stringify({ adjustments: row.generation.tokens.adjustments, checks: row.generation.tokens.checks }),
    tokensIn(row.generation),
    tokensOut(row.generation),
    row.ratio.ratio,
    row.gates === null ? null : JSON.stringify(row.gates),
    row.status,
    row.now,
    row.refusal?.stage ?? null,
    row.refusal?.reason ?? null,
  ).run();
  return id;
}

export async function publishGeneration(input: PublishInput): Promise<PublishOutcome> {
  const now = input.now?.() ?? Date.now();
  const generationId = randomUUID();
  const sectionSlots = slotsBySection(input.template);
  const ratio = rewriteRatio(sectionSlots, input.generation.polished);
  const record = async (status: string, gates: GateResult[] | null, refusal?: { stage: string; reason: DemandRefusal }) => {
    if (input.db) await persistGeneration(input.db, { id: generationId, ownerId: input.ownerId, generation: input.generation, status, ratio, gates, now, refusal });
  };

  let rendered;
  try {
    rendered = await render(buildRenderInput(input.generation, input.template, input.assets));
  } catch (error) {
    const stage = error instanceof SiteInputError ? 'site' : 'render';
    if (!(error instanceof RenderError) && !(error instanceof SiteInputError)) throw error;
    const reason = error.message;
    await record(`refused:${stage}`, null, { stage, reason: stage === 'site' ? 'missing-assets' : 'invalid-intent' });
    return { status: 'refused', generationId, stage, reason, ratio };
  }

  const budgets = templateBudgets(input.generation.templateId);
  const policy = input.policy ?? (budgets ? { budgets: { jsKb: budgets.jsKb, cssKb: budgets.cssKb }, contrast: true } : null);
  if (!policy) {
    await record('refused:gates', null, { stage: 'gates', reason: 'gate-blocked' });
    return { status: 'refused', generationId, stage: 'gates', reason: `no budgets for ${input.generation.templateId}`, ratio };
  }

  let gates: GateResult[];
  try {
    gates = await assertPublishable(rendered.tree, policy);
  } catch (error) {
    if (!(error instanceof PublishBlocked)) throw error;
    await record('blocked', error.failing, { stage: 'gates', reason: 'gate-blocked' });
    return { status: 'blocked', generationId, ratio, gates: error.failing };
  }

  const files = [...rendered.tree].map(([path, bytes]) => ({ path, bytes: new Uint8Array(bytes) }));
  let result: DeployResult | BuiltManifest;
  try {
    result = await (input.deploy ?? deployTree)(files, {
      api: input.api,
      token: input.token,
      appId: input.appId,
      subdomain: input.subdomain,
      entry: 'index.html',
      templateId: input.generation.templateId,
      fetch: input.fetch,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await record('failed', gates, { stage: 'publish', reason: 'publish-failed' });
    return { status: 'refused', generationId, stage: 'publish', reason, ratio };
  }
  if (!('appId' in result)) throw new Error('deployTree returned a dry-run manifest without publishing');
  await record('published', gates);
  const captured = result.status === 'active' && input.library ? await captureActive(input, generationId, rendered.html) : null;
  return { status: 'published', generationId, appId: result.appId, versionId: result.versionId, ratio, gates, result, captured };
}

/**
 * Capture runs after activation, never before. A capture failure is reported on the outcome and does not undo the
 * publish: the site is live, and the library can be re-captured from the same generation.
 */
async function captureActive(input: PublishInput, generationId: string, html: string): Promise<IngestResult | { error: string }> {
  const library = input.library!;
  const record: GenerationRecord = {
    id: generationId,
    brief: library.brief,
    projectName: library.projectName,
    subdomain: input.subdomain ?? '',
    connectorIds: [],
    sections: sectionsFromHtml(html, generationId),
  };
  try {
    return await ingest(record, { store: library.store, embedder: library.embedder });
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
