import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull, max } from 'drizzle-orm';
import type { AgentManifest } from '../../src/agents/manifest';
import type { AgentDb } from './db';
import {
  agentProfiles, agentProfileVersions, agentVersions, agents, auditEvents, executionRuns, memberships, profilePins,
  type McpPin, type ProfileConfigSnapshot, type ProfileGrantSnapshot, type ProfilePinPurpose,
} from '../db/agentSchema';
import type { Outcome, Role } from './repository';

export type { ProfilePinPurpose };

export interface ProfileRow {
  id: string;
  agentId: string;
  workspaceId: string;
  name: string;
  description: string;
  latestVersionId: string | null;
  createdAt: Date;
}

export interface ProfileVersionRow {
  id: string;
  profileId: string;
  version: number;
  workerType: string;
  modelProvider: string;
  modelId: string;
  agentVersion: number;
  manifestDigest: string;
  configSha256: string;
  /** Immutable config snapshot (model, grants, MCP/skill pins) — D1 compare. */
  config: ProfileConfigSnapshot;
  createdAt: Date;
}

export interface ProfilePinRow {
  id: string;
  profileId: string;
  versionId: string;
  purpose: ProfilePinPurpose;
  createdAt: Date;
}

export type ProfileGrant = ProfileGrantSnapshot;

export type ProfileConfig = ProfileConfigSnapshot;

/**
 * Resolves the MCP pins to snapshot for an agent at version-creation
 * time. Injected so the Plan 03b default (empty pins) keeps working
 * unchanged; routes wire the real grant-based resolver (Plan 04).
 */
export type McpPinResolver = (
  db: AgentDb, workspaceId: string, agentId: string,
) => Promise<McpPin[]>;

const emptyMcpPins: McpPinResolver = async () => [];

const MAX_ACTIVE_PROFILES_PER_AGENT = 20;
export const PROFILE_WORKER_TYPE = 'in-process-simulation';

/** Canonical JSON: object keys sorted recursively, arrays kept in order. */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function manifestDigest(manifest: AgentManifest, grants: ProfileGrant[]): string {
  return sha256(canonicalStringify({ manifest, grants }));
}

export function profileConfigDigest(config: ProfileConfig): string {
  return sha256(canonicalStringify(config));
}

export function buildProfileConfig(
  manifest: AgentManifest, agentVersion: number, mcpPins: McpPin[] = [],
): ProfileConfig {
  return {
    workerType: PROFILE_WORKER_TYPE,
    model: { provider: manifest.model.provider, modelId: manifest.model.modelId },
    agentVersion,
    grants: manifest.tools
      .map((t) => ({ toolId: t.toolId, scopes: [...t.scopes] }))
      .sort((a, b) => (a.toolId < b.toolId ? -1 : a.toolId > b.toolId ? 1 : 0)),
    mcpPins,
    skillPins: [],
  };
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { cause?: { code?: string }; code?: string })?.cause?.code
    ?? (error as { code?: string })?.code;
  return code === '23505' || /unique|duplicate/i.test(error instanceof Error ? error.message : '');
}

interface ProfileAccess {
  workspaceId: string;
  latestVersion: number | null;
  role: Role;
}

/** Agent access through membership, mirroring repository.findAccess (private there). */
async function findProfileAccess(db: AgentDb, userId: string, agentId: string): Promise<ProfileAccess | null> {
  const [row] = await db
    .select({
      workspaceId: agents.workspaceId,
      latestVersion: agents.latestVersion,
      role: memberships.role,
    })
    .from(agents)
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, agents.workspaceId), eq(memberships.userId, userId)),
    )
    .where(and(eq(agents.id, agentId), isNull(agents.archivedAt)))
    .limit(1);
  return row ?? null;
}

function toProfileRow(row: typeof agentProfiles.$inferSelect): ProfileRow {
  return {
    id: row.id,
    agentId: row.agentId,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    latestVersionId: row.latestVersionId,
    createdAt: row.createdAt,
  };
}

