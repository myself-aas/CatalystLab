// @vitest-environment node
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgent, type Outcome } from '../../../server/agents/repository';
import {
  addWorkspaceMember, getUsageMeters, getWorkspaceRole, getWorkspaceSummary,
  listWorkspaceMembers, removeWorkspaceMember, setMemberRole, usageMetersToCsv,
} from '../../../server/agents/workspaceObservability';
import {
  agents, auditEvents, executionRuns, runEvents, runToolCalls,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, seedRunProfilePin, type AgentTestDb } from '../helpers/agentDb';

/**
 * D14: workspace-wide aggregation + member administration + usage
 * meters, computed on read from the run ledgers. Tokens stay tokens.
 */

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === 'support-triage');
  if (!found) throw new Error('no template');
  return structuredClone(found.manifest);
}

const OWNER = 'supabase:owner';
const EDITOR = 'supabase:editor';
const VIEWER = 'supabase:viewer';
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

async function createAgentRow(userId = OWNER) {
  const outcome = await createAgent(testDb.db, userId, template());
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

describe('getWorkspaceSummary', () => {
  it('aggregates runs, tokens, tools across agents in the window only', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    await seedRun(agent, { status: 'failed', tokensUsed: 40 });
    await seedRun(agent, { status: 'failed', tokensUsed: 60 });
    const good = await seedRun(agent, { status: 'succeeded', tokensUsed: 100 });
    await seedToolCall(good, 'succeeded');
    await seedToolCall(good, 'failed');
    // Outside the 24h window: counted in meters (30d) but not the summary.
    await seedRun(agent, {
      status: 'succeeded', tokensUsed: 999,
      startedAt: at(-3 * DAY), finishedAt: at(-3 * DAY + 1000),
    });

    const summary = ok(await getWorkspaceSummary(db, OWNER, agent.workspaceId, { now: () => NOW }));
    expect(summary.agents).toBe(1);
    expect(summary.members).toBe(1);
    expect(summary.runs).toMatchObject({ started: 3, sampled: 3, failed: 2 });
    expect(summary.runs.errorRate).toBeCloseTo(2 / 3);
    expect(summary.tokens.total).toBe(200);
    expect(summary.tools).toMatchObject({ calls: 2, failed: 1 });
    expect(summary.perAgent).toHaveLength(1);
    expect(summary.perAgent[0]).toMatchObject({ agentId: agent.id, runs: 3, tokens: 200, finishedRuns: 3 });
  });

  it('hides the workspace from non-members', async () => {
    const agent = await createAgentRow();
    expect(await getWorkspaceSummary(testDb.db, 'supabase:stranger', agent.workspaceId, { now: () => NOW }))
      .toEqual({ kind: 'missing' });
    expect(await getUsageMeters(testDb.db, 'supabase:stranger', agent.workspaceId, { now: () => NOW }))
      .toEqual({ kind: 'missing' });
    expect(await listWorkspaceMembers(testDb.db, 'supabase:stranger', agent.workspaceId))
      .toEqual({ kind: 'missing' });
  });
});

describe('usage meters', () => {
  it('meters a 30-day window and renders quoted CSV rows', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    await seedRun(agent, { status: 'succeeded', tokensUsed: 25 });
    await seedRun(agent, {
      status: 'succeeded', tokensUsed: 75,
      startedAt: at(-10 * DAY), finishedAt: at(-10 * DAY + 1000),
    });
    await seedRun(agent, {
      status: 'succeeded', tokensUsed: 5000,
      startedAt: at(-40 * DAY), finishedAt: at(-40 * DAY + 1000),
    });
    // A name with a comma proves CSV quoting.
    await db.update(agents).set({ name: 'Support, Triage "Pro"' }).where(eq(agents.id, agent.id));

    const meters = ok(await getUsageMeters(db, OWNER, agent.workspaceId, { now: () => NOW }));
    expect(meters.windowDays).toBe(30);
    expect(meters.totals).toMatchObject({ runs: 2, finishedRuns: 2, tokens: 100 });

    const csv = usageMetersToCsv(meters);
    const lines = csv.trimEnd().split('\n');
    expect(lines[0]).toBe(
      'agent_id,agent_name,runs,finished_runs,tokens,tool_calls,tool_failures,deployments,failed_deployments,evaluation_runs',
    );
    expect(lines[1]).toContain('"Support, Triage ""Pro"""');
    expect(lines[1]).toContain(',2,2,100,');
  });
});

