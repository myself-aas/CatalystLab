import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type { AgentManifest } from '../../src/agents/manifest';
import { checkManifest, type ManifestIssue } from '../../src/agents/checkManifest';
import type { AgentDb } from './db';
import {
  agentProfileVersions, agentVersions, agents, auditEvents, evaluationRuns,
  memberships, organizations, workspaces, type Role,
} from '../db/agentSchema';

export type { Role };

export interface AgentRow {
  id: string;
  workspaceId: string;
  manifest: AgentManifest;
  revision: number;
  latestVersion: number | null;
  role: Role;
  updatedAt: Date;
}

export type Outcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'missing' }
  | { kind: 'forbidden' }
  | { kind: 'conflict' }
  | { kind: 'limit' }
  | { kind: 'invalid'; issues: ManifestIssue[] };

const MAX_ACTIVE_AGENTS_PER_WORKSPACE = 50;

/** Thrown inside a transaction to force rollback, then translated to an Outcome. */
class RollbackSignal extends Error {}

interface AccessRow {
  id: string;
  workspaceId: string;
  draft: AgentManifest;
  revision: number;
  latestVersion: number | null;
  updatedAt: Date;
  role: Role;
}

function toAgentRow(row: AccessRow | typeof agents.$inferSelect, role?: Role): AgentRow {
  const manifest = (row as AccessRow).draft ?? (row as { manifest?: AgentManifest }).manifest;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    manifest: manifest as AgentManifest,
    revision: row.revision,
    latestVersion: row.latestVersion,
    role: (role ?? (row as AccessRow).role) as Role,
    updatedAt: row.updatedAt,
  };
}

/** The agent visible to `userId`, joined through memberships; null for non-members and archived agents. */
async function findAccess(db: AgentDb, userId: string, agentId: string): Promise<AccessRow | null> {
  const [row] = await db
    .select({
      id: agents.id,
      workspaceId: agents.workspaceId,
      draft: agents.draft,
      revision: agents.revision,
      latestVersion: agents.latestVersion,
      updatedAt: agents.updatedAt,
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

async function findPersonalWorkspace(db: AgentDb, userId: string): Promise<string | null> {
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.personalOwnerId, userId))
    .limit(1);
  if (!org) return null;
  const [workspace] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .innerJoin(memberships, eq(memberships.workspaceId, workspaces.id))
    .where(and(eq(workspaces.organizationId, org.id), eq(memberships.userId, userId)))
    .orderBy(asc(workspaces.createdAt))
    .limit(1);
  return workspace?.id ?? null;
}

/**
 * Returns the caller's personal workspace, creating its organization,
 * workspace and owner membership on first use. Concurrent calls converge on
 * the same workspace: creation serializes on an advisory lock keyed by the
 * user (and the unique `personal_owner_id`), with retries for contenders.
 */
export async function ensurePersonalWorkspace(db: AgentDb, userId: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await findPersonalWorkspace(db, userId);
    if (existing) return existing;
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`personal:${userId}`}))`);
        const raced = await findPersonalWorkspace(tx, userId);
        if (raced) return raced;
        const organizationId = randomUUID();
        const workspaceId = randomUUID();
        await tx.insert(organizations).values({
          id: organizationId,
          name: 'Personal organization',
          personalOwnerId: userId,
        });
        await tx.insert(workspaces).values({
          id: workspaceId,
          organizationId,
          name: 'Personal workspace',
        });
        await tx.insert(memberships).values({
          id: randomUUID(),
          workspaceId,
          userId,
          role: 'owner',
        });
        return workspaceId;
      });
    } catch (error) {
      lastError = error;
      const found = await findPersonalWorkspace(db, userId).catch(() => null);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('ensurePersonalWorkspace failed');
}

async function insertAudit(
  db: AgentDb,
  input: { workspaceId: string; actorId: string; action: string; targetId: string; detail: Record<string, unknown> },
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId: input.workspaceId,
    actorId: input.actorId,
    action: input.action,
    targetType: 'agent',
    targetId: input.targetId,
    detail: input.detail,
  });
}

export async function listAgents(db: AgentDb, userId: string): Promise<AgentRow[]> {
  const rows = await db
    .select({
      id: agents.id,
      workspaceId: agents.workspaceId,
      draft: agents.draft,
      revision: agents.revision,
      latestVersion: agents.latestVersion,
      updatedAt: agents.updatedAt,
      role: memberships.role,
    })
    .from(agents)
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, agents.workspaceId), eq(memberships.userId, userId)),
    )
    .where(isNull(agents.archivedAt))
    .orderBy(desc(agents.updatedAt));
  return rows.map((row) => toAgentRow(row));
}

export interface WorkspaceRow {
  id: string;
  name: string;
  organizationName: string;
  role: Role;
}

/** Every workspace the user belongs to (drives the workspace selector). */
export async function listUserWorkspaces(db: AgentDb, userId: string): Promise<WorkspaceRow[]> {
  return db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      organizationName: organizations.name,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .innerJoin(organizations, eq(organizations.id, workspaces.organizationId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(workspaces.name));
}

export async function getAgent(db: AgentDb, userId: string, agentId: string): Promise<Outcome<AgentRow>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  return { kind: 'ok', value: toAgentRow(access) };
}

export async function createAgent(db: AgentDb, userId: string, manifest: AgentManifest): Promise<Outcome<AgentRow>> {
  const workspaceId = await ensurePersonalWorkspace(db, userId);
  return db.transaction(async (tx) => {
    const [membership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
      .limit(1);
    if (!membership) return { kind: 'missing' } as Outcome<AgentRow>;
    if (membership.role === 'viewer') return { kind: 'forbidden' } as Outcome<AgentRow>;

    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${workspaceId}))`);
    const [active] = await tx
      .select({ total: count() })
      .from(agents)
      .where(and(eq(agents.workspaceId, workspaceId), isNull(agents.archivedAt)));
    if (active.total >= MAX_ACTIVE_AGENTS_PER_WORKSPACE) return { kind: 'limit' } as Outcome<AgentRow>;

    const [created] = await tx.insert(agents).values({
      id: randomUUID(),
      workspaceId,
      name: manifest.name,
      draft: manifest,
      revision: 1,
      latestVersion: null,
    }).returning();
    await insertAudit(tx, {
      workspaceId, actorId: userId, action: 'agent.created', targetId: created.id, detail: { revision: 1 },
    });
    return { kind: 'ok', value: toAgentRow(created, membership.role) } as Outcome<AgentRow>;
  });
}

