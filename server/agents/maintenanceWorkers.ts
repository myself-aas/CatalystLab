import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { AgentDb } from './db';
import { purgeExpiredMemories } from './knowledge';
import { purgeRetentionCore } from './observability';
import {
  deliverAlertNotifications,
  type AlertNotificationDeps, type AlertDeliveryReport,
} from './alertNotifications';
import { agents, executionRuns } from '../db/agentSchema';

/**
 * Scheduled maintenance sweeps — D12 (memory expiry + observability
 * retention) and the D13 alert-notification dispatcher, paired in one
 * worker (the register pairs D13 with D12's sweep job).
 *
 * Each run executes three independent jobs, each failure-isolated:
 *  1. Memory expiry: delete expired agent-memory rows globally
 *     (reads already purge lazily; this is the backstop).
 *  2. Retention: for every agent with terminal runs older than the
 *     retention cutoff, purge leaf detail rows via the same core the
 *     operator route uses — as the system actor.
 *  3. Alert notifications: deliver due routing rows (D13).
 * Overlap-guarded like the deployment outbox worker (D8); timers are
 * unref'd so they never hold the process open.
 */

export const SYSTEM_ACTOR = 'system:maintenance-worker';

const TERMINAL_RUN_STATUSES = ['succeeded', 'failed', 'cancelled'] as const;
const HOUR_MS = 3600_000;

export interface MaintenanceDeps extends AlertNotificationDeps {
  /** Retention window for the sweep. Default 90 days (mirrors the route default). */
  retentionDays?: number;
}

export interface MemorySweepReport {
  deleted: number;
}

export interface RetentionSweepReport {
  agents: number;
  runEvents: number;
  runToolCalls: number;
  approvals: number;
  errors: number;
}

export interface MaintenanceReport {
  memories: MemorySweepReport;
  retention: RetentionSweepReport;
  alerts: AlertDeliveryReport;
}

export async function runMemoryExpirySweep(
  db: AgentDb,
  at: Date = new Date(),
): Promise<MemorySweepReport> {
  return { deleted: await purgeExpiredMemories(db, at) };
}

export async function runRetentionSweep(
  db: AgentDb,
  deps: MaintenanceDeps = {},
): Promise<RetentionSweepReport> {
  const now = deps.now?.() ?? new Date();
  const retentionDays = Math.min(3650, Math.max(1, Math.trunc(deps.retentionDays ?? 90) || 90));
  const cutoff = new Date(now.getTime() - retentionDays * 24 * HOUR_MS);
  const report: RetentionSweepReport = {
    agents: 0, runEvents: 0, runToolCalls: 0, approvals: 0, errors: 0,
  };

  // Only agents that actually have stale terminal runs need a visit.
  const candidates = await db
    .selectDistinct({ agentId: executionRuns.agentId, workspaceId: agents.workspaceId })
    .from(executionRuns)
    .innerJoin(agents, eq(agents.id, executionRuns.agentId))
    .where(and(
      inArray(executionRuns.status, [...TERMINAL_RUN_STATUSES]),
      lt(executionRuns.finishedAt, cutoff),
      isNull(agents.archivedAt),
      sql`${executionRuns.finishedAt} IS NOT NULL`,
    ));

  for (const candidate of candidates) {
    try {
      const result = await purgeRetentionCore(db, {
        workspaceId: candidate.workspaceId,
        agentId: candidate.agentId,
        actorId: SYSTEM_ACTOR,
        // The sweep acts with system authority; 'owner' is the audit
        // role recorded for non-viewer maintenance actions.
        actorRole: 'owner',
      }, { now: deps.now, retentionDays });
      report.agents += 1;
      report.runEvents += result.runEvents;
      report.runToolCalls += result.runToolCalls;
      report.approvals += result.approvals;
    } catch (error) {
      report.errors += 1;
      deps.onError?.(`retention sweep agent ${candidate.agentId}`, error);
    }
  }
  return report;
}

/** Interval worker with overlap protection; `start` is idempotent. */
export interface MaintenanceWorker {
  runOnce(): Promise<MaintenanceReport | null>;
  start(intervalMs: number): void;
  stop(): void;
}

export function createMaintenanceWorker(
  db: AgentDb,
  deps: MaintenanceDeps = {},
): MaintenanceWorker {
  let running = false;
  let timer: NodeJS.Timeout | null = null;

  const runOnce = async (): Promise<MaintenanceReport | null> => {
    if (running) return null;
    running = true;
    const now = deps.now?.() ?? new Date();
    try {
      let memories: MemorySweepReport = { deleted: 0 };
      try {
        memories = await runMemoryExpirySweep(db, now);
      } catch (error) {
        deps.onError?.('memory expiry sweep', error);
      }
      let retention: RetentionSweepReport = {
        agents: 0, runEvents: 0, runToolCalls: 0, approvals: 0, errors: 0,
      };
      try {
        retention = await runRetentionSweep(db, deps);
      } catch (error) {
        deps.onError?.('retention sweep', error);
        retention = { agents: 0, runEvents: 0, runToolCalls: 0, approvals: 0, errors: 1 };
      }
      let alerts: AlertDeliveryReport = { claimed: 0, delivered: 0, retried: 0, dead: 0 };
      try {
        alerts = await deliverAlertNotifications(db, deps);
      } catch (error) {
        deps.onError?.('alert notification delivery', error);
      }
      return { memories, retention, alerts };
    } finally {
      running = false;
    }
  };

  return {
    runOnce,
    start(intervalMs: number): void {
      if (timer) return;
      timer = setInterval(() => { void runOnce(); }, intervalMs);
      timer.unref?.();
    },
    stop(): void {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}

/** Start the maintenance interval (default hourly). Returns a stop handle. */
export function startMaintenanceWorkers(
  db: AgentDb,
  deps: MaintenanceDeps & { intervalMs?: number } = {},
): { stop: () => void } {
  const worker = createMaintenanceWorker(db, deps);
  worker.start(deps.intervalMs ?? HOUR_MS);
  return { stop: () => worker.stop() };
}
