import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { AgentManifest } from '../../src/agents/manifest';
import {
  agentVersions, approvals, auditEvents, executionRuns, runEvents, runToolCalls,
  type ApprovalStatus, type RunErrorCode, type RunEventType, type RunStatus, type ToolCallStatus,
} from '../db/agentSchema';
import type { AgentDb } from './db';

/** How long a claimed run's lease stays valid before another worker may take over. */
export const RUN_LEASE_MS = 30_000;

export interface RunRecord {
  id: string;
  workspaceId: string;
  agentId: string;
  version: number | null;
  manifest: AgentManifest;
  mode: 'simulation';
  status: RunStatus;
  currentNodeId: string | null;
  state: Record<string, string>;
  steps: number;
  tokensUsed: number;
  errorCode: RunErrorCode | null;
  errorMessage: string | null;
  output: string | null;
  leaseToken: string | null;
  leaseUntil: Date | null;
  startedBy: string;
  startedAt: Date;
  finishedAt: Date | null;
  profileVersionId: string | null;
  manifestDigest: string | null;
}

export interface RunEvent {
  seq: number;
  type: RunEventType;
  nodeId: string | null;
  detail: Record<string, unknown>;
  at: Date;
}

/** An event about to be appended; `seq` and `at` are assigned inside the committing transaction. */
export interface NewRunEvent {
  type: RunEventType;
  nodeId: string | null;
  detail: Record<string, unknown>;
}

export interface ApprovalRecord {
  id: string;
  runId: string;
  nodeId: string;
  inputHash: string;
  summary: string;
  status: ApprovalStatus;
  expiresAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}

export interface ToolCallRecord {
  idempotencyKey: string;
  runId: string;
  nodeId: string;
  toolId: string;
  status: ToolCallStatus;
  result: string | null;
  inputHash: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Thrown inside a transaction to force rollback, then translated by the caller. */
class RollbackSignal extends Error {}

function toRunRecord(row: typeof executionRuns.$inferSelect): RunRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    version: row.version,
    manifest: row.manifest,
    mode: row.mode,
    status: row.status,
    currentNodeId: row.currentNodeId,
    state: row.state,
    steps: row.steps,
    tokensUsed: row.tokensUsed,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    output: row.output,
    leaseToken: row.leaseToken,
    leaseUntil: row.leaseUntil,
    startedBy: row.startedBy,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    profileVersionId: row.profileVersionId,
    manifestDigest: row.manifestDigest,
  };
}

function toApprovalRecord(row: typeof approvals.$inferSelect): ApprovalRecord {
  return {
    id: row.id,
    runId: row.runId,
    nodeId: row.nodeId,
    inputHash: row.inputHash,
    summary: row.summary,
    status: row.status,
    expiresAt: row.expiresAt,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
  };
}

