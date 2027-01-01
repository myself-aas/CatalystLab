import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { AgentDb } from './db';
import {
  auditEvents, deploymentInstallations, deploymentJobs, deploymentOutbox,
} from '../db/agentSchema';
import {
  planInputOf, resolveDeps,
  type DeploymentDeps,
} from './deployments';

/**
 * Deployment outbox publisher + retry/backoff worker + scheduled
 * reconciliation sweeps — D8 (WS-09/A9 remainder).
 *
 * The 012 ledger writes outbox rows transactionally with every
 * deployment state transition; this module is the consumer those rows
 * were waiting for. Delivery semantics:
 *  - Batch claims use `FOR UPDATE SKIP LOCKED`, so multiple worker
 *    processes never deliver the same row twice concurrently.
 *  - Failures retry with exponential backoff (next_attempt_at +
 *    attempts); after `maxAttempts` the row is dead-lettered
 *    (dead_at) and stops being claimed, keeping last_error for triage.
 *  - Per-aggregate order is preserved: rows are claimed in created_at
 *    order and processed sequentially. A failed row blocks only
 *    itself (its backoff defers redelivery), never the batch.
 *  - The default handler records an audit event — in this simulation
 *    core the audit ledger is the delivery consumer; real deployments
 *    inject webhook/notification handlers via `handlers`.
 * Reconciliation sweeps re-check every active job/installation pair
 * against its adapter and emit `deployment.drift_detected` outbox
 * events (through the same publisher) when observed state diverges.
 */

export const SYSTEM_ACTOR = 'system:deployment-worker';

export interface OutboxEventRow {
  id: string;
  workspaceId: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  publishedAt: Date | null;
  attempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  deadAt: Date | null;
  createdAt: Date;
}

export interface OutboxHandlerContext {
  db: AgentDb;
  /** 1-based number of the delivery attempt being made. */
  attempt: number;
}

export type OutboxHandler = (
  event: OutboxEventRow,
  ctx: OutboxHandlerContext,
) => Promise<void>;

export interface DeploymentWorkerDeps extends DeploymentDeps {
  /** Per-event-type handlers; fall back to `defaultHandler`. */
  handlers?: Record<string, OutboxHandler>;
  defaultHandler?: OutboxHandler;
  /** Total delivery attempts before dead-lettering. Default 5. */
  maxAttempts?: number;
  /** First retry delay; doubles per failure. Default 1000ms. */
  baseBackoffMs?: number;
  /** Backoff ceiling. Default 60_000ms. */
  maxBackoffMs?: number;
  /** Optional jitter transform applied to the computed delay. */
  jitter?: (delayMs: number, failures: number) => number;
  /** Rows claimed per batch. Default 25. */
  batchSize?: number;
  /** Sweep page size. Default 100. */
  sweepLimit?: number;
  onError?: (where: string, error: unknown) => void;
}

export interface PublishReport {
  claimed: number;
  published: number;
  /** Failures that will be retried after backoff. */
  retried: number;
  /** Failures that exhausted the attempt budget (dead-lettered). */
  deadLettered: number;
}

export interface ReconcileSweepReport {
  examined: number;
  inSync: number;
  drifted: number;
  driftJobIds: string[];
  errors: number;
}

interface WorkerConfig {
  maxAttempts: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  batchSize: number;
  sweepLimit: number;
}

function resolveConfig(deps: DeploymentWorkerDeps): WorkerConfig {
  return {
    maxAttempts: deps.maxAttempts ?? 5,
    baseBackoffMs: deps.baseBackoffMs ?? 1000,
    maxBackoffMs: deps.maxBackoffMs ?? 60_000,
    batchSize: deps.batchSize ?? 25,
    sweepLimit: deps.sweepLimit ?? 100,
  };
}

/** Exponential backoff after `failures` failures (1-based), capped. Pure. */
export function backoffMs(failures: number, config: { baseBackoffMs: number; maxBackoffMs: number }): number {
  const exponent = Math.max(0, failures - 1);
  return Math.min(config.maxBackoffMs, config.baseBackoffMs * 2 ** exponent);
}

