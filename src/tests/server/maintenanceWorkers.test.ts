// @vitest-environment node
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgent, type Outcome } from '../../../server/agents/repository';
import {
  evaluateAlerts, type ObservabilityOutcome,
} from '../../../server/agents/observability';
import {
  createMaintenanceWorker, runMemoryExpirySweep, runRetentionSweep, SYSTEM_ACTOR,
} from '../../../server/agents/maintenanceWorkers';
import {
  createAlertNotificationRoute, deleteAlertNotificationRoute, deliverAlertNotifications,
  listAlertNotificationRoutes,
} from '../../../server/agents/alertNotifications';
import {
  agentMemories, alertNotificationDeliveries, alertOccurrences, approvals, auditEvents,
  executionRuns, runEvents, runToolCalls,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, seedRunProfilePin, type AgentTestDb } from '../helpers/agentDb';

/**
 * D12 scheduled sweeps (memory expiry, retention) + D13 alert
 * notification routing/delivery, driven here through the maintenance
 * worker exactly as the server entrypoint runs it.
 */

function ok<T>(outcome: Outcome<T> | ObservabilityOutcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === 'support-triage');
  if (!found) throw new Error('no template');
  return structuredClone(found.manifest);
}

const OWNER = 'supabase:a';
const NOW = new Date('2026-12-31T12:00:00.000Z');
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let testDb: AgentTestDb;
let runCounter = 0;

beforeEach(async () => {
  testDb = await createAgentTestDb();
  runCounter = 0;
});

afterEach(async () => {
  await testDb.close();
});

async function createAgentRow() {
  const outcome = await createAgent(testDb.db, OWNER, template());
  if (outcome.kind !== 'ok') throw new Error('agent create failed');
  return outcome.value;
}

async function seedRun(
  agent: { id: string; workspaceId: string },
  overrides: Partial<typeof executionRuns.$inferInsert> = {},
) {
  runCounter += 1;
  const id = overrides.id ?? `run-${runCounter}`;
  const pin = await seedRunProfilePin(testDb.db, agent.id, agent.workspaceId);
  await testDb.db.insert(executionRuns).values({
    id,
    workspaceId: agent.workspaceId,
    agentId: agent.id,
    version: 1,
    manifest: template(),
    mode: 'simulation',
    status: 'succeeded',
    tokensUsed: 10,
    steps: 1,
    startedBy: OWNER,
    startedAt: at(-30 * 60 * 1000),
    finishedAt: at(-30 * 60 * 1000 + 1000),
    profileVersionId: pin.profileVersionId,
    manifestDigest: pin.manifestDigest,
    ...overrides,
  });
  return id;
}

async function seedToolCall(runId: string, status: 'succeeded' | 'failed') {
  runCounter += 1;
  await testDb.db.insert(runToolCalls).values({
    idempotencyKey: `${runId}:tool-${runCounter}`,
    runId,
    nodeId: 'node',
    toolId: 'web_search',
    status,
    inputHash: 'h'.repeat(64),
    createdAt: at(-25 * 60 * 1000),
    updatedAt: at(-24 * 60 * 1000),
  });
}

/** Delivery rows are stamped with DB now(); pull them due onto the fake clock. */
async function makeDeliveriesDue(): Promise<void> {
  await testDb.db.execute(sql`UPDATE alert_notification_deliveries
    SET next_attempt_at = ${NOW}
    WHERE status IN ('pending', 'failed') AND next_attempt_at > ${NOW}`);
}

async function seedMemory(
  agent: { id: string; workspaceId: string },
  key: string,
  expiresAt: Date | null,
) {
  await testDb.db.insert(agentMemories).values({
    id: `mem-${key}`,
    workspaceId: agent.workspaceId,
    agentId: agent.id,
    key,
    value: `value-${key}`,
    expiresAt,
    createdBy: OWNER,
  });
}

describe('memory expiry sweep (D12)', () => {
  it('deletes only expired rows, across the whole table', async () => {
    const agent = await createAgentRow();
    await seedMemory(agent, 'expired', at(-1000));
    await seedMemory(agent, 'live', at(3600_000));
    await seedMemory(agent, 'forever', null);

    const report = await runMemoryExpirySweep(testDb.db, NOW);
    expect(report.deleted).toBe(1);
    const remaining = await testDb.db.select().from(agentMemories);
    expect(remaining.map((row) => row.key).sort()).toEqual(['forever', 'live']);
  });
});