describe('member administration', () => {
  it('adds members owner-only, rejects duplicates, and audits', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const ws = agent.workspaceId;

    expect((await addWorkspaceMember(db, VIEWER, ws, { targetUserId: EDITOR, role: 'editor' })).kind)
      .toBe('missing'); // viewer is not a member yet at all

    const added = ok(await addWorkspaceMember(db, OWNER, ws, { targetUserId: EDITOR, role: 'editor' }));
    expect(added).toMatchObject({ userId: EDITOR, role: 'editor' });
    expect(await getWorkspaceRole(db, EDITOR, ws)).toBe('editor');

    // Editor cannot administer; duplicate add conflicts.
    expect((await addWorkspaceMember(db, EDITOR, ws, { targetUserId: VIEWER, role: 'viewer' })).kind)
      .toBe('forbidden');
    expect((await addWorkspaceMember(db, OWNER, ws, { targetUserId: EDITOR, role: 'viewer' })).kind)
      .toBe('conflict');

    ok(await addWorkspaceMember(db, OWNER, ws, { targetUserId: VIEWER, role: 'viewer' }));
    const members = ok(await listWorkspaceMembers(db, VIEWER, ws));
    expect(members.map((m) => m.userId)).toEqual([OWNER, EDITOR, VIEWER]);

    const audits = await db.select().from(auditEvents)
      .where(eq(auditEvents.action, 'workspace.member_added'));
    expect(audits).toHaveLength(2);
    expect(audits[0].actorId).toBe(OWNER);
  });

  it('refuses to demote or remove the last owner; role changes audit', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const ws = agent.workspaceId;

    expect((await setMemberRole(db, OWNER, ws, OWNER, 'editor')).kind).toBe('conflict');
    expect((await removeWorkspaceMember(db, OWNER, ws, OWNER)).kind).toBe('conflict');

    ok(await addWorkspaceMember(db, OWNER, ws, { targetUserId: EDITOR, role: 'owner' }));
    // Now demotion/removal of either owner is fine; last-owner guard lifts.
    const demoted = ok(await setMemberRole(db, OWNER, ws, OWNER, 'editor'));
    expect(demoted.role).toBe('editor');
    expect((await removeWorkspaceMember(db, EDITOR, ws, OWNER)).kind).toBe('ok');

    const roleAudits = await db.select().from(auditEvents)
      .where(eq(auditEvents.action, 'workspace.member_role_changed'));
    expect(roleAudits).toHaveLength(1);
    expect(roleAudits[0].detail).toMatchObject({ userId: OWNER, from: 'owner', to: 'editor' });

    // Removed member loses access entirely.
    expect(await getWorkspaceRole(db, OWNER, ws)).toBeNull();
    expect((await listWorkspaceMembers(db, OWNER, ws)).kind).toBe('missing');
  });

  it('ignores run detail rows in aggregation sanity (events never metered)', async () => {
    const agent = await createAgentRow();
    const runId = await seedRun(agent, { status: 'succeeded', tokensUsed: 5 });
    await testDb.db.insert(runEvents).values({
      runId, seq: 1, type: 'step_started', nodeId: 'n', detail: {}, at: at(-1000),
    });
    const meters = ok(await getUsageMeters(testDb.db, OWNER, agent.workspaceId, { now: () => NOW }));
    expect(meters.totals.runs).toBe(1);
    expect(meters.totals.tokens).toBe(5);
    // Execute a stray write so the sql import is exercised by the harness.
    await testDb.db.execute(sql`SELECT 1`);
  });
});