function toToolCallRecord(row: typeof runToolCalls.$inferSelect): ToolCallRecord {
  return {
    idempotencyKey: row.idempotencyKey,
    runId: row.runId,
    nodeId: row.nodeId,
    toolId: row.toolId,
    status: row.status,
    result: row.result,
    inputHash: row.inputHash,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createRunRecord(
  db: AgentDb,
  input: {
    id: string;
    workspaceId: string;
    agentId: string;
    version: number | null;
    manifest: AgentManifest;
    currentNodeId: string;
    state: Record<string, string>;
    startedBy: string;
    startedAt: Date;
    // Mandatory since D4 (migration 016): runtime resolves/auto-creates
    // the pin before calling, so a run row can never be unpinned.
    profileVersionId: string;
    manifestDigest: string;
    idempotencyKey?: string | null;
  },
): Promise<void> {
  await db.insert(executionRuns).values({
    id: input.id,
    workspaceId: input.workspaceId,
    agentId: input.agentId,
    version: input.version,
    manifest: input.manifest,
    mode: 'simulation',
    status: 'queued',
    currentNodeId: input.currentNodeId,
    state: input.state,
    steps: 0,
    tokensUsed: 0,
    startedBy: input.startedBy,
    startedAt: input.startedAt,
    profileVersionId: input.profileVersionId,
    manifestDigest: input.manifestDigest,
    idempotencyKey: input.idempotencyKey ?? null,
  });
}

/**
 * Finds the run a (workspace, idempotency key) pair already created
 * (Slice B). Keys are scoped per workspace; callers compare agentId to
 * distinguish a replay (same agent) from a conflict (different agent).
 */
export async function findRunByIdempotencyKey(
  db: AgentDb, workspaceId: string, idempotencyKey: string,
): Promise<{ id: string; agentId: string } | null> {
  const [row] = await db.select({ id: executionRuns.id, agentId: executionRuns.agentId })
    .from(executionRuns)
    .where(and(
      eq(executionRuns.workspaceId, workspaceId),
      eq(executionRuns.idempotencyKey, idempotencyKey),
    ))
    .limit(1);
  return row ?? null;
}

export async function getRunRecord(db: AgentDb, runId: string): Promise<RunRecord | null> {
  const [row] = await db.select().from(executionRuns).where(eq(executionRuns.id, runId)).limit(1);
  return row ? toRunRecord(row) : null;
}

export async function listRunEvents(db: AgentDb, runId: string): Promise<RunEvent[]> {
  const rows = await db
    .select()
    .from(runEvents)
    .where(eq(runEvents.runId, runId))
    .orderBy(asc(runEvents.seq));
  return rows.map((row) => ({
    seq: row.seq,
    type: row.type,
    nodeId: row.nodeId,
    detail: row.detail,
    at: row.at,
  }));
}

/**
 * Claims a run for `token` in one conditional UPDATE: queued and running runs
 * with no live lease, plus waiting runs whose current-node approval has been
 * decided. Returns the claimed row, or null when another worker (or a
 * decision still outstanding) owns the next step.
 */
export async function claimRun(
  db: AgentDb,
  runId: string,
  token: string,
  now: Date,
): Promise<RunRecord | null> {
  const decidedApproval = sql`EXISTS (SELECT 1 FROM ${approvals} WHERE ${approvals.runId} = ${executionRuns.id} AND ${approvals.nodeId} = ${executionRuns.currentNodeId} AND ${approvals.status} IN ('approved', 'rejected'))`;
  const rows = await db.update(executionRuns)
    .set({
      leaseToken: token,
      leaseUntil: new Date(now.getTime() + RUN_LEASE_MS),
      status: sql`CASE WHEN ${executionRuns.status} IN ('queued', 'waiting_approval') THEN 'running' ELSE ${executionRuns.status} END`,
    })
    .where(and(
      eq(executionRuns.id, runId),
      or(
        eq(executionRuns.status, 'queued'),
        eq(executionRuns.status, 'running'),
        and(eq(executionRuns.status, 'waiting_approval'), decidedApproval),
      ),
      or(isNull(executionRuns.leaseUntil), lte(executionRuns.leaseUntil, now)),
    ))
    .returning();
  return rows[0] ? toRunRecord(rows[0]) : null;
}

async function appendEvents(
  executor: AgentDb,
  runId: string,
  events: NewRunEvent[],
  now: Date,
): Promise<void> {
  if (events.length === 0) return;
  const [{ value }] = await executor
    .select({ value: sql<number>`coalesce(max(${runEvents.seq}), 0)` })
    .from(runEvents)
    .where(eq(runEvents.runId, runId));
  const base = Number(value ?? 0);
  await executor.insert(runEvents).values(events.map((event, index) => ({
    runId,
    seq: base + index + 1,
    type: event.type,
    nodeId: event.nodeId,
    detail: event.detail,
    at: now,
  })));
}

export interface RunCommit {
  runId: string;
  leaseToken: string;
  now: Date;
  set: {
    status?: RunStatus;
    currentNodeId?: string | null;
    state?: Record<string, string>;
    steps?: number;
    tokensUsed?: number;
    errorCode?: RunErrorCode | null;
    errorMessage?: string | null;
    output?: string | null;
    finishedAt?: Date | null;
    leaseToken?: string | null;
    leaseUntil?: Date | null;
  };
  events: NewRunEvent[];
  toolCall?: { key: string; status: 'succeeded' | 'failed'; result?: string | null };
  approval?: { id: string; nodeId: string; inputHash: string; summary: string; expiresAt: Date };
}

/**
 * Commits one node step (or a pause / terminal transition) in a single
 * transaction, conditional on the worker still holding the lease and the run
 * still being `running`. Returns false when the condition loses the race —
 * another worker, a cancellation, or an expiry won — and nothing was written.
 * Unless the caller sets `leaseUntil` explicitly, the lease is renewed.
 */
export async function commitRunStep(db: AgentDb, commit: RunCommit): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      const set = { ...commit.set };
      if (!('leaseUntil' in set)) set.leaseUntil = new Date(commit.now.getTime() + RUN_LEASE_MS);
      const [updated] = await tx.update(executionRuns)
        .set(set)
        .where(and(
          eq(executionRuns.id, commit.runId),
          eq(executionRuns.leaseToken, commit.leaseToken),
          eq(executionRuns.status, 'running'),
        ))
        .returning({ id: executionRuns.id });
      if (!updated) throw new RollbackSignal();

      if (commit.approval) {
        await tx.insert(approvals).values({
          id: commit.approval.id,
          runId: commit.runId,
          nodeId: commit.approval.nodeId,
          inputHash: commit.approval.inputHash,
          summary: commit.approval.summary,
          status: 'pending',
          expiresAt: commit.approval.expiresAt,
        }).onConflictDoNothing();
      }
      if (commit.toolCall) {
        await tx.update(runToolCalls)
          .set({ status: commit.toolCall.status, result: commit.toolCall.result ?? null, updatedAt: commit.now })
          .where(eq(runToolCalls.idempotencyKey, commit.toolCall.key));
      }
      await appendEvents(tx, commit.runId, commit.events, commit.now);
    });
    return true;
  } catch (error) {
    if (error instanceof RollbackSignal) return false;
    throw error;
  }
}