describe('retention sweep (D12)', () => {
  it('purges leaf rows for stale terminal runs as the system actor; summaries survive', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const old = await seedRun(agent, {
      id: 'run-old', status: 'succeeded',
      startedAt: at(-100 * DAY), finishedAt: at(-100 * DAY + 1000),
    });
    await db.insert(runEvents).values([
      { runId: old, seq: 1, type: 'step_started', nodeId: 'n', detail: {}, at: at(-100 * DAY) },
      { runId: old, seq: 2, type: 'run_finished', nodeId: null, detail: {}, at: at(-100 * DAY + 900) },
    ]);
    await db.insert(runToolCalls).values({
      idempotencyKey: `${old}:purge-1`, runId: old, nodeId: 'node', toolId: 'web_search',
      status: 'succeeded', inputHash: 'h'.repeat(64),
      createdAt: at(-100 * DAY), updatedAt: at(-100 * DAY),
    });
    await db.insert(approvals).values({
      id: 'approval-old', runId: old, nodeId: 'approve', inputHash: 'i'.repeat(64),
      summary: 'ok?', status: 'approved', expiresAt: at(-99 * DAY),
      decidedBy: OWNER, decidedAt: at(-100 * DAY + 500), createdAt: at(-100 * DAY + 100),
    });
    const recent = await seedRun(agent, { id: 'run-recent', status: 'succeeded' });
    await db.insert(runEvents).values({
      runId: recent, seq: 1, type: 'step_started', nodeId: 'n', detail: {}, at: at(-1000),
    });

    const report = await runRetentionSweep(db, { now: () => NOW });
    expect(report).toMatchObject({ agents: 1, runEvents: 2, runToolCalls: 1, approvals: 1, errors: 0 });

    const runs = await db.select().from(executionRuns).where(eq(executionRuns.agentId, agent.id));
    expect(runs).toHaveLength(2);
    expect(await db.select().from(runEvents).where(eq(runEvents.runId, old))).toHaveLength(0);
    expect(await db.select().from(runEvents).where(eq(runEvents.runId, recent))).toHaveLength(1);

    const audits = await db.select().from(auditEvents)
      .where(eq(auditEvents.action, 'observability.retention_purged'));
    expect(audits).toHaveLength(1);
    expect(audits[0].actorId).toBe(SYSTEM_ACTOR);
  });
});

