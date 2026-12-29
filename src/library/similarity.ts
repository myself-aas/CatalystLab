/**
 * Near-duplicate control at capture. A candidate whose embedding is at or above the threshold of an existing artifact
 * of the same kind is recorded as a variant of that artifact, not as a new sibling. The threshold belongs to the
 * embedder (Embedder.similarityThreshold), never to this rule: the same number means different things for different
 * vectors. The caller passes it in.
 */
import { cosine } from './embed';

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
export function decide(candidate: Float32Array, library: readonly Candidate[], threshold: number): Decision {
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