function toVersionRow(row: typeof agentProfileVersions.$inferSelect): ProfileVersionRow {
  return {
    id: row.id,
    profileId: row.profileId,
    version: row.version,
    workerType: row.workerType,
    modelProvider: row.modelProvider,
    modelId: row.modelId,
    agentVersion: row.agentVersion,
    manifestDigest: row.manifestDigest,
    configSha256: row.configSha256,
    config: row.config,
    createdAt: row.createdAt,
  };
}

function toPinRow(row: typeof profilePins.$inferSelect): ProfilePinRow {
  return {
    id: row.id,
    profileId: row.profileId,
    versionId: row.versionId,
    purpose: row.purpose,
    createdAt: row.createdAt,
  };
}

async function findProfile(
  db: AgentDb, agentId: string, profileId: string, includeDeleted: boolean,
): Promise<typeof agentProfiles.$inferSelect | null> {
  const conditions = [eq(agentProfiles.id, profileId), eq(agentProfiles.agentId, agentId)];
  if (!includeDeleted) conditions.push(isNull(agentProfiles.deletedAt));
  const [row] = await db.select().from(agentProfiles).where(and(...conditions)).limit(1);
  return row ?? null;
}

export async function createProfile(
  db: AgentDb, userId: string, agentId: string, input: { name: string; description: string },
): Promise<Outcome<ProfileRow>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  const existing = await db.select({ id: agentProfiles.id }).from(agentProfiles)
    .where(and(eq(agentProfiles.agentId, agentId), isNull(agentProfiles.deletedAt)));
  if (existing.length >= MAX_ACTIVE_PROFILES_PER_AGENT) return { kind: 'limit' };
  try {
    const [row] = await db.insert(agentProfiles).values({
      id: randomUUID(),
      agentId,
      workspaceId: access.workspaceId,
      name: input.name,
      description: input.description,
      createdBy: userId,
    }).returning();
    return { kind: 'ok', value: toProfileRow(row) };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: 'conflict' };
    throw error;
  }
}

export async function listProfiles(
  db: AgentDb, userId: string, agentId: string,
): Promise<Outcome<ProfileRow[]>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const rows = await db.select().from(agentProfiles)
    .where(and(eq(agentProfiles.agentId, agentId), isNull(agentProfiles.deletedAt)))
    .orderBy(desc(agentProfiles.createdAt));
  return { kind: 'ok', value: rows.map(toProfileRow) };
}

export async function renameProfile(
  db: AgentDb, userId: string, agentId: string, profileId: string,
  input: { name: string; description: string },
): Promise<Outcome<ProfileRow>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  try {
    const [updated] = await db.update(agentProfiles)
      .set({ name: input.name, description: input.description, updatedAt: new Date() })
      .where(and(
        eq(agentProfiles.id, profileId),
        eq(agentProfiles.agentId, agentId),
        isNull(agentProfiles.deletedAt),
      ))
      .returning();
    if (!updated) return { kind: 'missing' };
    return { kind: 'ok', value: toProfileRow(updated) };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: 'conflict' };
    throw error;
  }
}

export async function softDeleteProfile(
  db: AgentDb, userId: string, agentId: string, profileId: string,
): Promise<Outcome<null>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  const [updated] = await db.update(agentProfiles)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(agentProfiles.id, profileId),
      eq(agentProfiles.agentId, agentId),
      isNull(agentProfiles.deletedAt),
    ))
    .returning({ id: agentProfiles.id });
  if (!updated) return { kind: 'missing' };
  return { kind: 'ok', value: null };
}

/**
 * Snapshots the agent's latest published version as profile version N+1.
 * The profile row is locked inside the transaction and numbering is
 * max+1 under UNIQUE (profile_id, version); a race surfaces as conflict.
 * There is deliberately no update/delete-version path anywhere.
 */
