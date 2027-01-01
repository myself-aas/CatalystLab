import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { parseManifest, type AgentManifest } from '../../src/agents/manifest';
import { toolMeta } from '../../src/agents/toolCatalog';
import type { AgentDb } from './db';
import { createAgent, type AgentRow, type Outcome } from './repository';
import {
  agents, agentVersions, auditEvents, marketplaceListings, memberships,
  type MarketplaceCostTier, type MarketplaceListingStatus, type Role,
} from '../db/agentSchema';

/**
 * Marketplace persistence leg — D7 (WS-04/Plan 06 remainder).
 *
 * The template registry/gallery/clone-to-draft shipped on a code
 * registry; this service persists workspace marketplace listings:
 * a pinned published agent version offered for review and cloning.
 * Publisher-review flow: draft → pending_review → approved/rejected,
 * decided by a workspace reviewer who is not the publisher.
 * Cost disclosure is derived server-side from the pinned manifest
 * (consequential tools, model use, or neither) and snapshotted at
 * submission, going beyond the scope/approval labels the registry
 * preview already shows.
 */

export type { MarketplaceCostTier, MarketplaceListingStatus };

export interface MarketplaceListingSummary {
  id: string;
  workspaceId: string;
  publisherId: string;
  sourceAgentId: string;
  sourceVersion: number;
  title: string;
  description: string;
  category: string;
  status: MarketplaceListingStatus;
  costTier: MarketplaceCostTier;
  usesConsequentialTools: boolean;
  costDisclosure: string;
  reviewerId: string | null;
  reviewedAt: Date | null;
  reviewNote: string;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateListingInput {
  agentId: string;
  /** Published version to pin; defaults to the agent's latest published version. */
  version?: number;
  title: string;
  description?: string;
  category?: string;
}

export interface UpdateListingInput {
  title?: string;
  description?: string;
  category?: string;
  /** Re-pin to another published version (draft/rejected listings only). */
  version?: number;
}

export type ListingReviewDecision = 'approved' | 'rejected';

const COST_DISCLOSURE: Record<MarketplaceCostTier, string> = {
  consequential:
    'May perform consequential actions that require approval, and runs use a language model billed by your model provider — not by CatalystLab.',
  model:
    'Uses a language model at run time. Runs are billed by your model provider at their rates — not by CatalystLab.',
  none:
    'No model or live-tool costs: this listing runs on mock/simulation tools only.',
};

/** Derive the cost snapshot from a pinned manifest. Pure; unit-testable. */
export function deriveCostDisclosure(manifest: AgentManifest): {
  costTier: MarketplaceCostTier;
  usesConsequentialTools: boolean;
  costDisclosure: string;
} {
  const usesConsequentialTools = manifest.tools.some(
    (grant) => toolMeta(grant.toolId)?.consequential === true,
  );
  const usesModel = manifest.workflow.nodes.some((node) => node.kind === 'llm');
  const costTier: MarketplaceCostTier = usesConsequentialTools
    ? 'consequential'
    : usesModel
      ? 'model'
      : 'none';
  return { costTier, usesConsequentialTools, costDisclosure: COST_DISCLOSURE[costTier] };
}

async function findWorkspaceRole(db: AgentDb, userId: string, workspaceId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function auditListing(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  listingId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType: 'marketplace_listing',
    targetId: listingId,
    detail,
  });
}

function stateIssue<T>(message: string): Outcome<T> {
  // Listing state codes are service-local, not manifest IssueCodes; the
  // wire shape ({ code, message }) matches either way.
  return { kind: 'invalid', issues: [{ code: 'listing_state', message }] } as unknown as Outcome<T>;
}

