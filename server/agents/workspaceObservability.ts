import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, isNull } from 'drizzle-orm';
import {
  agents, auditEvents, deploymentJobs, evaluationRuns, executionRuns,
  memberships, runToolCalls, type Role,
} from '../db/agentSchema';
import type { AgentDb } from './db';
import { redactDetail } from './observability';
import type { Outcome } from './repository';

/**
 * D14: workspace-wide aggregation, organisation-member administration,
 * and usage meters. Everything is computed on read from the same
 * ledgers the per-agent observability surfaces use — tokens are
 * reported as tokens, never converted to currency, because no rate
 * card is configured (WS-10 honesty rule). Tenancy is the memberships
 * table: non-members see `missing` everywhere, exactly like agents.
 */

export interface WorkspaceDeps {
  now?: () => Date;
  windowHours?: number;
  windowDays?: number;
}

export interface WorkspaceMemberSummary {
  userId: string;
  role: Role;
  joinedAt: Date;
}

export interface WorkspaceAgentUsage {
  agentId: string;
  agentName: string;
  runs: number;
  finishedRuns: number;
  failedRuns: number;
  tokens: number;
  toolCalls: number;
  toolFailures: number;
  deployments: number;
  failedDeployments: number;
  evaluationRuns: number;
}

export interface WorkspaceSummary {
  workspaceId: string;
  generatedAt: Date;
  windowHours: number;
  agents: number;
  members: number;
  runs: { started: number; sampled: number; failed: number; errorRate: number };
  tokens: { total: number };
  tools: { calls: number; failed: number; failureRate: number };
  deployments: { jobs: number; failed: number };
  perAgent: WorkspaceAgentUsage[];
}

