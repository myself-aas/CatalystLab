/**
 * Near-duplicate control at capture. A candidate whose embedding is at or above the merge threshold of an existing
 * artifact of the same kind is recorded as a variant of that artifact, not as a new sibling. Without this, capture at
 * volume fills the library with near-identical heroes and retrieval quality collapses.
 *
 * The threshold (0.9) is a chosen starting point, NOT calibrated. Calibration needs production embeddings and real
 * captured artifacts, which the sandbox cannot produce. Tests here prove the rule and its plumbing with the offline
 * hashing embedder; they say nothing about retrieval quality at 0.9.
 */
import { cosine } from './embed';

export const SIMILARITY_MERGE_THRESHOLD = 0.9;

export interface Candidate {
  id: string;
  embedding: Float32Array;
}

export type Decision =
  | { action: 'insert' }
  | { action: 'variant'; parentId: string; similarity: number };

/**
 * Best match wins; ties break on the lower id so the decision is deterministic. Throws on a threshold outside (0, 1]:
 * a threshold of 0 would merge everything, and anything above 1 would merge nothing.
 */
export function decide(candidate: Float32Array, library: readonly Candidate[], threshold = SIMILARITY_MERGE_THRESHOLD): Decision {
  if (!(threshold > 0 && threshold <= 1)) throw new Error(`similarity threshold must be in (0, 1]; got ${threshold}`);
  let best: Candidate | null = null;
  let bestScore = -Infinity;
  for (const entry of library) {
    const score = cosine(candidate, entry.embedding);
    if (score > bestScore || (score === bestScore && best !== null && entry.id < best.id)) {
      best = entry;
      bestScore = score;
    }
  }
  if (best !== null && bestScore >= threshold) return { action: 'variant', parentId: best.id, similarity: bestScore };
  return { action: 'insert' };
}
