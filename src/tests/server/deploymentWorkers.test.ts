// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentDb } from '../../../server/agents/db';
import {
  backoffMs, createDeploymentOutboxWorker, publishOutboxBatch,
  runReconciliationSweep, type OutboxHandler,
} from '../../../server/agents/deploymentWorkers';
import { deploymentAdapters, type DeploymentAdapter } from '../../../server/agents/deploymentAdapters';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D8: outbox publisher (claim → deliver → retry/backoff → dead-letter),
 * worker overlap protection, and scheduled reconciliation sweeps
 * emitting drift events through the same outbox.
 */

let testDb: AgentTestDb;
let nowMs: number;
const T0 = Date.parse('2026-12-31T00:00:00.000Z');

beforeAll(async () => {
  testDb = await createAgentTestDb();
  nowMs = T0;
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec("INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1')");
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('mem-w-owner', 'ws-1', 'owner-1', 'owner')
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
  );
  await testDb.exec(
    "INSERT INTO agents (id, workspace_id, name, draft) VALUES ('agent-1', 'ws-1', 'Agent One', '{}'::jsonb)",
  );
  const { db } = testDb;
  await db.execute(sql`INSERT INTO deployment_jobs
    (id, workspace_id, agent_id, version, profile_version_id, target_kind, target_config, state,
     idempotency_key, plan_hash, manifest_digest, adapter_version, created_by)
    VALUES
    ('job-active', 'ws-1', 'agent-1', 1, NULL, 'website_widget', '{}'::jsonb, 'active',
     'key-active', 'plan-hash', 'manifest-digest', 'website_widget@1', 'owner-1'),
    ('job-planned', 'ws-1', 'agent-1', 1, NULL, 'website_widget', '{}'::jsonb, 'planned',
     'key-planned', 'plan-hash', 'manifest-digest', 'website_widget@1', 'owner-1')`);
  await db.execute(sql`INSERT INTO deployment_installations
    (id, job_id, workspace_id, agent_id, target_kind, destination_external_id, artifact,
     artifact_digest, manifest_digest, version, state, health_state)
    VALUES
    ('inst-active', 'job-active', 'ws-1', 'agent-1', 'website_widget', 'widget-bogus', '<artifact>',
     'bogus-digest', 'manifest-digest', 1, 'active', 'healthy'),
    ('inst-planned', 'job-planned', 'ws-1', 'agent-1', 'website_widget', 'widget-bogus-2', '<artifact>',
     'bogus-digest-2', 'manifest-digest', 1, 'active', 'healthy')`);
});

afterAll(async () => {
  await testDb.close();
});

