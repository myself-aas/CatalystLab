// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgent } from '../../../server/agents/repository';
import { getRunTrace, redactDetail } from '../../../server/agents/observability';
import type { ObservabilityOutcome, OtlpTracePayload } from '../../../server/agents/observability';
import {
  approvals, executionRuns, runEvents, runToolCalls,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, seedRunProfilePin, type AgentTestDb } from '../helpers/agentDb';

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
const T0 = new Date('2026-12-31T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

let testDb: AgentTestDb;

beforeEach(async () => {
  testDb = await createAgentTestDb();
});

afterEach(async () => {
  await testDb.close();
});

async function createAgentRow() {
  const { db } = testDb;
  return createAgent(db, OWNER, template('support-triage'))
    .then((outcome) => {
      if (outcome.kind !== 'ok') throw new Error('agent create failed');
      return outcome.value;
    });
}

async function seedRun(agentId: string, workspaceId: string, overrides: Partial<typeof executionRuns.$inferInsert> = {}) {
  const { db } = testDb;
  const id = overrides.id ?? 'run-1';
  const pin = await seedRunProfilePin(db, agentId, workspaceId);
  await db.insert(executionRuns).values({
    id,
    workspaceId,
    agentId,
    version: 1,
    manifest: template('support-triage'),
    mode: 'simulation',
    status: 'succeeded',
    tokensUsed: 42,
    steps: 3,
    startedBy: OWNER,
    startedAt: at(0),
    finishedAt: at(3000),
    profileVersionId: pin.profileVersionId,
    manifestDigest: pin.manifestDigest,
    ...overrides,
  });
  return id;
}

function spansOf(trace: OtlpTracePayload) {
  return trace.resourceSpans[0]?.scopeSpans[0]?.spans ?? [];
}

describe('redactDetail', () => {
  it('redacts secret-shaped keys at any depth and credential-shaped values', () => {
    const redacted = redactDetail({
      note: 'all good',
      secret: 'shh-secret-12345',
      apiKey: 'key-value-67890',
      nested: { token: 'tok-value-13579', keep: 7 },
      auth: 'Bearer abcdefghij',
      list: ['sk-live-98765', 'plain'],
      count: 3,
      flag: true,
    }) as Record<string, unknown>;
    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('shh-secret-12345');
    expect(serialized).not.toContain('key-value-67890');
    expect(serialized).not.toContain('tok-value-13579');
    expect(serialized).not.toContain('abcdefghij');
    expect(serialized).not.toContain('sk-live-98765');
    expect(redacted['note']).toBe('all good');
    expect(redacted['count']).toBe(3);
    expect(redacted['flag']).toBe(true);
    expect(serialized).toContain('[redacted]');
    expect((redacted['nested'] as Record<string, unknown>)['keep']).toBe(7);
    expect((redacted['list'] as unknown[])[1]).toBe('plain');
  });
});

describe('getRunTrace', () => {
  it('derives root, event, tool, and approval spans with parentage and deterministic ids', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const runId = await seedRun(agent.id, agent.workspaceId);
    await db.insert(runEvents).values([
      { runId, seq: 1, type: 'step_started', nodeId: 'search', detail: { note: 'begin' }, at: at(100) },
      { runId, seq: 2, type: 'step_finished', nodeId: 'search', detail: { note: 'done' }, at: at(900) },
      { runId, seq: 3, type: 'run_finished', nodeId: null, detail: { status: 'succeeded' }, at: at(2900) },
    ]);
    await db.insert(runToolCalls).values({
      idempotencyKey: `${runId}:search:1`,
      runId,
      nodeId: 'search',
      toolId: 'web_search',
      status: 'succeeded',
      result: '3 results',
      inputHash: 'h'.repeat(64),
      createdAt: at(200),
      updatedAt: at(800),
    });
    await db.insert(approvals).values({
      id: 'approval-1',
      runId,
      nodeId: 'approve',
      inputHash: 'i'.repeat(64),
      summary: 'Book it?',
      status: 'approved',
      expiresAt: at(60000),
      decidedBy: OWNER,
      decidedAt: at(1500),
      createdAt: at(1000),
    });

    const trace = ok(await getRunTrace(db, OWNER, agent.id, runId));
    const spans = spansOf(trace);
    const root = spans.find((s) => s.name === 'agent.run');
    expect(root).toBeTruthy();
    expect(root?.parentSpanId).toBeUndefined();
    expect(root?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(root?.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(root?.status.code).toBe(1);
    expect(root?.startTimeUnixNano).toBe(String(BigInt(T0.getTime()) * 1_000_000n));
    expect(root?.endTimeUnixNano).toBe(String(BigInt(at(3000).getTime()) * 1_000_000n));

    const children = spans.filter((s) => s.spanId !== root?.spanId);
    expect(children.length).toBeGreaterThanOrEqual(5);
    for (const child of children) {
      expect(child.parentSpanId).toBe(root?.spanId);
      expect(child.traceId).toBe(root?.traceId);
    }
    expect(new Set(spans.map((s) => s.spanId)).size).toBe(spans.length);

    const toolSpan = spans.find((s) => s.name === 'tool.web_search');
    expect(toolSpan?.status.code).toBe(1);
    expect(toolSpan?.endTimeUnixNano).toBe(String(BigInt(at(800).getTime()) * 1_000_000n));
    const approvalSpan = spans.find((s) => s.name === 'agent.approval');
    expect(approvalSpan).toBeTruthy();
    expect(trace.run).toMatchObject({ id: runId, status: 'succeeded', agentId: agent.id });

    // Deterministic: a second derivation is byte-identical.
    const again = ok(await getRunTrace(db, OWNER, agent.id, runId));
    expect(again).toEqual(trace);
  });

  it('marks failed runs and failed tools with error status', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const runId = await seedRun(agent.id, agent.workspaceId, {
      id: 'run-failed',
      status: 'failed',
      errorCode: 'tool_failed',
      finishedAt: at(2000),
    });
    await db.insert(runToolCalls).values({
      idempotencyKey: `${runId}:book:1`,
      runId,
      nodeId: 'book',
      toolId: 'hotel_book',
      status: 'failed',
      inputHash: 'h'.repeat(64),
      createdAt: at(100),
      updatedAt: at(1900),
    });
    const trace = ok(await getRunTrace(db, OWNER, agent.id, runId));
    const spans = spansOf(trace);
    expect(spans.find((s) => s.name === 'agent.run')?.status.code).toBe(2);
    expect(spans.find((s) => s.name === 'tool.hotel_book')?.status.code).toBe(2);
  });

  it('never leaks secret-shaped detail into the trace payload', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const runId = await seedRun(agent.id, agent.workspaceId, { id: 'run-secret' });
    await db.insert(runEvents).values({
      runId,
      seq: 1,
      type: 'step_started',
      nodeId: 'search',
      detail: {
        note: 'visible-note',
        secret: 'shh-secret-12345',
        nested: { apiKey: 'key-value-67890' },
        auth: 'Bearer abcdefghij',
      },
      at: at(100),
    });
    const trace = ok(await getRunTrace(db, OWNER, agent.id, runId));
    const serialized = JSON.stringify(trace);
    expect(serialized).not.toContain('shh-secret-12345');
    expect(serialized).not.toContain('key-value-67890');
    expect(serialized).not.toContain('abcdefghij');
    expect(serialized).toContain('visible-note');
    expect(serialized).toContain('[redacted]');
  });

  it('returns missing for unknown runs and hides other tenants\' runs', async () => {
    const { db } = testDb;
    const agent = await createAgentRow();
    const runId = await seedRun(agent.id, agent.workspaceId);
    expect(await getRunTrace(db, OWNER, agent.id, 'run-nope')).toEqual({ kind: 'missing' });
    expect(await getRunTrace(db, OTHER, agent.id, runId)).toEqual({ kind: 'missing' });
    const otherAgent = await createAgentRow();
    expect(await getRunTrace(db, OWNER, otherAgent.id, runId)).toEqual({ kind: 'missing' });
  });

  it('lets viewers read traces', async () => {
    const { db, exec } = testDb;
    const agent = await createAgentRow();
    const runId = await seedRun(agent.id, agent.workspaceId);
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-trace-viewer', '${agent.workspaceId}', '${VIEWER}', 'viewer')`);
    const trace = ok(await getRunTrace(db, VIEWER, agent.id, runId));
    expect(trace.run.id).toBe(runId);
  });
});