export interface UsageMeters {
  workspaceId: string;
  generatedAt: Date;
  windowDays: number;
  windowStart: Date;
  totals: {
    runs: number;
    finishedRuns: number;
    tokens: number;
    toolCalls: number;
    toolFailures: number;
    deployments: number;
    evaluationRuns: number;
  };
  perAgent: WorkspaceAgentUsage[];
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TERMINAL_RUN_STATUSES = new Set(['succeeded', 'failed', 'cancelled']);
const ROLE_RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export function roleAtLeast(role: Role, minimum: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

async function findRole(
  db: AgentDb, userId: string, workspaceId: string,
): Promise<Role | null> {
  const [row] = await db.select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

/** The caller's role in a workspace, or null when not a member. */
export async function getWorkspaceRole(
  db: AgentDb, userId: string, workspaceId: string,
): Promise<Role | null> {
  return findRole(db, userId, workspaceId);
}

interface UsageInputs {
  agentNames: Map<string, string>;
  runs: { agentId: string; status: string; tokensUsed: number }[];
  toolRows: { agentId: string; status: string }[];
  deploymentRows: { agentId: string; state: string }[];
  evaluationCount: number;
  evaluationByAgent: Map<string, number>;
}

async function loadUsageInputs(
  db: AgentDb, workspaceId: string, windowStart: Date,
): Promise<UsageInputs> {
  const agentRows = await db.select({ id: agents.id, name: agents.name })
    .from(agents)
    .where(and(eq(agents.workspaceId, workspaceId), isNull(agents.archivedAt)));
  const agentNames = new Map(agentRows.map((row) => [row.id, row.name]));
  const runs = await db.select({
    agentId: executionRuns.agentId,
    status: executionRuns.status,
    tokensUsed: executionRuns.tokensUsed,
  })
    .from(executionRuns)
    .where(and(eq(executionRuns.workspaceId, workspaceId), gte(executionRuns.startedAt, windowStart)));
  const toolRows = await db.select({
    agentId: executionRuns.agentId,
    status: runToolCalls.status,
  })
    .from(runToolCalls)
    .innerJoin(executionRuns, eq(runToolCalls.runId, executionRuns.id))
    .where(and(eq(executionRuns.workspaceId, workspaceId), gte(runToolCalls.createdAt, windowStart)));
  const deploymentRows = await db.select({
    agentId: deploymentJobs.agentId,
    state: deploymentJobs.state,
  })
    .from(deploymentJobs)
    .where(and(eq(deploymentJobs.workspaceId, workspaceId), gte(deploymentJobs.createdAt, windowStart)));
  const evaluationRows = await db.select({ agentId: evaluationRuns.agentId })
    .from(evaluationRuns)
    .where(and(eq(evaluationRuns.workspaceId, workspaceId), gte(evaluationRuns.createdAt, windowStart)));
  const evaluationByAgent = new Map<string, number>();
  for (const row of evaluationRows) {
    evaluationByAgent.set(row.agentId, (evaluationByAgent.get(row.agentId) ?? 0) + 1);
  }
  return {
    agentNames,
    runs,
    toolRows,
    deploymentRows,
    evaluationCount: evaluationRows.length,
    evaluationByAgent,
  };
}

function aggregatePerAgent(inputs: UsageInputs): WorkspaceAgentUsage[] {
  const byAgent = new Map<string, WorkspaceAgentUsage>();
  const ensure = (agentId: string): WorkspaceAgentUsage => {
    const existing = byAgent.get(agentId);
    if (existing) return existing;
    const created: WorkspaceAgentUsage = {
      agentId,
      agentName: inputs.agentNames.get(agentId) ?? agentId,
      runs: 0,
      finishedRuns: 0,
      failedRuns: 0,
      tokens: 0,
      toolCalls: 0,
      toolFailures: 0,
      deployments: 0,
      failedDeployments: 0,
      evaluationRuns: inputs.evaluationByAgent.get(agentId) ?? 0,
    };
    byAgent.set(agentId, created);
    return created;
  };
  for (const run of inputs.runs) {
    const entry = ensure(run.agentId);
    entry.runs += 1;
    entry.tokens += run.tokensUsed;
    if (TERMINAL_RUN_STATUSES.has(run.status)) entry.finishedRuns += 1;
    if (run.status === 'failed') entry.failedRuns += 1;
  }
  for (const tool of inputs.toolRows) {
    const entry = ensure(tool.agentId);
    entry.toolCalls += 1;
    if (tool.status === 'failed') entry.toolFailures += 1;
  }
  for (const deployment of inputs.deploymentRows) {
    const entry = ensure(deployment.agentId);
    entry.deployments += 1;
    if (deployment.state === 'failed') entry.failedDeployments += 1;
  }
  for (const [agentId] of inputs.evaluationByAgent) ensure(agentId);
  return [...byAgent.values()].sort(
    (a, b) => b.tokens - a.tokens || a.agentName.localeCompare(b.agentName),
  );
}

export async function getWorkspaceSummary(
  db: AgentDb, userId: string, workspaceId: string, deps: WorkspaceDeps = {},
): Promise<Outcome<WorkspaceSummary>> {
  const role = await findRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const now = (deps.now ?? (() => new Date()))();
  const windowHours = Math.min(720, Math.max(1, Math.trunc(deps.windowHours ?? 24) || 24));
  const windowStart = new Date(now.getTime() - windowHours * HOUR_MS);
  const inputs = await loadUsageInputs(db, workspaceId, windowStart);
  const memberRows = await db.select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.workspaceId, workspaceId));

  const sampled = inputs.runs.filter((run) => TERMINAL_RUN_STATUSES.has(run.status));
  const failed = sampled.filter((run) => run.status === 'failed');
  const toolFailed = inputs.toolRows.filter((tool) => tool.status === 'failed');
  const deploymentFailed = inputs.deploymentRows.filter((row) => row.state === 'failed');

  return {
    kind: 'ok',
    value: {
      workspaceId,
      generatedAt: now,
      windowHours,
      agents: inputs.agentNames.size,
      members: memberRows.length,
      runs: {
        started: inputs.runs.length,
        sampled: sampled.length,
        failed: failed.length,
        errorRate: sampled.length > 0 ? failed.length / sampled.length : 0,
      },
      tokens: { total: inputs.runs.reduce((sum, run) => sum + run.tokensUsed, 0) },
      tools: {
        calls: inputs.toolRows.length,
        failed: toolFailed.length,
        failureRate: inputs.toolRows.length > 0 ? toolFailed.length / inputs.toolRows.length : 0,
      },
      deployments: {
        jobs: inputs.deploymentRows.length,
        failed: deploymentFailed.length,
      },
      perAgent: aggregatePerAgent(inputs),
    },
  };
}

export async function getUsageMeters(
  db: AgentDb, userId: string, workspaceId: string, deps: WorkspaceDeps = {},
): Promise<Outcome<UsageMeters>> {
  const role = await findRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const now = (deps.now ?? (() => new Date()))();
  const windowDays = Math.min(366, Math.max(1, Math.trunc(deps.windowDays ?? 30) || 30));
  const windowStart = new Date(now.getTime() - windowDays * DAY_MS);
  const inputs = await loadUsageInputs(db, workspaceId, windowStart);
  const perAgent = aggregatePerAgent(inputs);
  const finished = inputs.runs.filter((run) => TERMINAL_RUN_STATUSES.has(run.status));

  return {
    kind: 'ok',
    value: {
      workspaceId,
      generatedAt: now,
      windowDays,
      windowStart,
      totals: {
        runs: inputs.runs.length,
        finishedRuns: finished.length,
        tokens: inputs.runs.reduce((sum, run) => sum + run.tokensUsed, 0),
        toolCalls: inputs.toolRows.length,
        toolFailures: inputs.toolRows.filter((tool) => tool.status === 'failed').length,
        deployments: inputs.deploymentRows.length,
        evaluationRuns: inputs.evaluationCount,
      },
      perAgent,
    },
  };
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV rendering of the meter rows; agent names are quoted as needed. */
export function usageMetersToCsv(meters: UsageMeters): string {
  const header = 'agent_id,agent_name,runs,finished_runs,tokens,tool_calls,tool_failures,deployments,failed_deployments,evaluation_runs';
  const lines = meters.perAgent.map((entry) => [
    entry.agentId,
    entry.agentName,
    entry.runs,
    entry.finishedRuns,
    entry.tokens,
    entry.toolCalls,
    entry.toolFailures,
    entry.deployments,
    entry.failedDeployments,
    entry.evaluationRuns,
  ].map(csvCell).join(','));
  return [header, ...lines].join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Member administration (owner-only mutations; audit-logged)
// ---------------------------------------------------------------------------

async function auditWorkspace(
  db: AgentDb,
  input: { workspaceId: string; actorId: string; action: string; detail: Record<string, unknown> },
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId: input.workspaceId,
    actorId: input.actorId,
    action: input.action,
    targetType: 'workspace',
    targetId: input.workspaceId,
    detail: redactDetail(input.detail),
  });
}

export async function listWorkspaceMembers(
  db: AgentDb, userId: string, workspaceId: string,
): Promise<Outcome<WorkspaceMemberSummary[]>> {
  const role = await findRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db.select({
    userId: memberships.userId,
    role: memberships.role,
    joinedAt: memberships.createdAt,
  })
    .from(memberships)
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(memberships.createdAt), asc(memberships.userId));
  return { kind: 'ok', value: rows };
}