/**
 * Inserts the durable `started` row for a tool call before the tool runs, so a
 * crash mid-call is detectable on resume. `inserted` is false when a previous
 * worker already started this exact call.
 */
export async function insertToolCallStarted(
  db: AgentDb,
  input: { key: string; runId: string; nodeId: string; toolId: string; inputHash: string },
): Promise<{ call: ToolCallRecord; inserted: boolean }> {
  const [inserted] = await db.insert(runToolCalls).values({
    idempotencyKey: input.key,
    runId: input.runId,
    nodeId: input.nodeId,
    toolId: input.toolId,
    status: 'started',
    result: null,
    inputHash: input.inputHash,
  }).onConflictDoNothing().returning();
  if (inserted) return { call: toToolCallRecord(inserted), inserted: true };
  const [existing] = await db
    .select()
    .from(runToolCalls)
    .where(eq(runToolCalls.idempotencyKey, input.key))
    .limit(1);
  if (!existing) throw new Error(`Tool call ${input.key} vanished after insert.`);
  return { call: toToolCallRecord(existing), inserted: false };
}

export async function getApprovalForNode(
  db: AgentDb,
  runId: string,
  nodeId: string,
): Promise<ApprovalRecord | null> {
  const [row] = await db.select().from(approvals)
    .where(and(eq(approvals.runId, runId), eq(approvals.nodeId, nodeId)))
    .limit(1);
  return row ? toApprovalRecord(row) : null;
}

export async function getApprovalById(db: AgentDb, approvalId: string): Promise<ApprovalRecord | null> {
  const [row] = await db.select().from(approvals).where(eq(approvals.id, approvalId)).limit(1);
  return row ? toApprovalRecord(row) : null;
}

/**
 * Marks a pending approval expired and fails its waiting run with
 * `approval_expired`, atomically. Returns false when the approval was already
 * decided/expired/cancelled or the run is no longer waiting at that node.
 */
export async function expirePendingApproval(
  db: AgentDb,
  input: { runId: string; approvalId: string; nodeId: string; now: Date },
): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      const [approval] = await tx.update(approvals)
        .set({ status: 'expired' })
        .where(and(eq(approvals.id, input.approvalId), eq(approvals.status, 'pending')))
        .returning({ id: approvals.id });
      if (!approval) throw new RollbackSignal();
      const [run] = await tx.update(executionRuns)
        .set({
          status: 'failed',
          errorCode: 'approval_expired',
          errorMessage: 'The approval expired before a decision was made.',
          finishedAt: input.now,
          leaseToken: null,
          leaseUntil: null,
        })
        .where(and(
          eq(executionRuns.id, input.runId),
          eq(executionRuns.status, 'waiting_approval'),
          eq(executionRuns.currentNodeId, input.nodeId),
        ))
        .returning({ id: executionRuns.id });
      if (!run) throw new RollbackSignal();
      await appendEvents(tx, input.runId, [{
        type: 'run_finished',
        nodeId: input.nodeId,
        detail: { errorCode: 'approval_expired', approvalId: input.approvalId },
      }], input.now);
    });
    return true;
  } catch (error) {
    if (error instanceof RollbackSignal) return false;
    throw error;
  }
}

/**
 * Records a decision on a pending approval. Exactly one decision wins: the
 * conditional UPDATE makes concurrent or repeated decisions `conflict`. A
 * decision attempted after expiry expires the approval, fails the run, and
 * reports `expired` (callers surface it as a conflict).
 */
