/**
 * Capture into the library, with the similarity rule in the path. Each section is scrubbed (promote), embedded from its
 * canonical skeleton, compared against active artifacts of the same kind, and then written through insertArtifact, the
 * only sealed write. A near-duplicate is written as a variant of its match (parentId set), never as a sibling.
 */
import { type Embedder } from './embed';
import { type ArtifactSource, renderSkeleton, skeletonFor } from './indexer';
import { insertArtifact, NotScrubbed, promote } from './promote';
import { type GenerationRecord, tenantStringsOf } from './capture';
import { type Candidate, type Decision, SIMILARITY_MERGE_THRESHOLD, decide } from './similarity';
import { type SealedArtifact } from './scrub';

export interface Placement {
  parentId: string | null;
  embedding: Float32Array;
  decision: Decision;
}

/** Same-kind candidates the rule compares against, and the placed write. The seal check stays in insertArtifact. */
export interface IngestStore {
  candidates(kind: string): Promise<Candidate[]>;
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
  threshold?: number;
}

export async function ingest(record: GenerationRecord, options: IngestOptions): Promise<IngestResult> {
  const context = { tenantStrings: tenantStringsOf(record) };
  const threshold = options.threshold ?? SIMILARITY_MERGE_THRESHOLD;
  const result: IngestResult = { generationId: record.id, inserted: [], variants: [], refused: [] };
  for (const source of record.sections) {
    let sealed: SealedArtifact;
    try {
      sealed = promote(source as ArtifactSource, context);
    } catch (error) {
      if (!(error instanceof NotScrubbed)) throw error;
      result.refused.push({ sourceId: source.id, reason: error.message });
      continue;
    }
    const embedding = options.embedder.embed(renderSkeleton(skeletonFor(sealed)));
    const library = await options.store.candidates(sealed.kind);
    const decision = decide(embedding, library, threshold);
    const parentId = decision.action === 'variant' ? decision.parentId : null;
    await insertArtifact(sealed, { insert: (artifact) => options.store.insertPlaced(artifact, { parentId, embedding, decision }) });
    if (decision.action === 'variant') result.variants.push({ id: sealed.id, parentId: decision.parentId, similarity: decision.similarity });
    else result.inserted.push({ id: sealed.id, parentId: null });
  }
  return result;
}

/** In-memory store for tests and tooling. The D1 adapter is not built yet; see the module note on what is consumed. */
export function memoryIngestStore(): IngestStore & { rows: { artifact: SealedArtifact; placement: Placement }[] } {
  const rows: { artifact: SealedArtifact; placement: Placement }[] = [];
  return {
    rows,
    async candidates(kind: string): Promise<Candidate[]> {
      return rows.filter((row) => row.artifact.kind === kind).map((row) => ({ id: row.artifact.id, embedding: row.placement.embedding }));
    },
    async insertPlaced(artifact: SealedArtifact, placement: Placement): Promise<void> {
      rows.push({ artifact, placement });
    },
  };
}

