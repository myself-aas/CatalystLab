/**
 * The only path into the shared library. promote() scrubs an artifact and re-checks it at the boundary; it throws
 * NotScrubbed on any leak. insertArtifact() accepts a SealedArtifact and nothing else, so an unscrubbed insert does not
 * compile. The runtime check is a second line for untyped callers.
 */
import { type ArtifactSource } from './indexer';
import { type ScrubContext, type SealedArtifact, assertClean, isScrubbed, scrubArtifact } from './scrub';

export interface LibraryStore {
  insert(artifact: SealedArtifact): Promise<void>;
}

export class NotScrubbed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotScrubbed';
  }
}

/** Scrubs, then re-checks the scrubbed output. Returns a sealed artifact or throws NotScrubbed. Never returns a leak. */
export function promote(source: ArtifactSource, context: ScrubContext): SealedArtifact {
  const result = scrubArtifact(source, context);
  if (!result.ok) throw new NotScrubbed(`refusing to promote: ${result.violations.map((v) => `${v.field}:${v.check}`).join(', ')}`);
  const leaks = assertClean(result.artifact, context);
  if (leaks.length > 0) throw new NotScrubbed(`refusing to promote: ${leaks.map((l) => `${l.field}:${l.check}`).join(', ')}`);
  return result.artifact;
}

export async function insertArtifact(artifact: SealedArtifact, store: LibraryStore): Promise<void> {
  if (!isScrubbed(artifact)) throw new NotScrubbed('refusing to insert an artifact that was not sealed by the scrubber');
  await store.insert(artifact);
}
