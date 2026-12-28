import { estimateTokens } from './tokens';

export type ArtifactKind = 'template' | 'section' | 'component' | 'css' | 'ops';
export type ArtifactStatus = 'staging' | 'active' | 'dormant' | 'demoted';

/** Full artifact as authored. Only the skeleton is shown in phase A; `body` is returned only in phase B. */
export interface ArtifactSource {
  id: string;
  kind: ArtifactKind;
  tags: string[];
  tree: string;
  classes: string[];
  tokensUsed: string[];
  props: Record<string, string>;
  loc: number;
  weightKb: number;
  variantOf: string | null;
  body: string;
  status?: ArtifactStatus;
  usageCount?: number;
  lighthouse?: number | null;
}

/** The ~120-token signature from the plan (Phase 8, step 2). */
export interface Skeleton {
  id: string;
  kind: ArtifactKind;
  tags: string[];
  tree: string;
  classes: string[];
  tokensUsed: string[];
  props: Record<string, string>;
  loc: number;
  weightKb: number;
  variantOf: string | null;
}

const ID_PATTERN = /^[a-z0-9]+(\.[a-z0-9-]+)*$/;
const KINDS: readonly ArtifactKind[] = ['template', 'section', 'component', 'css', 'ops'];

/** Rejects malformed sources at index time so a bad artifact cannot reach retrieval. */
export function validateSource(source: ArtifactSource): void {
  if (!ID_PATTERN.test(source.id)) throw new Error(`Artifact id "${source.id}" must be dot-separated lowercase segments.`);
  if (!KINDS.includes(source.kind)) throw new Error(`Artifact "${source.id}" has unknown kind "${source.kind}".`);
  if (!Number.isInteger(source.loc) || source.loc < 0) throw new Error(`Artifact "${source.id}" needs a non-negative integer loc.`);
  if (!Number.isFinite(source.weightKb) || source.weightKb < 0) throw new Error(`Artifact "${source.id}" needs a non-negative weightKb.`);
  if (source.variantOf !== null && !ID_PATTERN.test(source.variantOf)) throw new Error(`Artifact "${source.id}" has an invalid variantOf.`);
  if (source.lighthouse !== undefined && source.lighthouse !== null && (!Number.isInteger(source.lighthouse) || source.lighthouse < 0 || source.lighthouse > 100)) {
    throw new Error(`Artifact "${source.id}" lighthouse must be an integer 0–100 or null.`);
  }
}

/** Projects an artifact onto its skeleton. Bodies, usage and scores never enter the skeleton. */
export function skeletonFor(source: ArtifactSource): Skeleton {
  validateSource(source);
  return {
    id: source.id,
    kind: source.kind,
    tags: source.tags.map((tag) => tag.toLowerCase()).sort(),
    tree: source.tree,
    classes: [...source.classes],
    tokensUsed: [...source.tokensUsed],
    props: { ...source.props },
    loc: source.loc,
    weightKb: source.weightKb,
    variantOf: source.variantOf,
  };
}

/** Canonical text used for both the stored skeleton column and the embedding input. */
export function renderSkeleton(skeleton: Skeleton): string {
  return JSON.stringify(skeleton);
}

export function skeletonTokens(skeleton: Skeleton): number {
  return estimateTokens(renderSkeleton(skeleton));
}