export async function snapshotProfileVersion(
  db: AgentDb, userId: string, agentId: string, profileId: string,
  resolveMcpPins: McpPinResolver = emptyMcpPins,
): Promise<Outcome<ProfileVersionRow>> {
  try {
    return await db.transaction(async (tx) => {
      const access = await findProfileAccess(tx, userId, agentId);
      if (!access) return { kind: 'missing' } as Outcome<ProfileVersionRow>;
      if (access.role === 'viewer') return { kind: 'forbidden' } as Outcome<ProfileVersionRow>;
      const [profile] = await tx.select().from(agentProfiles)
        .where(and(
          eq(agentProfiles.id, profileId),
          eq(agentProfiles.agentId, agentId),
          isNull(agentProfiles.deletedAt),
        ))
        .limit(1)
        .for('update');
      if (!profile) return { kind: 'missing' } as Outcome<ProfileVersionRow>;
      if (access.latestVersion === null) return { kind: 'invalid', issues: [] } as Outcome<ProfileVersionRow>;
      const [published] = await tx.select({ manifest: agentVersions.manifest })
        .from(agentVersions)
        .where(and(eq(agentVersions.agentId, agentId), eq(agentVersions.version, access.latestVersion)))
        .limit(1);
      if (!published) return { kind: 'invalid', issues: [] } as Outcome<ProfileVersionRow>;
      const mcpPins = await resolveMcpPins(tx, access.workspaceId, agentId);
      const config = buildProfileConfig(published.manifest, access.latestVersion, mcpPins);
      const [maxRow] = await tx.select({ value: max(agentProfileVersions.version) })
        .from(agentProfileVersions)
        .where(eq(agentProfileVersions.profileId, profileId));
      const versionId = randomUUID();
      const [inserted] = await tx.insert(agentProfileVersions).values({
        id: versionId,
        profileId,
        workspaceId: access.workspaceId,
        version: (maxRow?.value ?? 0) + 1,
        workerType: config.workerType,
        modelProvider: config.model.provider,
        modelId: config.model.modelId,
        agentVersion: access.latestVersion,
        manifest: published.manifest,
        manifestDigest: manifestDigest(published.manifest, config.grants),
        grants: config.grants,
        config,
        configSha256: profileConfigDigest(config),
        createdBy: userId,
      }).returning();
      await tx.update(agentProfiles)
        .set({ latestVersionId: versionId, updatedAt: new Date() })
        .where(eq(agentProfiles.id, profileId));
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        workspaceId: access.workspaceId,
        actorId: userId,
        action: 'profile.versionCreated',
        targetType: 'agent_profile',
        targetId: profileId,
        detail: { version: inserted.version, agentVersion: access.latestVersion },
      });
      return { kind: 'ok', value: toVersionRow(inserted) } as Outcome<ProfileVersionRow>;
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: 'conflict' };
    throw error;
  }
}

export async function listProfileVersions(
  db: AgentDb, userId: string, agentId: string, profileId: string,
): Promise<Outcome<ProfileVersionRow[]>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (!(await findProfile(db, agentId, profileId, true))) return { kind: 'missing' };
  const rows = await db.select().from(agentProfileVersions)
    .where(eq(agentProfileVersions.profileId, profileId))
    .orderBy(asc(agentProfileVersions.version));
  return { kind: 'ok', value: rows.map(toVersionRow) };
}

export async function getProfileVersion(
  db: AgentDb, userId: string, agentId: string, profileId: string, versionId: string,
): Promise<Outcome<ProfileVersionRow>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (!(await findProfile(db, agentId, profileId, true))) return { kind: 'missing' };
  const [row] = await db.select().from(agentProfileVersions)
    .where(and(eq(agentProfileVersions.id, versionId), eq(agentProfileVersions.profileId, profileId)))
    .limit(1);
  if (!row) return { kind: 'missing' };
  return { kind: 'ok', value: toVersionRow(row) };
}

/** Run-start validation: a version id that belongs to this agent, with its digest. */
export async function resolveProfileVersionForAgent(
  db: AgentDb, agentId: string, versionId: string,
): Promise<{ id: string; manifestDigest: string } | null> {
  const [row] = await db.select({
    id: agentProfileVersions.id,
    manifestDigest: agentProfileVersions.manifestDigest,
  })
    .from(agentProfileVersions)
    .innerJoin(agentProfiles, eq(agentProfiles.id, agentProfileVersions.profileId))
    .where(and(eq(agentProfileVersions.id, versionId), eq(agentProfiles.agentId, agentId)))
    .limit(1);
  return row ?? null;
}