function toEventRow(row: Record<string, unknown>): OutboxEventRow {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    aggregateId: String(row.aggregate_id),
    eventType: String(row.event_type),
    payload: (row.payload ?? {}) as Record<string, unknown>,
    publishedAt: row.published_at ? new Date(String(row.published_at)) : null,
    attempts: Number(row.attempts ?? 0),
    nextAttemptAt: new Date(String(row.next_attempt_at)),
    lastError: row.last_error ? String(row.last_error) : null,
    deadAt: row.dead_at ? new Date(String(row.dead_at)) : null,
    createdAt: new Date(String(row.created_at)),
  };
}

/**
 * Atomically claim up to `limit` due rows for this worker token.
 * SKIP LOCKED makes concurrent publishers safe; claimed rows are
 * invisible to other claimants until the outcome update clears the claim.
 */
export async function claimOutboxBatch(
  db: AgentDb,
  token: string,
  now: Date,
  limit: number,
): Promise<OutboxEventRow[]> {
  const result = await db.execute(sql`
    WITH claimed AS (
      SELECT id FROM deployment_outbox
      WHERE published_at IS NULL AND dead_at IS NULL AND next_attempt_at <= ${now}
      ORDER BY created_at ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE deployment_outbox o
    SET claimed_at = ${now}, claim_token = ${token}
    FROM claimed
    WHERE o.id = claimed.id
    RETURNING o.id, o.workspace_id, o.aggregate_id, o.event_type, o.payload,
      o.published_at, o.attempts, o.next_attempt_at, o.last_error, o.dead_at, o.created_at
  `);
  const rows = (result as { rows?: Record<string, unknown>[] }).rows
    ?? (result as unknown as Record<string, unknown>[]);
  return rows.map(toEventRow);
}

async function auditOutbox(
  db: AgentDb,
  workspaceId: string,
  action: string,
  event: OutboxEventRow,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId: SYSTEM_ACTOR,
    action,
    targetType: 'deployment_outbox',
    targetId: event.id,
    detail: { eventType: event.eventType, aggregateId: event.aggregateId, ...detail },
  });
}

/** Default delivery consumer (simulation core): record the delivery in the audit ledger. */
export const auditOutboxHandler: OutboxHandler = async (event, ctx) => {
  await auditOutbox(ctx.db, event.workspaceId, 'deployment.outbox.published', event, {
    attempt: ctx.attempt,
    attemptsBefore: event.attempts,
  });
};

/**
 * Claim one batch and deliver each event through its handler.
 * Returns null when a previous batch from this worker instance is
 * still in flight (intervals must not stack up on a slow consumer).
 */
export async function publishOutboxBatch(
  db: AgentDb,
  deps: DeploymentWorkerDeps = {},
): Promise<PublishReport> {
  const config = resolveConfig(deps);
  const now = deps.now?.() ?? new Date();
  const token = randomUUID();
  const batch = await claimOutboxBatch(db, token, now, config.batchSize);
  const report: PublishReport = { claimed: batch.length, published: 0, retried: 0, deadLettered: 0 };

  for (const event of batch) {
    const handler = deps.handlers?.[event.eventType] ?? deps.defaultHandler ?? auditOutboxHandler;
    const attempt = event.attempts + 1;
    try {
      await handler(event, { db, attempt });
      await db.update(deploymentOutbox)
        .set({ publishedAt: now, claimedAt: null, claimToken: null, lastError: null })
        .where(and(eq(deploymentOutbox.id, event.id), eq(deploymentOutbox.claimToken, token)));
      report.published += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failures = attempt;
      if (failures >= config.maxAttempts) {
        await db.update(deploymentOutbox)
          .set({ attempts: failures, lastError: message, deadAt: now, claimedAt: null, claimToken: null })
          .where(and(eq(deploymentOutbox.id, event.id), eq(deploymentOutbox.claimToken, token)));
        report.deadLettered += 1;
        await auditOutbox(db, event.workspaceId, 'deployment.outbox.dead_lettered', event, {
          attempts: failures, error: message,
        }).catch(() => undefined);
      } else {
        const computed = backoffMs(failures, config);
        const delay = deps.jitter ? deps.jitter(computed, failures) : computed;
        await db.update(deploymentOutbox)
          .set({
            attempts: failures,
            lastError: message,
            nextAttemptAt: new Date(now.getTime() + delay),
            claimedAt: null,
            claimToken: null,
          })
          .where(and(eq(deploymentOutbox.id, event.id), eq(deploymentOutbox.claimToken, token)));
        report.retried += 1;
      }
      deps.onError?.(`outbox delivery ${event.eventType}/${event.id}`, error);
    }
  }
  return report;
}