export async function saveDraft(
  db: AgentDb, userId: string, agentId: string, manifest: AgentManifest, revision: number,
): Promise<Outcome<AgentRow>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  const [updated] = await db.update(agents)
    .set({ draft: manifest, name: manifest.name, revision: revision + 1, updatedAt: new Date() })
    .where(and(eq(agents.id, agentId), eq(agents.revision, revision), isNull(agents.archivedAt)))
    .returning();
  if (!updated) return { kind: 'conflict' };
  return { kind: 'ok', value: toAgentRow(updated, access.role) };
}

export async function publishAgent(
  db: AgentDb, userId: string, agentId: string, revision: number,
): Promise<Outcome<{ version: number }>> {
  try {
    return await db.transaction(async (tx) => {
      const access = await findAccess(tx, userId, agentId);
      if (!access) return { kind: 'missing' } as Outcome<{ version: number }>;
      if (access.role === 'viewer') return { kind: 'forbidden' } as Outcome<{ version: number }>;
      if (access.revision !== revision) return { kind: 'conflict' } as Outcome<{ version: number }>;
      const issues = checkManifest(access.draft);
      if (issues.length > 0) return { kind: 'invalid', issues } as Outcome<{ version: number }>;

      // Evaluation publish gate (Plan 05): when the manifest declares a
      // minimum pass rate, the latest completed evaluation run for this
      // agent — over a profile version whose snapshotted manifest equals
      // this draft, ignoring the top-level `evaluation` block itself —
      // must meet it. Fail-closed: no qualifying run refuses publication.
      const threshold = access.draft.evaluation.minPassRate;
      if (threshold !== null) {
        const [latest] = await tx
          .select({ passRate: evaluationRuns.passRate })
          .from(evaluationRuns)
          .innerJoin(agentProfileVersions, eq(agentProfileVersions.id, evaluationRuns.profileVersionId))
          .where(and(
            eq(evaluationRuns.workspaceId, access.workspaceId),
            eq(evaluationRuns.agentId, agentId),
            eq(evaluationRuns.status, 'completed'),
            sql`(${agentProfileVersions.manifest} - 'evaluation') = (${access.draft}::jsonb - 'evaluation')`,
          ))
          .orderBy(desc(evaluationRuns.createdAt))
          .limit(1);
        const rate = latest?.passRate == null ? null : Number(latest.passRate);
        if (rate === null || rate < threshold) {
          return {
            kind: 'invalid',
            issues: [{
              code: 'evaluation_gate',
              message: rate === null
                ? `Evaluation gate: no completed evaluation run exists for this manifest (required pass rate ${threshold}).`
                : `Evaluation gate: latest evaluation pass rate ${rate} is below the required ${threshold}.`,
            }],
          } as Outcome<{ version: number }>;
        }
      }

      const version = (access.latestVersion ?? 0) + 1;
      await tx.insert(agentVersions).values({
        id: randomUUID(),
        agentId,
        version,
        manifest: access.draft,
        publishedBy: userId,
      });
      const [updated] = await tx.update(agents)
        .set({ latestVersion: version, updatedAt: new Date() })
        .where(and(eq(agents.id, agentId), eq(agents.revision, revision), isNull(agents.archivedAt)))
        .returning({ id: agents.id });
      if (!updated) throw new RollbackSignal('draft changed during publish');
      await insertAudit(tx, {
        workspaceId: access.workspaceId, actorId: userId, action: 'agent.published', targetId: agentId, detail: { version },
      });
      return { kind: 'ok', value: { version } } as Outcome<{ version: number }>;
    });
  } catch (error) {
    if (error instanceof RollbackSignal) return { kind: 'conflict' };
    throw error;
  }
}