export async function createPin(
  db: AgentDb, userId: string, agentId: string, profileId: string, versionId: string, purpose: ProfilePinPurpose,
): Promise<Outcome<ProfilePinRow>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  if (!(await findProfile(db, agentId, profileId, false))) return { kind: 'missing' };
  const [version] = await db.select({ id: agentProfileVersions.id }).from(agentProfileVersions)
    .where(and(eq(agentProfileVersions.id, versionId), eq(agentProfileVersions.profileId, profileId)))
    .limit(1);
  if (!version) return { kind: 'missing' };
  try {
    const [row] = await db.insert(profilePins).values({
      id: randomUUID(), profileId, versionId, purpose, createdBy: userId,
    }).returning();
    return { kind: 'ok', value: toPinRow(row) };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: 'conflict' };
    throw error;
  }
}

export async function listPins(
  db: AgentDb, userId: string, agentId: string, profileId: string,
): Promise<Outcome<ProfilePinRow[]>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (!(await findProfile(db, agentId, profileId, true))) return { kind: 'missing' };
  const rows = await db.select().from(profilePins)
    .where(eq(profilePins.profileId, profileId))
    .orderBy(desc(profilePins.createdAt));
  return { kind: 'ok', value: rows.map(toPinRow) };
}

export async function deletePin(
  db: AgentDb, userId: string, agentId: string, profileId: string, pinId: string,
): Promise<Outcome<null>> {
  const access = await findProfileAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  // Scope first: a pin id from another agent's profile must not be
  // deletable through this path, so verify before deleting anything.
  if (!(await findProfile(db, agentId, profileId, true))) return { kind: 'missing' };
  const [deleted] = await db.delete(profilePins)
    .where(and(
      eq(profilePins.id, pinId),
      eq(profilePins.profileId, profileId),
    ))
    .returning({ id: profilePins.id });
  if (!deleted) return { kind: 'missing' };
  return { kind: 'ok', value: null };
}

export const DEFAULT_PROFILE_NAME = 'Default';

/**
 * The most recent profile version across all of an agent's profiles
 * (created_at desc, then version desc). This is the "latest" A11 allows
 * as a convenience at run creation — never resolved at replay time.
 */
export async function resolveLatestProfileVersionForAgent(
  db: AgentDb, agentId: string,
): Promise<{ id: string; manifestDigest: string } | null> {
  const [row] = await db.select({
    id: agentProfileVersions.id,
    manifestDigest: agentProfileVersions.manifestDigest,
  })
    .from(agentProfileVersions)
    .innerJoin(agentProfiles, eq(agentProfiles.id, agentProfileVersions.profileId))
    .where(eq(agentProfiles.agentId, agentId))
    .orderBy(desc(agentProfileVersions.createdAt), desc(agentProfileVersions.version))
    .limit(1);
  return row ?? null;
}

/**
 * Run-start pin resolution (D4 tightening of ADR ruling 6): every run
 * pins an immutable profile version. An explicit pin wins (callers
 * resolve it via resolveProfileVersionForAgent); otherwise the agent's
 * latest version is pinned; when the agent has never had a profile
 * version, a "Default" profile v1 is created from the run's own manifest
 * snapshot so the NOT NULL pin always holds. Auto-created versions carry
 * no MCP pins (the explicit snapshot path stays authoritative for those)
 * and are audited. Concurrent first-runs race on the unique name/version
 * constraints and fall back to re-resolving the winner's version.
 */