async function rows(db: AgentDb, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  return (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
}

const now = () => new Date(nowMs);

async function insertOutbox(id: string, eventType = 'deployment.verified', aggregateId = 'job-active', createdOffsetMs = 0): Promise<void> {
  const { db } = testDb;
  await db.execute(sql`INSERT INTO deployment_outbox
    (id, workspace_id, aggregate_id, event_type, payload, next_attempt_at, created_at)
    VALUES (${id}, 'ws-1', ${aggregateId}, ${eventType}, '{}'::jsonb, ${new Date(nowMs)},
    ${new Date(T0 + createdOffsetMs)})`);
}

async function outboxRow(id: string): Promise<Record<string, unknown>> {
  const found = await rows(testDb.db, sql`SELECT * FROM deployment_outbox WHERE id = ${id}`);
  return found[0];
}

describe('backoff schedule', () => {
  it('doubles per failure and caps', () => {
    const cfg = { baseBackoffMs: 1000, maxBackoffMs: 10_000 };
    expect(backoffMs(1, cfg)).toBe(1000);
    expect(backoffMs(2, cfg)).toBe(2000);
    expect(backoffMs(3, cfg)).toBe(4000);
    expect(backoffMs(9, cfg)).toBe(10_000);
  });
});

describe('outbox publisher', () => {
  it('publishes due rows via the default audit handler and never redelivers', async () => {
    const { db } = testDb;
    nowMs = T0;
    await insertOutbox('ob-pub-1', 'deployment.verified', 'job-active', 1);
    await insertOutbox('ob-pub-2', 'deployment.started', 'job-active', 2);

    const report = await publishOutboxBatch(db, { now });
    expect(report).toMatchObject({ claimed: 2, published: 2, retried: 0, deadLettered: 0 });

    expect((await outboxRow('ob-pub-1')).published_at).toBeTruthy();
    expect((await outboxRow('ob-pub-2')).attempts).toBe(0);

    const audits = await rows(db, sql`SELECT action FROM audit_events WHERE action = 'deployment.outbox.published' AND target_id IN ('ob-pub-1', 'ob-pub-2')`);
    expect(audits).toHaveLength(2);

    const again = await publishOutboxBatch(db, { now });
    expect(again.claimed).toBe(0);
  });

  it('retries with exponential backoff until the handler succeeds', async () => {
    const { db } = testDb;
    nowMs = T0 + 100_000;
    await insertOutbox('ob-retry-1', 'deployment.custom', 'agg-retry', 3);
    let calls = 0;
    const handler: OutboxHandler = async (event) => {
      if (event.id !== 'ob-retry-1') return;
      calls += 1;
      if (calls < 3) throw new Error(`boom ${calls}`);
    };
    const deps = { now, baseBackoffMs: 1000, handlers: { 'deployment.custom': handler } };

    const first = await publishOutboxBatch(db, deps);
    expect(first).toMatchObject({ claimed: 1, retried: 1 });
    let row = await outboxRow('ob-retry-1');
    expect(row.attempts).toBe(1);
    expect(String(row.last_error)).toContain('boom 1');
    expect(new Date(String(row.next_attempt_at)).getTime()).toBe(nowMs + 1000);

    // Not yet due: same clock claims nothing.
    expect((await publishOutboxBatch(db, deps)).claimed).toBe(0);

    nowMs += 1000;
    expect((await publishOutboxBatch(db, deps)).retried).toBe(1);
    row = await outboxRow('ob-retry-1');
    expect(row.attempts).toBe(2);
    expect(new Date(String(row.next_attempt_at)).getTime()).toBe(nowMs + 2000);

    nowMs += 2000;
    const third = await publishOutboxBatch(db, deps);
    expect(third).toMatchObject({ claimed: 1, published: 1 });
    row = await outboxRow('ob-retry-1');
    expect(row.published_at).toBeTruthy();
    expect(row.attempts).toBe(2);
    expect(row.last_error).toBeNull();
    expect(calls).toBe(3);
  });

  it('dead-letters after the attempt budget and stops claiming', async () => {
    const { db } = testDb;
    nowMs = T0 + 200_000;
    await insertOutbox('ob-dead-1', 'deployment.custom', 'agg-dead', 4);
    const handler: OutboxHandler = async (event) => {
      if (event.id === 'ob-dead-1') throw new Error('always fails');
    };
    const deps = { now, baseBackoffMs: 100, maxAttempts: 3, handlers: { 'deployment.custom': handler } };

    await publishOutboxBatch(db, deps);
    nowMs += 100;
    await publishOutboxBatch(db, deps);
    nowMs += 200;
    const third = await publishOutboxBatch(db, deps);
    expect(third).toMatchObject({ claimed: 1, deadLettered: 1 });

    const row = await outboxRow('ob-dead-1');
    expect(row.dead_at).toBeTruthy();
    expect(row.published_at).toBeFalsy();
    expect(row.attempts).toBe(3);
    expect(String(row.last_error)).toContain('always fails');

    const audits = await rows(db, sql`SELECT action FROM audit_events WHERE action = 'deployment.outbox.dead_lettered' AND target_id = 'ob-dead-1'`);
    expect(audits).toHaveLength(1);

    nowMs += 60_000;
    expect((await publishOutboxBatch(db, deps)).claimed).toBe(0);
  });

  it('delivers in created order, one batch page at a time', async () => {
    const { db } = testDb;
    nowMs = T0 + 300_000;
    await insertOutbox('ob-ord-1', 'deployment.custom', 'agg-ord', 10);
    await insertOutbox('ob-ord-2', 'deployment.custom', 'agg-ord', 11);
    const delivered: string[] = [];
    const handler: OutboxHandler = async (event) => { delivered.push(event.id); };
    const deps = { now, batchSize: 1, handlers: { 'deployment.custom': handler } };

    await publishOutboxBatch(db, deps);
    expect(delivered).toEqual(['ob-ord-1']);
    await publishOutboxBatch(db, deps);
    expect(delivered).toEqual(['ob-ord-1', 'ob-ord-2']);
  });

  it('worker runOnce refuses to overlap itself', async () => {
    const { db } = testDb;
    nowMs = T0 + 400_000;
    await insertOutbox('ob-overlap-1', 'deployment.custom', 'agg-overlap', 20);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const handler: OutboxHandler = async (event) => {
      if (event.id === 'ob-overlap-1') await gate;
    };
    const worker = createDeploymentOutboxWorker(db, {
      now, handlers: { 'deployment.custom': handler },
    });

    const first = worker.runOnce();
    expect(await worker.runOnce()).toBeNull();
    release();
    const report = await first;
    expect(report).toMatchObject({ published: 1 });
  });

  it('interval worker publishes without manual triggering', async () => {
    const { db } = testDb;
    nowMs = T0 + 500_000;
    await insertOutbox('ob-timer-1', 'deployment.verified', 'job-active', 30);
    const worker = createDeploymentOutboxWorker(db, {});
    worker.start(15);
    try {
      await vi.waitFor(async () => {
        expect((await outboxRow('ob-timer-1')).published_at).toBeTruthy();
      }, { timeout: 5000, interval: 25 });
    } finally {
      worker.stop();
    }
  });
});

describe('reconciliation sweep', () => {
  function adaptersWith(reconcile: DeploymentAdapter['reconcile']): typeof deploymentAdapters {
    return {
      ...deploymentAdapters,
      website_widget: { ...deploymentAdapters.website_widget, reconcile },
    };
  }

  it('real adapters detect drift against bogus seeded installation ids', async () => {
    const { db } = testDb;
    const report = await runReconciliationSweep(db, {});
    // Only the active job/installation pair is examined; the planned
    // job is skipped even though its installation row says active.
    expect(report.examined).toBe(1);
    expect(report.drifted).toBe(1);
    expect(report.driftJobIds).toContain('job-active');

    const events = await rows(db, sql`SELECT payload FROM deployment_outbox
      WHERE event_type = 'deployment.drift_detected' AND aggregate_id = 'job-active'`);
    expect(events.length).toBeGreaterThanOrEqual(1);
    const payload = events[0].payload as { drift?: string[] };
    expect(payload.drift?.some((line) => line.includes('drift'))).toBe(true);
  });

  it('reports in-sync when the adapter confirms observed state', async () => {
    const { db } = testDb;
    const report = await runReconciliationSweep(db, {
      adapters: adaptersWith(() => ({ inSync: true, drift: [] })),
    });
    expect(report).toMatchObject({ examined: 1, inSync: 1, drifted: 0, errors: 0 });
  });

  it('counts adapter failures per job without aborting the sweep', async () => {
    const { db } = testDb;
    const seen: string[] = [];
    const report = await runReconciliationSweep(db, {
      adapters: adaptersWith(() => { throw new Error('adapter exploded'); }),
      onError: (where) => { seen.push(where); },
    });
    expect(report).toMatchObject({ examined: 1, errors: 1, drifted: 0 });
    expect(seen.some((where) => where.includes('job-active'))).toBe(true);
  });

  it('drift events flow through the publisher', async () => {
    const { db } = testDb;
    nowMs = T0 + 600_000;
    // Fresh sweep → fresh drift event; normalize its due time onto the
    // fake clock (the sweep stamps next_attempt_at with DB now()).
    const sweep = await runReconciliationSweep(db, {});
    expect(sweep.drifted).toBe(1);
    await db.execute(sql`UPDATE deployment_outbox SET next_attempt_at = ${new Date(nowMs)}
      WHERE event_type = 'deployment.drift_detected' AND published_at IS NULL AND dead_at IS NULL`);
    const before = await rows(db, sql`SELECT id FROM deployment_outbox WHERE event_type = 'deployment.drift_detected' AND published_at IS NULL`);
    expect(before.length).toBeGreaterThanOrEqual(1);
    const report = await publishOutboxBatch(db, { now });
    expect(report.published).toBeGreaterThanOrEqual(1);
    const after = await rows(db, sql`SELECT id FROM deployment_outbox WHERE event_type = 'deployment.drift_detected' AND published_at IS NULL`);
    expect(after).toHaveLength(0);
  });
});