function memberInvalid(message: string): Outcome<never> {
  return { kind: 'invalid', issues: [{ code: 'workspace_member', message } as never] };
}

const MEMBER_ROLES = new Set<string>(['owner', 'editor', 'viewer']);

export async function addWorkspaceMember(
  db: AgentDb, userId: string, workspaceId: string,
  input: { targetUserId: string; role: Role },
): Promise<Outcome<WorkspaceMemberSummary>> {
  const role = await findRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role !== 'owner') return { kind: 'forbidden' };
  const targetUserId = input.targetUserId.trim();
  if (!targetUserId || targetUserId.length > 128) {
    return memberInvalid('A member user id is required.');
  }
  if (!MEMBER_ROLES.has(input.role)) {
    return memberInvalid('Role must be owner, editor, or viewer.');
  }
  const existing = await findRole(db, targetUserId, workspaceId);
  if (existing) return { kind: 'conflict' };
  const joinedAt = new Date();
  await db.insert(memberships).values({
    id: randomUUID(),
    workspaceId,
    userId: targetUserId,
    role: input.role,
    createdAt: joinedAt,
  });
  await auditWorkspace(db, {
    workspaceId, actorId: userId, action: 'workspace.member_added',
    detail: { userId: targetUserId, role: input.role },
  });
  return { kind: 'ok', value: { userId: targetUserId, role: input.role, joinedAt } };
}

async function countOwners(db: AgentDb, workspaceId: string): Promise<number> {
  const rows = await db.select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, 'owner')));
  return rows.length;
}

export async function setMemberRole(
  db: AgentDb, userId: string, workspaceId: string, targetUserId: string, role: Role,
): Promise<Outcome<WorkspaceMemberSummary>> {
  const actorRole = await findRole(db, userId, workspaceId);
  if (!actorRole) return { kind: 'missing' };
  if (actorRole !== 'owner') return { kind: 'forbidden' };
  if (!MEMBER_ROLES.has(role)) return memberInvalid('Role must be owner, editor, or viewer.');
  const targetRole = await findRole(db, targetUserId, workspaceId);
  if (!targetRole) return { kind: 'missing' };
  if (targetRole === 'owner' && role !== 'owner' && (await countOwners(db, workspaceId)) <= 1) {
    return { kind: 'conflict' };
  }
  await db.update(memberships).set({ role })
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetUserId)));
  await auditWorkspace(db, {
    workspaceId, actorId: userId, action: 'workspace.member_role_changed',
    detail: { userId: targetUserId, from: targetRole, to: role },
  });
  const [row] = await db.select({
    userId: memberships.userId, role: memberships.role, joinedAt: memberships.createdAt,
  })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetUserId)))
    .limit(1);
  return { kind: 'ok', value: row };
}

export async function removeWorkspaceMember(
  db: AgentDb, userId: string, workspaceId: string, targetUserId: string,
): Promise<Outcome<null>> {
  const actorRole = await findRole(db, userId, workspaceId);
  if (!actorRole) return { kind: 'missing' };
  if (actorRole !== 'owner') return { kind: 'forbidden' };
  const targetRole = await findRole(db, targetUserId, workspaceId);
  if (!targetRole) return { kind: 'missing' };
  if (targetRole === 'owner' && (await countOwners(db, workspaceId)) <= 1) {
    return { kind: 'conflict' };
  }
  await db.delete(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetUserId)));
  await auditWorkspace(db, {
    workspaceId, actorId: userId, action: 'workspace.member_removed',
    detail: { userId: targetUserId, role: targetRole },
  });
  return { kind: 'ok', value: null };
}
