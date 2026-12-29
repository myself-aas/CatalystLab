import { type Embedder, cosine } from './embed';
import { type ArtifactSource, type Skeleton, renderSkeleton, skeletonFor } from './indexer';
import { estimateTokens } from './tokens';

/**
 * Full-index ceiling. If the complete skeleton index fits, the agent reads all of it and retrieval is not used.
 * Above it, the phased retrieval below applies. This is also the total retrieval ceiling (skeletons + bodies).
 */
export const FULL_INDEX_CEILING_TOKENS = 3500;

/** Phase A returns at most this many skeletons, within SKELETON_TOKEN_BUDGET. Applies only in retrieve mode. */
export const PHASE_A_LIMIT = 8;
export const SKELETON_TOKEN_BUDGET = 1000;
/** Phase B returns at most this many named bodies, within BODY_TOKEN_BUDGET. */
export const PHASE_B_LIMIT = 4;
export const BODY_TOKEN_BUDGET = 2500;

export interface IndexEntry {
  skeleton: Skeleton;
  skeletonText: string;
  skeletonTokens: number;
  embedding: Float32Array;
  body: string;
  bodyTokens: number;
  usageCount: number;
  lighthouse: number | null;
}

export interface Scored {
  entry: IndexEntry;
  similarity: number;
  score: number;
}

/**
 * Lighthouse factor (the plan names it but does not define it; this is the assumed definition):
 * unmeasured artifacts are neutral (1.0); measured ones scale linearly from 0.5 at score 0 to 1.0 at 100.
 */
export function lighthouseFactor(lighthouse: number | null): number {
  return lighthouse === null ? 1 : 0.5 + lighthouse / 200;
}

/**
 * Plan formula: similarity × log(1 + usage_count) × lighthouse_factor.
 * Deviation: usage is floored at 1. With a raw usage of 0, log(1 + 0) = 0 zeroes every new artifact,
 * so an unused template could never surface and could never earn usage.
 */
export function rankScore(similarity: number, usageCount: number, lighthouse: number | null): number {
  const usage = Math.max(1, usageCount);
  return similarity * Math.log(1 + usage) * lighthouseFactor(lighthouse);
}

/** Builds retrieval entries from active sources. Non-active statuses are never retrievable. */
export async function buildIndex(sources: readonly ArtifactSource[], embedder: Embedder): Promise<IndexEntry[]> {
  const seen = new Set<string>();
  const entries: IndexEntry[] = [];
  for (const source of sources) {
    if (seen.has(source.id)) throw new Error(`Duplicate artifact id "${source.id}".`);
    seen.add(source.id);
    if ((source.status ?? 'active') !== 'active') continue;
    const skeleton = skeletonFor(source);
    const skeletonText = renderSkeleton(skeleton);
    entries.push({
      skeleton,
      skeletonText,
      skeletonTokens: estimateTokens(skeletonText),
      // Embed the semantic fields only. The JSON keys (kind, tags, tree, ...) are shared by every skeleton and would dilute the signal.
      embedding: await embedder.embed([skeleton.id, ...skeleton.tags, ...skeleton.classes, skeleton.tree].join(' ')),
      body: source.body,
      bodyTokens: estimateTokens(source.body),
      usageCount: source.usageCount ?? 0,
      lighthouse: source.lighthouse ?? null,
    });
  }
  return entries;
}

/** Phase A: rank every entry, then take the best ones that fit the skeleton budget. */
export interface ContextPlan {
  mode: 'full' | 'retrieve';
  indexTokens: number;
}

/** Chooses how the agent sees the index. Full read when everything fits the ceiling; retrieval only when it does not. */
export function contextPlan(index: readonly IndexEntry[]): ContextPlan {
  const indexTokens = index.reduce((sum, entry) => sum + entry.skeletonTokens, 0);
  return { mode: indexTokens <= FULL_INDEX_CEILING_TOKENS ? 'full' : 'retrieve', indexTokens };
}

export async function phaseA(query: string, index: readonly IndexEntry[], embedder: Embedder): Promise<{ hits: Scored[]; tokens: number }> {
  const queryVector = await embedder.embed(query);
  const ranked = index
    .map((entry) => {
      const similarity = Math.max(0, cosine(queryVector, entry.embedding));
      return { entry, similarity, score: rankScore(similarity, entry.usageCount, entry.lighthouse) };
    })
    .sort((a, b) => b.score - a.score || a.entry.skeleton.id.localeCompare(b.entry.skeleton.id));

  const hits: Scored[] = [];
  let tokens = 0;
  for (const candidate of ranked) {
    // Zero score means no lexical or semantic signal. Padding with it would present unrelated sections as results.
    if (candidate.score <= 0 || hits.length >= PHASE_A_LIMIT) break;
    // Over budget means stop, not skip ahead: the agent edits what it already has.
    if (tokens + candidate.entry.skeletonTokens > SKELETON_TOKEN_BUDGET) break;
    hits.push(candidate);
    tokens += candidate.entry.skeletonTokens;
  }
  return { hits, tokens };
}

export interface PhaseBResult {
  bodies: { id: string; body: string; tokens: number }[];
  tokens: number;
}

/**
 * Phase B: full bodies for the named edit targets only. Targets must come from phase A's result,
 * there must be 1–4 of them, and the total must fit BODY_TOKEN_BUDGET. An over-budget request throws
 * rather than truncating a body, because a half-body is not a usable edit target.
 */
export function phaseB(targetIds: readonly string[], index: readonly IndexEntry[], shown: readonly Scored[]): PhaseBResult {
  if (targetIds.length < 1 || targetIds.length > PHASE_B_LIMIT) throw new Error(`Phase B takes 1–${PHASE_B_LIMIT} targets; got ${targetIds.length}.`);
  const shownIds = new Set(shown.map((hit) => hit.entry.skeleton.id));
  const byId = new Map(index.map((entry) => [entry.skeleton.id, entry]));
  const bodies: PhaseBResult['bodies'] = [];
  let tokens = 0;
  for (const id of new Set(targetIds)) {
    if (!shownIds.has(id)) throw new Error(`Phase B target "${id}" was not returned by phase A.`);
    const entry = byId.get(id);
    if (!entry) throw new Error(`Phase B target "${id}" is not in the index.`);
    if (tokens + entry.bodyTokens > BODY_TOKEN_BUDGET) throw new Error(`Phase B body budget ${BODY_TOKEN_BUDGET} exceeded at "${id}".`);
    bodies.push({ id, body: entry.body, tokens: entry.bodyTokens });
    tokens += entry.bodyTokens;
  }
  return { bodies, tokens };
}
