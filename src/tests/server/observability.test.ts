// @vitest-environment node
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgent } from '../../../server/agents/repository';
import {
  acknowledgeAlert, evaluateAlerts, getAgentMetrics, listAlerts,
  type ObservabilityOutcome,
} from '../../../server/agents/observability';
import {
  agentProfiles, agentProfileVersions, alertOccurrences, deploymentJobs,
  evaluationDatasets, evaluationRuns, executionRuns, runToolCalls,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

function ok<T>(outcome: ObservabilityOutcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`no template ${id}`);
  return structuredClone(found.manifest);
}

const OWNER = 'supabase:a';
const OTHER = 'supabase:b';
const VIEWER = 'supabase:viewer';
const NOW = new Date('2026-12-31T12:00:00.000Z');
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const HOUR = 60 * 60 * 1000;
const deps = { now: () => NOW };

let testDb: AgentTestDb;

beforeEach(async () => {
  testDb = await createAgentTestDb();
});

afterEach(async () => {
  await testDb.close();
});

async function createAgentRow() {
  const outcome = await createAgent(testDb.db, OWNER, template('support-triage'));
  if (outcome.kind !== 'ok') throw new Error('agent create failed');
  return outcome.value;
}

let runCounter = 0;
async function seedRun(
  agent: { id: string; workspaceId: string },
  overrides: Partial<typeof executionRuns.$inferInsert> = {},
) {
  runCounter += 1;
  const id = overrides.id ?? `run-${runCounter}`;
  await testDb.db.insert(executionRuns).values({
    id,
    workspaceId: agent.workspaceId,
    agentId: agent.id,
    version: 1,
    manifest: template('support-triage'),
    mode: 'simulation',
    status: 'succeeded',
    tokensUsed: 10,
    steps: 1,
    startedBy: OWNER,
    startedAt: at(-30 * 60 * 1000),
    finishedAt: at(-30 * 60 * 1000 + 1000),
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

async function seedDeployment(agent: { id: string; workspaceId: string }, state: string, createdAt: Date) {
  runCounter += 1;
  await testDb.db.insert(deploymentJobs).values({
    id: `job-${runCounter}`,
    workspaceId: agent.workspaceId,
    agentId: agent.id,
    version: 1,
    targetKind: 'website_widget',
    targetConfig: {},
    state: state as never,
    idempotencyKey: `key-${runCounter}`,
    planHash: 'p'.repeat(64),
    manifestDigest: 'd'.repeat(64),
    adapterVersion: 'website-widget@1',
    createdBy: OWNER,
    createdAt,
  });
}

describe('getAgentMetrics', () => {
  it('reports honest zeros for an agent with no runs', async () => {
    const agent = await createAgentRow();
    const metrics = ok(await getAgentMetrics(testDb.db, OWNER, agent.id, deps));
    expect(metrics.runs.started).toBe(0);
    expect(metrics.runs.errorRate).toBe(0);
    expect(metrics.runs.sampled).toBe(0);
    expect(metrics.durationMs.p95).toBeNull();
    expect(metrics.durationMs.sampledFinished).toBe(0);
    expect(metrics.tokens.total).toBe(0);
    expect(metrics.deployments.successRate).toBeNull();
    expect(metrics.evaluations.latestPassRate).toBeNull();
  });

  it('computes windowed RED metrics from seeded rows only', async () => {
    const agent = await createAgentRow();
    // 4 succeeded (1s, 2s, 3s, 10s), 1 failed (4s), 1 cancelled (0.5s).
    const durations = [1000, 2000, 3000, 10000];
    for (const duration of durations) {
      await seedRun(agent, { status: 'succeeded', finishedAt: at(-30 * 60 * 1000 + duration), tokensUsed: 10 });
    }
    await seedRun(agent, { status: 'failed', finishedAt: at(-30 * 60 * 1000 + 4000), tokensUsed: 5 });
    await seedRun(agent, { status: 'cancelled', finishedAt: at(-30 * 60 * 1000 + 500), tokensUsed: 5 });
    // Outside the 24h window: must not count.
    await seedRun(agent, {
      status: 'failed',
      startedAt: at(-48 * HOUR),
      finishedAt: at(-48 * HOUR + 1000),
      tokensUsed: 999,
    });

    const metrics = ok(await getAgentMetrics(testDb.db, OWNER, agent.id, deps));
    expect(metrics.runs.started).toBe(6);
    expect(metrics.runs.byStatus).toMatchObject({ succeeded: 4, failed: 1, cancelled: 1 });
    expect(metrics.runs.sampled).toBe(6);
    expect(metrics.runs.errorRate).toBeCloseTo(2 / 6);
    expect(metrics.durationMs.sampledFinished).toBe(6);
    expect(metrics.durationMs.p50).toBe(2000);
    expect(metrics.durationMs.p95).toBe(10000);
    expect(metrics.tokens.total).toBe(50);
  });

  it('reports tool failure rates and saturation signals', async () => {
    const agent = await createAgentRow();
    const runId = await seedRun(agent);
    await seedToolCall(runId, 'succeeded');
    await seedToolCall(runId, 'succeeded');
    await seedToolCall(runId, 'succeeded');
    await seedToolCall(runId, 'failed');
    await seedToolCall(runId, 'failed');
    // Stuck: running with an expired lease. Stale queue: queued 2h ago.
    // Stale approval: waiting since 2h ago.
    await seedRun(agent, { id: 'run-stuck', status: 'running', startedAt: at(-10 * 60 * 1000), finishedAt: null, leaseUntil: at(-1) });
    await seedRun(agent, { id: 'run-queued-old', status: 'queued', startedAt: at(-2 * HOUR), finishedAt: null });
    await seedRun(agent, { id: 'run-waiting', status: 'waiting_approval', startedAt: at(-2 * HOUR), finishedAt: null });

    const metrics = ok(await getAgentMetrics(testDb.db, OWNER, agent.id, deps));
    expect(metrics.tools.calls).toBe(5);
    expect(metrics.tools.failed).toBe(2);
    expect(metrics.tools.failureRate).toBeCloseTo(0.4);
    expect(metrics.saturation.queued).toBe(1);
    expect(metrics.saturation.running).toBe(1);
    expect(metrics.saturation.stuck).toBe(1);
    expect(metrics.saturation.queuedStale).toBe(1);
    expect(metrics.saturation.waitingApproval).toBe(1);
    expect(metrics.saturation.oldestApprovalWaitMs).toBe(2 * HOUR);
  });

  it('summarizes deployments and latest evaluation pass rate', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    await seedDeployment(agent, 'active', at(-2 * HOUR));
    await seedDeployment(agent, 'failed', at(-3 * HOUR));
    await seedDeployment(agent, 'failed', at(-4 * HOUR));
    // FK chain for an evaluation run.
    await db.insert(agentProfiles).values({
      id: 'profile-1', agentId: agent.id, workspaceId: agent.workspaceId,
      name: 'Main', description: '', createdBy: OWNER,
    });
    await db.insert(agentProfileVersions).values({
      id: 'pv-1', profileId: 'profile-1', workspaceId: agent.workspaceId,
      version: 1, workerType: 'in-process-simulation', modelProvider: 'mock',
      modelId: 'mock', agentVersion: 1, manifest: template('support-triage'),
      manifestDigest: 'd'.repeat(64), grants: [], config: {} as never,
      configSha256: 'c'.repeat(64), createdBy: OWNER,
    });
    await db.insert(evaluationDatasets).values({
      id: 'dataset-1', workspaceId: agent.workspaceId, agentId: agent.id,
      name: 'Suite', createdBy: OWNER,
    });
    await db.insert(evaluationRuns).values({
      id: 'eval-1', workspaceId: agent.workspaceId, agentId: agent.id,
      datasetId: 'dataset-1', profileVersionId: 'pv-1', criteriaVersion: 'v1',
      status: 'completed', total: 10, passed: 8, passRate: '0.8000',
      startedBy: OWNER, createdAt: at(-5 * HOUR), completedAt: at(-4 * HOUR),
    });

    const metrics = ok(await getAgentMetrics(db, OWNER, agent.id, deps));
    expect(metrics.deployments.jobs).toBe(3);
    expect(metrics.deployments.failed).toBe(2);
    expect(metrics.deployments.successRate).toBeCloseTo(1 / 3);
    expect(metrics.evaluations.runs).toBe(1);
    expect(metrics.evaluations.completed).toBe(1);
    expect(metrics.evaluations.latestPassRate).toBeCloseTo(0.8);
  });

  it('hides metrics cross-tenant', async () => {
    const agent = await createAgentRow();
    expect(await getAgentMetrics(testDb.db, OTHER, agent.id, deps)).toEqual({ kind: 'missing' });
  });
});

describe('alerts', () => {
  it('fires run_error_rate_high on a synthetic failure-heavy window and stays silent when healthy', async () => {
    const agent = await createAgentRow();
    for (let i = 0; i < 4; i++) await seedRun(agent, { status: 'failed' });
    await seedRun(agent, { status: 'succeeded' });
    const evaluated = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    const rule = evaluated.rules.find((r) => r.ruleId === 'run_error_rate_high');
    expect(rule?.firing).toBe(true);
    expect(evaluated.created).toHaveLength(1);
    const occurrences = ok(await listAlerts(testDb.db, OWNER, agent.id));
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ ruleId: 'run_error_rate_high', state: 'firing', severity: 'critical' });

    // Re-evaluation must not duplicate the open occurrence.
    const again = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    expect(again.created).toHaveLength(0);
    expect(ok(await listAlerts(testDb.db, OWNER, agent.id))).toHaveLength(1);
  });

  it('fires each remaining rule on its own synthetic incident', async () => {
    const agent = await createAgentRow();
    // Duration rule: 3 finished runs at 60s each.
    for (let i = 0; i < 3; i++) {
      await seedRun(agent, { status: 'succeeded', finishedAt: at(-30 * 60 * 1000 + 60000) });
    }
    // Stuck + stale approval + tool failures + deployment failures.
    const failing = await seedRun(agent, { id: 'run-tools', status: 'succeeded' });
    for (let i = 0; i < 3; i++) await seedToolCall(failing, 'succeeded');
    for (let i = 0; i < 2; i++) await seedToolCall(failing, 'failed');
    await seedRun(agent, { id: 'run-stuck2', status: 'running', startedAt: at(-5 * 60 * 1000), finishedAt: null, leaseUntil: at(-1000) });
    await seedRun(agent, { id: 'run-stale-approval', status: 'waiting_approval', startedAt: at(-2 * HOUR), finishedAt: null });
    await seedDeployment(agent, 'failed', at(-HOUR));
    await seedDeployment(agent, 'failed', at(-HOUR));

    const evaluated = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    const firing = evaluated.rules.filter((r) => r.firing).map((r) => r.ruleId).sort();
    expect(firing).toEqual([
      'approvals_stale',
      'deployment_failures',
      'run_duration_p95_high',
      'runs_stuck',
      'tool_failure_rate_high',
    ]);
    expect(evaluated.created).toHaveLength(5);
  });

  it('stays silent on a healthy agent', async () => {
    const agent = await createAgentRow();
    await seedRun(agent, { status: 'succeeded' });
    const evaluated = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    expect(evaluated.rules.every((r) => !r.firing)).toBe(true);
    expect(evaluated.created).toHaveLength(0);
    expect(ok(await listAlerts(testDb.db, OWNER, agent.id))).toEqual([]);
  });

  it('resolves occurrences when the condition clears', async () => {
    const agent = await createAgentRow();
    for (let i = 0; i < 4; i++) await seedRun(agent, { status: 'failed' });
    ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    // Heal the window: the failures become successes.
    await testDb.db.update(executionRuns).set({ status: 'succeeded' }).where(eq(executionRuns.agentId, agent.id));
    const evaluated = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    expect(evaluated.resolved).toHaveLength(1);
    const occurrences = ok(await listAlerts(testDb.db, OWNER, agent.id));
    expect(occurrences[0]?.state).toBe('resolved');
    expect(occurrences[0]?.resolvedAt).not.toBeNull();
  });

  it('acknowledges firing alerts, refuses viewers, and conflicts on resolved ones', async () => {
    const { db, exec } = testDb;
    const agent = await createAgentRow();
    for (let i = 0; i < 4; i++) await seedRun(agent, { status: 'failed' });
    ok(await evaluateAlerts(db, OWNER, agent.id, deps));
    const [occurrence] = ok(await listAlerts(db, OWNER, agent.id));
    expect(occurrence).toBeTruthy();

    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-obs-viewer', '${agent.workspaceId}', '${VIEWER}', 'viewer')`);
    expect(await acknowledgeAlert(db, VIEWER, agent.id, occurrence!.id)).toEqual({ kind: 'forbidden' });
    expect(await acknowledgeAlert(db, OTHER, agent.id, occurrence!.id)).toEqual({ kind: 'missing' });

    const acked = ok(await acknowledgeAlert(db, OWNER, agent.id, occurrence!.id));
    expect(acked.state).toBe('acknowledged');
    expect(acked.acknowledgedBy).toBe(OWNER);
    // Idempotent second ack.
    expect(ok(await acknowledgeAlert(db, OWNER, agent.id, occurrence!.id)).state).toBe('acknowledged');

    await db.update(executionRuns).set({ status: 'succeeded' }).where(eq(executionRuns.agentId, agent.id));
    ok(await evaluateAlerts(db, OWNER, agent.id, deps));
    expect((await acknowledgeAlert(db, OWNER, agent.id, occurrence!.id)).kind).toBe('conflict');
  });

  it('forbids viewer evaluation and hides alerts cross-tenant', async () => {
    const { db, exec } = testDb;
    const agent = await createAgentRow();
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-obs-viewer2', '${agent.workspaceId}', '${VIEWER}', 'viewer')`);
    expect(await evaluateAlerts(db, VIEWER, agent.id, deps)).toEqual({ kind: 'forbidden' });
    expect(await listAlerts(db, OTHER, agent.id)).toEqual({ kind: 'missing' });
    const rows = await db.select().from(alertOccurrences);
    expect(rows).toEqual([]);
  });
});