async function findListing(
  db: AgentDb,
  workspaceId: string,
  listingId: string,
): Promise<MarketplaceListingSummary | null> {
  const [row] = await db
    .select()
    .from(marketplaceListings)
    .where(and(
      eq(marketplaceListings.id, listingId),
      eq(marketplaceListings.workspaceId, workspaceId),
      isNull(marketplaceListings.deletedAt),
    ))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    publisherId: row.publisherId,
    sourceAgentId: row.sourceAgentId,
    sourceVersion: row.sourceVersion,
    title: row.title,
    description: row.description,
    category: row.category,
    status: row.status,
    costTier: row.costTier,
    usesConsequentialTools: row.usesConsequentialTools,
    costDisclosure: row.costDisclosure,
    reviewerId: row.reviewerId,
    reviewedAt: row.reviewedAt,
    reviewNote: row.reviewNote,
    submittedAt: row.submittedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Resolve the manifest for a pinned (agent, version) inside the workspace. */
async function pinnedManifest(
  db: AgentDb,
  workspaceId: string,
  agentId: string,
  version: number,
): Promise<AgentManifest | null> {
  const [agent] = await db
    .select({ id: agents.id })
    .from(agents)
    .where(and(
      eq(agents.id, agentId),
      eq(agents.workspaceId, workspaceId),
      isNull(agents.archivedAt),
    ))
    .limit(1);
  if (!agent) return null;
  const [row] = await db
    .select({ manifest: agentVersions.manifest })
    .from(agentVersions)
    .where(and(eq(agentVersions.agentId, agentId), eq(agentVersions.version, version)))
    .limit(1);
  return row?.manifest ?? null;
}

export async function createListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  input: CreateListingInput,
): Promise<Outcome<MarketplaceListingSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };

  const [agent] = await db
    .select({ latestVersion: agents.latestVersion })
    .from(agents)
    .where(and(
      eq(agents.id, input.agentId),
      eq(agents.workspaceId, workspaceId),
      isNull(agents.archivedAt),
    ))
    .limit(1);
  if (!agent) return { kind: 'missing' };
  const version = input.version ?? agent.latestVersion;
  if (version === null || version === undefined) {
    return stateIssue('Publish the agent before listing it in the marketplace.');
  }
  const manifest = await pinnedManifest(db, workspaceId, input.agentId, version);
  if (!manifest) return { kind: 'missing' };

  const existing = await db
    .select({ id: marketplaceListings.id })
    .from(marketplaceListings)
    .where(and(
      eq(marketplaceListings.workspaceId, workspaceId),
      eq(marketplaceListings.sourceAgentId, input.agentId),
      eq(marketplaceListings.sourceVersion, version),
      isNull(marketplaceListings.deletedAt),
    ))
    .limit(1);
  if (existing.length > 0) return { kind: 'conflict' };

  const id = randomUUID();
  const cost = deriveCostDisclosure(manifest);
  await db.insert(marketplaceListings).values({
    id,
    workspaceId,
    publisherId: userId,
    sourceAgentId: input.agentId,
    sourceVersion: version,
    title: input.title,
    description: input.description ?? '',
    category: input.category ?? 'General',
    status: 'draft',
    ...cost,
  });
  await auditListing(db, workspaceId, userId, 'marketplace.listing.created', id, {
    agentId: input.agentId, version, costTier: cost.costTier,
  });
  const created = await findListing(db, workspaceId, id);
  return created ? { kind: 'ok', value: created } : { kind: 'missing' };
}

export async function listListings(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  agentId?: string,
): Promise<Outcome<MarketplaceListingSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db
    .select({ id: marketplaceListings.id })
    .from(marketplaceListings)
    .where(and(
      eq(marketplaceListings.workspaceId, workspaceId),
      isNull(marketplaceListings.deletedAt),
      ...(agentId ? [eq(marketplaceListings.sourceAgentId, agentId)] : []),
    ))
    .orderBy(desc(marketplaceListings.updatedAt));
  const listings: MarketplaceListingSummary[] = [];
  for (const row of rows) {
    const listing = await findListing(db, workspaceId, row.id);
    if (listing) listings.push(listing);
  }
  return { kind: 'ok', value: listings };
}

export async function getListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
): Promise<Outcome<MarketplaceListingSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const listing = await findListing(db, workspaceId, listingId);
  return listing ? { kind: 'ok', value: listing } : { kind: 'missing' };
}

function canManage(listing: MarketplaceListingSummary, userId: string, role: Role): boolean {
  return listing.publisherId === userId || role === 'owner';
}

export async function updateListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
  input: UpdateListingInput,
): Promise<Outcome<MarketplaceListingSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const listing = await findListing(db, workspaceId, listingId);
  if (!listing) return { kind: 'missing' };
  if (!canManage(listing, userId, role)) return { kind: 'forbidden' };
  if (listing.status !== 'draft' && listing.status !== 'rejected') {
    return stateIssue(`A ${listing.status} listing cannot be edited; withdraw it first.`);
  }

  const patch: Partial<{
    title: string; description: string; category: string; sourceVersion: number;
    costTier: MarketplaceCostTier; usesConsequentialTools: boolean; costDisclosure: string;
    updatedAt: Date;
  }> = { updatedAt: new Date() };
  if (input.title !== undefined) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.category !== undefined) patch.category = input.category;
  if (input.version !== undefined && input.version !== listing.sourceVersion) {
    const manifest = await pinnedManifest(db, workspaceId, listing.sourceAgentId, input.version);
    if (!manifest) return { kind: 'missing' };
    patch.sourceVersion = input.version;
    Object.assign(patch, deriveCostDisclosure(manifest));
  }
  await db.update(marketplaceListings).set(patch).where(eq(marketplaceListings.id, listingId));
  await auditListing(db, workspaceId, userId, 'marketplace.listing.updated', listingId, {
    version: patch.sourceVersion ?? listing.sourceVersion,
  });
  const updated = await findListing(db, workspaceId, listingId);
  return updated ? { kind: 'ok', value: updated } : { kind: 'missing' };
}

