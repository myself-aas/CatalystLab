/**
 * The only path into the shared library. It accepts a scrubbed artifact and nothing else: the seal is set by scrubArtifact,
 * and the artifact is re-checked here at the boundary before the insert.
 */
import { type ScrubContext, type ScrubbedArtifact, assertClean, isScrubbed } from './scrub';

export interface LibraryStore {
  insert(artifact: ScrubbedArtifact): Promise<void>;
}

export class NotScrubbed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotScrubbed';
  }
}

export async function promote(artifact: unknown, store: LibraryStore, context: ScrubContext): Promise<'inserted'> {
  if (!isScrubbed(artifact)) throw new NotScrubbed('refusing to promote an artifact that did not pass the scrubber');
  const leaks = assertClean(artifact, context);
  if (leaks.length > 0) throw new NotScrubbed(`refusing to promote: ${leaks.map((l) => `${l.field}:${l.check}`).join(', ')}`);
  await store.insert(artifact);
  return 'inserted';
}