/** Interval worker with overlap protection; `start` is idempotent, `stop` clears the timer. */
export interface DeploymentOutboxWorker {
  runOnce(): Promise<PublishReport | null>;
  start(intervalMs: number): void;
  stop(): void;
}

export function createDeploymentOutboxWorker(
  db: AgentDb,
  deps: DeploymentWorkerDeps = {},
): DeploymentOutboxWorker {
  let running = false;
  let timer: NodeJS.Timeout | null = null;

  const runOnce = async (): Promise<PublishReport | null> => {
    if (running) return null;
    running = true;
    try {
      return await publishOutboxBatch(db, deps);
    } catch (error) {
      deps.onError?.('outbox publish batch', error);
      return null;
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

/**
 * Scheduled reconciliation sweep (system context — no user): re-check
 * active installations against their adapters; drift emits a
 * `deployment.drift_detected` outbox event for the publisher and an
 * audit row. A failing adapter check counts as an error for that job
 * only; the sweep continues with the rest.
 */
export async function runReconciliationSweep(
  db: AgentDb,
  deps: DeploymentWorkerDeps = {},
): Promise<ReconcileSweepReport> {
  const config = resolveConfig(deps);
  const resolved = resolveDeps(deps);
  const candidates = await db
    .select({ job: deploymentJobs, installation: deploymentInstallations })
    .from(deploymentJobs)
    .innerJoin(deploymentInstallations, eq(deploymentInstallations.jobId, deploymentJobs.id))
    .where(and(eq(deploymentJobs.state, 'active'), eq(deploymentInstallations.state, 'active')))
    .orderBy(asc(deploymentJobs.updatedAt))
    .limit(config.sweepLimit);

  const report: ReconcileSweepReport = {
    examined: candidates.length, inSync: 0, drifted: 0, driftJobIds: [], errors: 0,
  };

  for (const { job, installation } of candidates) {
    try {
      const adapter = resolved.adapters[job.targetKind];
      const outcome = adapter.reconcile(planInputOf(job), {
        externalId: installation.destinationExternalId,
        artifactDigest: installation.artifactDigest,
      });
      if (outcome.inSync) {
        report.inSync += 1;
        continue;
      }
      report.drifted += 1;
      report.driftJobIds.push(job.id);
      await db.insert(deploymentOutbox).values({
        id: randomUUID(),
        workspaceId: job.workspaceId,
        aggregateId: job.id,
        eventType: 'deployment.drift_detected',
        payload: {
          jobId: job.id,
          agentId: job.agentId,
          installationId: installation.id,
          targetKind: job.targetKind,
          drift: outcome.drift,
        },
      });
      await db.insert(auditEvents).values({
        id: randomUUID(),
        workspaceId: job.workspaceId,
        actorId: SYSTEM_ACTOR,
        action: 'deployment.reconcile.drift',
        targetType: 'deployment_job',
        targetId: job.id,
        detail: { agentId: job.agentId, installationId: installation.id, drift: outcome.drift },
      });
    } catch (error) {
      report.errors += 1;
      deps.onError?.(`reconciliation sweep job ${job.id}`, error);
    }
  }
  return report;
}

/**
 * Start both background loops (publisher + sweep). Timers are unref'd
 * so they never keep the process alive on their own. Returns a stop
 * handle; the server entrypoint calls this once at boot.
 */
export function startDeploymentWorkers(
  db: AgentDb,
  deps: DeploymentWorkerDeps & { publishIntervalMs?: number; sweepIntervalMs?: number } = {},
): { stop: () => void } {
  const worker = createDeploymentOutboxWorker(db, deps);
  worker.start(deps.publishIntervalMs ?? 5000);

  let sweepRunning = false;
  const sweep = async (): Promise<void> => {
    if (sweepRunning) return;
    sweepRunning = true;
    try {
      await runReconciliationSweep(db, deps);
    } catch (error) {
      deps.onError?.('reconciliation sweep', error);
    } finally {
      sweepRunning = false;
    }
  };
  const sweepTimer = setInterval(() => { void sweep(); }, deps.sweepIntervalMs ?? 60_000);
  sweepTimer.unref?.();

  return {
    stop(): void {
      worker.stop();
      clearInterval(sweepTimer);
    },
  };
}