export async function decideApprovalRecord(
  db: AgentDb,
  input: {
    approvalId: string;
    runId: string;
    userId: string;
    decision: 'approved' | 'rejected';
    now: Date;
  },
): Promise<'ok' | 'conflict' | 'expired'> {
  const approval = await getApprovalById(db, input.approvalId);
  if (!approval || approval.runId !== input.runId) return 'conflict';
  if (approval.status === 'pending' && approval.expiresAt.getTime() <= input.now.getTime()) {
    await expirePendingApproval(db, {
      runId: input.runId,
      approvalId: approval.id,
      nodeId: approval.nodeId,
      now: input.now,
    });
    return 'expired';
  }
  try {
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(approvals)
        .set({ status: input.decision, decidedBy: input.userId, decidedAt: input.now })
        .where(and(eq(approvals.id, input.approvalId), eq(approvals.status, 'pending')))
        .returning({ id: approvals.id });
      if (!updated) throw new RollbackSignal();
      await appendEvents(tx, input.runId, [{
        type: 'approval_decided',
        nodeId: approval.nodeId,
        detail: { approvalId: approval.id, decision: input.decision },
      }], input.now);
    });
    return 'ok';
  } catch (error) {
    if (error instanceof RollbackSignal) return 'conflict';
    throw error;
  }
}

/** Runs still in flight (queued, running or waiting for approval) in a workspace. */
export async function countActiveRuns(db: AgentDb, workspaceId: string): Promise<number> {
  const [row] = await db.select({ total: count() })
    .from(executionRuns)
    .where(and(
      eq(executionRuns.workspaceId, workspaceId),
      inArray(executionRuns.status, ['queued', 'running', 'waiting_approval']),
    ));
  return row?.total ?? 0;
}

export async function listRunsForAgent(db: AgentDb, agentId: string, limit: number): Promise<RunRecord[]> {
  const rows = await db.select().from(executionRuns)
    .where(eq(executionRuns.agentId, agentId))
    .orderBy(desc(executionRuns.startedAt))
    .limit(limit);
  return rows.map(toRunRecord);
}

/** The run's still-pending approval, if any (at most one exists by construction). */
export async function findPendingApprovalForRun(db: AgentDb, runId: string): Promise<ApprovalRecord | null> {
  const [row] = await db.select().from(approvals)
    .where(and(eq(approvals.runId, runId), eq(approvals.status, 'pending')))
    .orderBy(desc(approvals.createdAt))
    .limit(1);
  return row ? toApprovalRecord(row) : null;
}

export async function getVersionManifest(
  db: AgentDb,
  agentId: string,
  version: number,
): Promise<AgentManifest | null> {
  const [row] = await db.select({ manifest: agentVersions.manifest })
    .from(agentVersions)
    .where(and(eq(agentVersions.agentId, agentId), eq(agentVersions.version, version)))
    .limit(1);
  return row?.manifest ?? null;
}

/** One audit row for a run lifecycle action. Detail carries ids and decisions only — never run input. */
export async function insertRunAudit(
  db: AgentDb,
  input: { workspaceId: string; actorId: string; action: string; runId: string; detail: Record<string, unknown> },
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId: input.workspaceId,
    actorId: input.actorId,
    action: input.action,
    targetType: 'run',
    targetId: input.runId,
    detail: input.detail,
  });
}

/**
 * Cancels a queued, running or waiting run. A pending approval is cancelled
 * with it. Returns false when the run is already terminal (or unknown), so
 * racing cancellations and cancels after completion report a conflict.
 */
export async function cancelRunRecord(
  db: AgentDb,
  input: { runId: string; now: Date },
): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      const [run] = await tx.update(executionRuns)
        .set({
          status: 'cancelled',
          finishedAt: input.now,
          leaseToken: null,
          leaseUntil: null,
        })
        .where(and(
          eq(executionRuns.id, input.runId),
          inArray(executionRuns.status, ['queued', 'running', 'waiting_approval']),
        ))
        .returning({ id: executionRuns.id, currentNodeId: executionRuns.currentNodeId });
      if (!run) throw new RollbackSignal();
      await tx.update(approvals)
        .set({ status: 'cancelled' })
        .where(and(eq(approvals.runId, input.runId), eq(approvals.status, 'pending')));
      await appendEvents(tx, input.runId, [{
        type: 'run_finished',
        nodeId: run.currentNodeId,
        detail: { status: 'cancelled' },
      }], input.now);
    });
    return true;
  } catch (error) {
    if (error instanceof RollbackSignal) return false;
    throw error;
  }
}
