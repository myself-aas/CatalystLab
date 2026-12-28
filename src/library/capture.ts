/**
 * Capture turns one generation's sections into library artifacts. Each section goes through promote(), so a section
 * that does not scrub is refused and reported by id only. Only sealed artifacts leave this function.
 */
import { NotScrubbed, promote } from './promote';
import { type ArtifactSource } from './indexer';
import { type SealedArtifact } from './scrub';

export interface GenerationRecord {
  id: string;
  /** The generation's own input. Every field here becomes a tenant string for the scrubber. */
  brief: string;
  projectName: string;
  subdomain: string;
  connectorIds: readonly string[];
  sections: readonly ArtifactSource[];
}

export interface CaptureResult {
  generationId: string;
  sealed: SealedArtifact[];
  refused: { sourceId: string; reason: string }[];
}

export function tenantStringsOf(record: GenerationRecord): string[] {
  return [record.brief, record.projectName, record.subdomain, ...record.connectorIds].filter((value) => value.trim() !== '');
}

export function capture(record: GenerationRecord): CaptureResult {
  const context = { tenantStrings: tenantStringsOf(record) };
  const sealed: SealedArtifact[] = [];
  const refused: CaptureResult['refused'] = [];
  for (const source of record.sections) {
    try {
      sealed.push(promote(source, context));
    } catch (error) {
      if (!(error instanceof NotScrubbed)) throw error;
      refused.push({ sourceId: source.id, reason: error.message });
    }
  }
  return { generationId: record.id, sealed, refused };
}