export async function submitListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
): Promise<Outcome<MarketplaceListingSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const listing = await findListing(db, workspaceId, listingId);
  if (!listing) return { kind: 'missing' };
  if (!canManage(listing, userId, role)) return { kind: 'forbidden' };
  if (listing.status !== 'draft' && listing.status !== 'rejected') {
    return stateIssue(`A ${listing.status} listing cannot be submitted for review.`);
  }
  // Re-derive the cost snapshot at submission so disclosure reflects the
  // catalog as of review time, not as of draft creation.
  const manifest = await pinnedManifest(db, workspaceId, listing.sourceAgentId, listing.sourceVersion);
  if (!manifest) return { kind: 'missing' };
  const cost = deriveCostDisclosure(manifest);
  const now = new Date();
  await db.update(marketplaceListings)
    .set({ status: 'pending_review', submittedAt: now, reviewerId: null, reviewedAt: null, reviewNote: '', updatedAt: now, ...cost })
    .where(eq(marketplaceListings.id, listingId));
  await auditListing(db, workspaceId, userId, 'marketplace.listing.submitted', listingId, {
    version: listing.sourceVersion, costTier: cost.costTier,
  });
  const submitted = await findListing(db, workspaceId, listingId);
  return submitted ? { kind: 'ok', value: submitted } : { kind: 'missing' };
}

export async function withdrawListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
): Promise<Outcome<MarketplaceListingSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const listing = await findListing(db, workspaceId, listingId);
  if (!listing) return { kind: 'missing' };
  if (!canManage(listing, userId, role)) return { kind: 'forbidden' };
  if (listing.status !== 'pending_review' && listing.status !== 'approved') {
    return stateIssue(`A ${listing.status} listing cannot be withdrawn.`);
  }
  await db.update(marketplaceListings)
    .set({ status: 'withdrawn', updatedAt: new Date() })
    .where(eq(marketplaceListings.id, listingId));
  await auditListing(db, workspaceId, userId, 'marketplace.listing.withdrawn', listingId, {
    previousStatus: listing.status,
  });
  const withdrawn = await findListing(db, workspaceId, listingId);
  return withdrawn ? { kind: 'ok', value: withdrawn } : { kind: 'missing' };
}

export async function deleteListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
): Promise<Outcome<null>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const listing = await findListing(db, workspaceId, listingId);
  if (!listing) return { kind: 'missing' };
  if (!canManage(listing, userId, role)) return { kind: 'forbidden' };
  if (listing.status === 'pending_review' || listing.status === 'approved') {
    return stateIssue(`A ${listing.status} listing cannot be deleted; withdraw it first.`);
  }
  await db.update(marketplaceListings)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(marketplaceListings.id, listingId));
  await auditListing(db, workspaceId, userId, 'marketplace.listing.deleted', listingId, {
    previousStatus: listing.status,
  });
  return { kind: 'ok', value: null };
}

export async function reviewListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
  input: { decision: ListingReviewDecision; note?: string },
): Promise<Outcome<MarketplaceListingSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const listing = await findListing(db, workspaceId, listingId);
  if (!listing) return { kind: 'missing' };
  // Publisher-review: the publisher never reviews their own listing,
  // even with the owner role — a second workspace member decides.
  if (listing.publisherId === userId) return { kind: 'forbidden' };
  if (listing.status !== 'pending_review') {
    return stateIssue(`A ${listing.status} listing is not awaiting review.`);
  }
  const now = new Date();
  await db.update(marketplaceListings)
    .set({
      status: input.decision,
      reviewerId: userId,
      reviewedAt: now,
      reviewNote: input.note ?? '',
      updatedAt: now,
    })
    .where(eq(marketplaceListings.id, listingId));
  await auditListing(db, workspaceId, userId, 'marketplace.listing.reviewed', listingId, {
    decision: input.decision,
    previousStatus: listing.status,
  });
  const reviewed = await findListing(db, workspaceId, listingId);
  return reviewed ? { kind: 'ok', value: reviewed } : { kind: 'missing' };
}

/**
 * Clone an approved listing into the caller's own workspace as a new
 * draft agent (deep clone of the pinned manifest; the source agent is
 * never mutated). createAgent resolves the caller's personal
 * workspace, which is the marketplace semantics we want.
 */
export async function cloneListing(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  listingId: string,
): Promise<Outcome<AgentRow>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const listing = await findListing(db, workspaceId, listingId);
  if (!listing) return { kind: 'missing' };
  if (listing.status !== 'approved') {
    return stateIssue(`A ${listing.status} listing cannot be cloned; only approved listings can.`);
  }
  const manifest = await pinnedManifest(db, workspaceId, listing.sourceAgentId, listing.sourceVersion);
  if (!manifest) return { kind: 'missing' };
  const parsed = parseManifest(manifest);
  if (!parsed.ok) {
    return stateIssue(
      `Pinned manifest failed validation: ${parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
    );
  }
  const cloned = await createAgent(db, userId, structuredClone(parsed.manifest));
  if (cloned.kind !== 'ok') return cloned;
  await auditListing(db, workspaceId, userId, 'marketplace.listing.cloned', listingId, {
    agentId: listing.sourceAgentId,
    version: listing.sourceVersion,
    clonedAgentId: cloned.value.id,
  });
  return cloned;
}