export async function resolveOrCreateRunPin(
  db: AgentDb,
  input: {
    userId: string;
    workspaceId: string;
    agentId: string;
    manifest: AgentManifest;
    agentVersion?: number | null;
  },
): Promise<{ id: string; manifestDigest: string }> {
  const existing = await resolveLatestProfileVersionForAgent(db, input.agentId);
  if (existing) return existing;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const [profile] = await db.select().from(agentProfiles)
        .where(and(
          eq(agentProfiles.agentId, input.agentId),
          eq(agentProfiles.name, DEFAULT_PROFILE_NAME),
          isNull(agentProfiles.deletedAt),
        ))
        .limit(1);
      const profileId = profile?.id ?? randomUUID();
      if (!profile) {
        await db.insert(agentProfiles).values({
          id: profileId,
          agentId: input.agentId,
          workspaceId: input.workspaceId,
          name: DEFAULT_PROFILE_NAME,
          description: 'Auto-created on first run so every run pins an immutable profile version (A3).',
          createdBy: input.userId,
        });
      }
      const [agentRow] = await db.select({ latestVersion: agents.latestVersion })
        .from(agents).where(eq(agents.id, input.agentId)).limit(1);
      const agentVersion = input.agentVersion ?? agentRow?.latestVersion ?? 1;
      const config = buildProfileConfig(input.manifest, agentVersion, []);
      const versionId = randomUUID();
      const [inserted] = await db.insert(agentProfileVersions).values({
        id: versionId,
        profileId,
        workspaceId: input.workspaceId,
        version: 1,
        workerType: config.workerType,
        modelProvider: config.model.provider,
        modelId: config.model.modelId,
        agentVersion,
        manifest: input.manifest,
        manifestDigest: manifestDigest(input.manifest, config.grants),
        grants: config.grants,
        config,
        configSha256: profileConfigDigest(config),
        createdBy: input.userId,
      }).returning();
      await db.update(agentProfiles)
        .set({ latestVersionId: versionId, updatedAt: new Date() })
        .where(eq(agentProfiles.id, profileId));
      await db.insert(auditEvents).values({
        id: randomUUID(),
        workspaceId: input.workspaceId,
        actorId: input.userId,
        action: 'profile.versionCreated',
        targetType: 'agent_profile',
        targetId: profileId,
        detail: { version: inserted.version, agentVersion, autoCreated: true, reason: 'run-pin' },
      });
      return { id: inserted.id, manifestDigest: inserted.manifestDigest };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const winner = await resolveLatestProfileVersionForAgent(db, input.agentId);
      if (winner) return winner;
    }
  }
  throw new Error('Could not resolve or create a profile pin for this agent.');
}

export interface RunPinBackfillResult {
  agents: number;
  runsPinned: number;
  profilesCreated: number;
}

/**
 * Backfills profile_version_id/manifest_digest on legacy unpinned runs
 * (migration 016's precondition for agents whose runs predate every
 * profile version; the SQL in 016 covers agents that already have
 * versions). Idempotent: pinned runs are never touched. Used by
 * scripts/backfill-run-profile-pins.ts; exported for tests.
 */
export async function backfillRunProfilePins(
  db: AgentDb,
  options: { dryRun?: boolean } = {},
): Promise<RunPinBackfillResult> {
  const unpinned = await db.select({
    id: executionRuns.id,
    workspaceId: executionRuns.workspaceId,
    agentId: executionRuns.agentId,
    version: executionRuns.version,
    manifest: executionRuns.manifest,
    startedBy: executionRuns.startedBy,
    startedAt: executionRuns.startedAt,
  })
    .from(executionRuns)
    .where(isNull(executionRuns.profileVersionId))
    .orderBy(asc(executionRuns.startedAt));
  const byAgent = new Map<string, typeof unpinned>();
  for (const run of unpinned) {
    const list = byAgent.get(run.agentId) ?? [];
    list.push(run);
    byAgent.set(run.agentId, list);
  }
  let profilesCreated = 0;
  for (const [agentId, runs] of byAgent) {
    const hadVersion = await resolveLatestProfileVersionForAgent(db, agentId);
    if (options.dryRun) continue;
    const earliest = runs[0];
    const pin = hadVersion
      ? hadVersion
      : await resolveOrCreateRunPin(db, {
          userId: earliest.startedBy,
          workspaceId: earliest.workspaceId,
          agentId,
          manifest: earliest.manifest,
          agentVersion: earliest.version,
        });
    if (!hadVersion) profilesCreated += 1;
    for (const run of runs) {
      await db.update(executionRuns)
        .set({ profileVersionId: pin.id, manifestDigest: pin.manifestDigest })
        .where(eq(executionRuns.id, run.id));
    }
  }
  return { agents: byAgent.size, runsPinned: options.dryRun ? 0 : unpinned.length, profilesCreated };
}