export async function listVersions(
  db: AgentDb, userId: string, agentId: string,
): Promise<Outcome<{ version: number; manifest: AgentManifest; publishedAt: Date }[]>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const rows = await db.select({
    version: agentVersions.version,
    manifest: agentVersions.manifest,
    publishedAt: agentVersions.createdAt,
  }).from(agentVersions).where(eq(agentVersions.agentId, agentId)).orderBy(asc(agentVersions.version));
  return { kind: 'ok', value: rows };
}

export async function restoreVersion(
  db: AgentDb, userId: string, agentId: string, version: number, expectedRevision: number,
): Promise<Outcome<AgentRow>> {
  try {
    return await db.transaction(async (tx) => {
      const access = await findAccess(tx, userId, agentId);
      if (!access) return { kind: 'missing' } as Outcome<AgentRow>;
      if (access.role === 'viewer') return { kind: 'forbidden' } as Outcome<AgentRow>;
      if (access.revision !== expectedRevision) return { kind: 'conflict' } as Outcome<AgentRow>;
      const [snapshot] = await tx.select({ manifest: agentVersions.manifest })
        .from(agentVersions)
        .where(and(eq(agentVersions.agentId, agentId), eq(agentVersions.version, version)))
        .limit(1);
      if (!snapshot) return { kind: 'missing' } as Outcome<AgentRow>;
      const [updated] = await tx.update(agents)
        .set({
          draft: snapshot.manifest,
          name: snapshot.manifest.name,
          revision: expectedRevision + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(agents.id, agentId), eq(agents.revision, expectedRevision), isNull(agents.archivedAt)))
        .returning();
      if (!updated) throw new RollbackSignal('draft changed during restore');
      await insertAudit(tx, {
        workspaceId: access.workspaceId, actorId: userId, action: 'agent.restored', targetId: agentId, detail: { version },
      });
      return { kind: 'ok', value: toAgentRow(updated, access.role) } as Outcome<AgentRow>;
    });
  } catch (error) {
    if (error instanceof RollbackSignal) return { kind: 'conflict' };
    throw error;
  }
}

export async function archiveAgent(db: AgentDb, userId: string, agentId: string): Promise<Outcome<null>> {
  try {
    return await db.transaction(async (tx) => {
      const access = await findAccess(tx, userId, agentId);
      if (!access) return { kind: 'missing' } as Outcome<null>;
      if (access.role === 'viewer') return { kind: 'forbidden' } as Outcome<null>;
      const [updated] = await tx.update(agents)
        .set({ archivedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(agents.id, agentId), isNull(agents.archivedAt)))
        .returning({ id: agents.id });
      if (!updated) throw new RollbackSignal('agent changed during archive');
      await insertAudit(tx, {
        workspaceId: access.workspaceId, actorId: userId, action: 'agent.archived', targetId: agentId, detail: {},
      });
      return { kind: 'ok', value: null } as Outcome<null>;
    });
  } catch (error) {
    if (error instanceof RollbackSignal) return { kind: 'missing' };
    throw error;
  }
}
