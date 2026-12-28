/**
 * Capture into the library, with the similarity rule in the path. Each section is scrubbed (promote), embedded from its
 * canonical skeleton, compared against the same kind embedded by the same embedder, and written through insertArtifact,
 * the only sealed write. A near-duplicate is written as a variant of its match (parentId set), never as a sibling.
 *
 * The embedding text leaves out the artifact id. The id is unique per generation, so including it would make identical
 * sections look different.
 */
import { type Embedder } from './embed';
import { type ArtifactSource, renderSkeleton, skeletonFor } from './indexer';
import { type GenerationRecord, tenantStringsOf } from './capture';
import { insertArtifact, NotScrubbed, promote } from './promote';
import { type SealedArtifact } from './scrub';
import { type Candidate, type Decision, decide } from './similarity';

export interface Placement {
  parentId: string | null;
  embedding: Float32Array;
  decision: Decision;
  generationId: string;
  embedder: string;
}

/** Same-kind candidates embedded by `embedder` (never mixed across models), and the placed write. */
export interface IngestStore {
  candidates(kind: string, embedder: Embedder): Promise<Candidate[]>;
  insertPlaced(artifact: SealedArtifact, placement: Placement): Promise<void>;
}

export interface IngestResult {
  generationId: string;
  inserted: { id: string; parentId: string | null }[];
  variants: { id: string; parentId: string; similarity: number }[];
  refused: { sourceId: string; reason: string }[];
}

export interface IngestOptions {
  store: IngestStore;
  embedder: Embedder;
}

/** Text the embedder sees: the canonical skeleton with the per-generation id removed. */
export function embeddingText(source: ArtifactSource | SealedArtifact): string {
  return renderSkeleton({ ...skeletonFor(source as ArtifactSource), id: '' });
}

export async function ingest(record: GenerationRecord, options: IngestOptions): Promise<IngestResult> {
  const context = { tenantStrings: tenantStringsOf(record) };
  const result: IngestResult = { generationId: record.id, inserted: [], variants: [], refused: [] };
  for (const source of record.sections) {
    let sealed: SealedArtifact;
    try {
      sealed = promote(source, context);
    } catch (error) {
      if (!(error instanceof NotScrubbed)) throw error;
      result.refused.push({ sourceId: source.id, reason: error.message });
      continue;
    }
    const embedding = await options.embedder.embed(embeddingText(sealed));
    const library = await options.store.candidates(sealed.kind, options.embedder);
    const decision = decide(embedding, library, options.embedder.similarityThreshold);
    const parentId = decision.action === 'variant' ? decision.parentId : null;
    await insertArtifact(sealed, {
      insert: (artifact) => options.store.insertPlaced(artifact, { parentId, embedding, decision, generationId: record.id, embedder: options.embedder.name }),
    });
    if (decision.action === 'variant') result.variants.push({ id: sealed.id, parentId: decision.parentId, similarity: decision.similarity });
    else result.inserted.push({ id: sealed.id, parentId: null });
  }
  return result;
}

/** In-memory store for tests and tooling. */
export function memoryIngestStore(): IngestStore & { rows: { artifact: SealedArtifact; placement: Placement }[] } {
  const rows: { artifact: SealedArtifact; placement: Placement }[] = [];
  return {
    rows,
    async candidates(kind: string, embedder: Embedder): Promise<Candidate[]> {
      return rows
        .filter((row) => row.artifact.kind === kind && row.placement.embedder === embedder.name)
        .map((row) => ({ id: row.artifact.id, embedding: row.placement.embedding }));
    },
    async insertPlaced(artifact: SealedArtifact, placement: Placement): Promise<void> {
      rows.push({ artifact, placement });
    },
  };
}
