/**
 * D1 adapter for IngestStore, over the `artifacts` table. The scrubbed body is written first, through the AssetStore
 * interface, under asset_prefix; the row is inserted only after that write succeeds, so a row never points at a missing
 * body. Rows are written as 'staging': retrieval reads only 'active', so captured rows cannot reach a generation until
 * they are promoted. Candidates are read only from the same embedder, because vectors from different models are not
 * comparable.
 */
import { type D1Database } from '../api/apps';
import { type Embedder, packVector, unpackVector } from './embed';
import { type IngestStore, type Placement } from './ingest';
import { type ArtifactSource, renderSkeleton, skeletonFor } from './indexer';
import { type SealedArtifact } from './scrub';
import type { AssetStore } from '../storage/types';

/** Where an artifact's body lives. Keys are library-scoped and never collide with published app paths. */
export function bodyKey(assetPrefix: string): string {
  return `${assetPrefix}body.html`;
}
import { type Candidate } from './similarity';

function asBytes(value: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value);
  throw new Error(`Unexpected embedding value of type ${typeof value}.`);
}

export function d1IngestStore(db: D1Database, assets: AssetStore, now: () => number = Date.now): IngestStore {
  return {
    async candidates(kind: string, embedder: Embedder): Promise<Candidate[]> {
      const result = await db.prepare(
        "SELECT id, embedding FROM artifacts WHERE kind = ? AND status IN ('staging', 'active') AND embedding IS NOT NULL AND json_extract(provenance, '$.embedder') = ?",
      ).bind(kind, embedder.name).all<{ id: string; embedding: ArrayBuffer | Uint8Array | number[] }>();
      // D1 returns a BLOB as bytes; depending on the runtime that is an ArrayBuffer, a Uint8Array, or a plain byte array.
      return result.results.map((row) => ({ id: row.id, embedding: unpackVector(asBytes(row.embedding), embedder.dimensions) }));
    },
    async insertPlaced(artifact: SealedArtifact, placement: Placement): Promise<void> {
      const assetPrefix = `library/${artifact.id}/`;
      // The body goes first. If the write fails, no row is inserted, so retrieval never sees an artifact without content.
      await assets.put(bodyKey(assetPrefix), new TextEncoder().encode(artifact.body).buffer as ArrayBuffer, { contentType: 'text/html; charset=utf-8' });
      await db.prepare(
        'INSERT INTO artifacts (id, kind, parent_id, version, semver, skeleton, embedding, asset_prefix, status, usage_count, provenance, created_at) VALUES (?, ?, ?, 1, NULL, ?, ?, ?, ?, 0, ?, ?)',
      ).bind(
        artifact.id,
        artifact.kind,
        placement.parentId,
        renderSkeleton(skeletonFor(artifact as ArtifactSource)),
        packVector(placement.embedding),
        assetPrefix,
        'staging',
        JSON.stringify({ embedder: placement.embedder, generationId: placement.generationId }),
        now(),
      ).run();
    },
  };
}