describe('alert notification routing (D13)', () => {
  async function fireCriticalAndWarning(agent: { id: string; workspaceId: string }) {
    for (let i = 0; i < 4; i++) await seedRun(agent, { status: 'failed' });
    await seedRun(agent, { status: 'succeeded' });
    const good = await seedRun(agent, { status: 'succeeded' });
    for (let i = 0; i < 3; i++) await seedToolCall(good, 'succeeded');
    for (let i = 0; i < 2; i++) await seedToolCall(good, 'failed');
  }

  it('creates deliveries per matching route severity at evaluation time', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Ledger', channel: 'audit', minSeverity: 'warning',
    }));
    ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Pager', channel: 'webhook', destination: 'https://hooks.example.com/alerts',
      minSeverity: 'critical',
    }));

    await fireCriticalAndWarning(agent);
    const evaluated = ok(await evaluateAlerts(db, OWNER, agent.id, { now: () => NOW }));
    expect(evaluated.created.map((row) => row.ruleId).sort())
      .toEqual(['run_error_rate_high', 'tool_failure_rate_high']);

    const deliveries = await db.select().from(alertNotificationDeliveries);
    // critical → both routes; warning → audit route only.
    expect(deliveries).toHaveLength(3);
    expect(deliveries.filter((d) => d.event === 'firing')).toHaveLength(3);
    expect(deliveries.every((d) => d.status === 'pending')).toBe(true);
  });

  it('delivers audit + webhook, redacting evidence in webhook payloads', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const ledger = ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Ledger', channel: 'audit',
    }));
    const webhook = ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Pager', channel: 'webhook', destination: 'https://hooks.example.com/alerts',
    }));

    // Manual occurrence with sensitive evidence to prove redaction.
    await db.insert(alertOccurrences).values({
      id: 'occ-secret', workspaceId: agent.workspaceId, agentId: agent.id,
      ruleId: 'run_error_rate_high', severity: 'critical', state: 'firing',
      evidence: { token: 'supersecret-value', errorRate: 0.9 },
      value: '0.9', threshold: '0.25',
    });
    await db.insert(alertNotificationDeliveries).values([
      {
        id: 'del-secret', workspaceId: agent.workspaceId, occurrenceId: 'occ-secret',
        routeId: webhook.id, event: 'firing', status: 'pending',
      },
      {
        id: 'del-audit', workspaceId: agent.workspaceId, occurrenceId: 'occ-secret',
        routeId: ledger.id, event: 'firing', status: 'pending',
      },
    ]);
    await makeDeliveriesDue();

    const bodies: string[] = [];
    const report = await deliverAlertNotifications(db, {
      now: () => NOW,
      fetchFn: async (_url, init) => {
        bodies.push(init.body);
        return { status: 200 };
      },
    });
    expect(report).toMatchObject({ claimed: 2, delivered: 2 });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain('supersecret-value');
    expect(bodies[0]).toContain('[redacted]');

    const audits = await db.select().from(auditEvents)
      .where(eq(auditEvents.action, 'observability.alert_notified'));
    expect(audits).toHaveLength(1);
    expect(audits[0].actorId).toBe(SYSTEM_ACTOR);
  });

  it('backs off failing webhooks then dead-letters; deleted routes dead-letter at once', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const route = ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Pager', channel: 'webhook', destination: 'https://hooks.example.com/alerts',
    }));
    await db.insert(alertOccurrences).values({
      id: 'occ-retry', workspaceId: agent.workspaceId, agentId: agent.id,
      ruleId: 'runs_stuck', severity: 'critical', state: 'firing',
      evidence: {}, value: '1', threshold: '0',
    });
    await db.insert(alertNotificationDeliveries).values({
      id: 'del-retry', workspaceId: agent.workspaceId, occurrenceId: 'occ-retry',
      routeId: route.id, event: 'firing', status: 'pending',
    });
    await makeDeliveriesDue();
    const failing = {
      now: () => NOW,
      maxAttempts: 2,
      baseBackoffMs: 1000,
      fetchFn: async () => ({ status: 500 }),
    };
    const first = await deliverAlertNotifications(db, failing);
    expect(first).toMatchObject({ claimed: 1, retried: 1 });
    let [row] = await db.select().from(alertNotificationDeliveries)
      .where(eq(alertNotificationDeliveries.id, 'del-retry'));
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(1);
    expect(String(row.lastError)).toContain('500');

    // Advance past backoff → second failure dead-letters.
    const later = new Date(NOW.getTime() + 5000);
    const second = await deliverAlertNotifications(db, { ...failing, now: () => later });
    expect(second).toMatchObject({ claimed: 1, dead: 1 });
    [row] = await db.select().from(alertNotificationDeliveries)
      .where(eq(alertNotificationDeliveries.id, 'del-retry'));
    expect(row.status).toBe('dead');
    expect(row.attempts).toBe(2);

    // Deleted route: pending delivery dead-letters as unavailable.
    const route2 = ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Temp', channel: 'audit',
    }));
    await db.insert(alertOccurrences).values({
      id: 'occ-gone', workspaceId: agent.workspaceId, agentId: agent.id,
      ruleId: 'runs_stuck', severity: 'warning', state: 'firing',
      evidence: {}, value: '1', threshold: '0',
    });
    await db.insert(alertNotificationDeliveries).values({
      id: 'del-gone', workspaceId: agent.workspaceId, occurrenceId: 'occ-gone',
      routeId: route2.id, event: 'firing', status: 'pending',
    });
    await makeDeliveriesDue();
    ok(await deleteAlertNotificationRoute(db, OWNER, agent.workspaceId, route2.id));
    const third = await deliverAlertNotifications(db, { now: () => later });
    expect(third).toMatchObject({ claimed: 1, dead: 1 });
    const [goneRow] = await db.select().from(alertNotificationDeliveries)
      .where(eq(alertNotificationDeliveries.id, 'del-gone'));
    expect(goneRow.lastError).toContain('route unavailable');
  });

  it('validates webhook destinations and enforces roles on route CRUD', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const bad = await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Bad', channel: 'webhook', destination: 'http://hooks.example.com/alerts',
    });
    expect(bad.kind).toBe('invalid');
    const missing = await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Bad', channel: 'webhook',
    });
    expect(missing.kind).toBe('invalid');

    await db.execute(sql`INSERT INTO memberships (id, workspace_id, user_id, role)
      VALUES ('mem-viewer-alerts', ${agent.workspaceId}, 'supabase:viewer', 'viewer')`);
    expect((await createAlertNotificationRoute(db, 'supabase:viewer', agent.workspaceId, {
      label: 'Viewer', channel: 'audit',
    })).kind).toBe('forbidden');
    expect(ok(await listAlertNotificationRoutes(db, 'supabase:viewer', agent.workspaceId))).toEqual([]);
  });

  it('maintenance worker runOnce combines all three jobs', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    await seedMemory(agent, 'gone', at(-1000));
    ok(await createAlertNotificationRoute(db, OWNER, agent.workspaceId, {
      label: 'Ledger', channel: 'audit',
    }));
    for (let i = 0; i < 4; i++) await seedRun(agent, { status: 'failed' });
    ok(await evaluateAlerts(db, OWNER, agent.id, { now: () => NOW }));
    await makeDeliveriesDue();

    const worker = createMaintenanceWorker(db, { now: () => NOW });
    const report = await worker.runOnce();
    expect(report?.memories.deleted).toBe(1);
    expect(report?.alerts.delivered).toBe(1);
    expect(await worker.runOnce()).not.toBeNull();
  });
});
