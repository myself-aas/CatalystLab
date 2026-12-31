// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { createAgent } from '../../../server/agents/repository';
import { stubModel } from '../../../server/agents/models';
import { mockTools, type ToolRuntime } from '../../../server/agents/tools';
import { advanceRun as runtimeAdvance, startRun as runtimeStart } from '../../../server/agents/runtime';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;
let nowMs = Date.now();
const seenBodies: string[] = [];

interface RecordedCall {
  toolId: string;
  input: Record<string, string>;
  key: string;
}

const calls: RecordedCall[] = [];
const countingTools: ToolRuntime = {
  call: async (toolId, input, ctx) => {
    calls.push({ toolId, input: { ...input }, key: ctx.idempotencyKey });
    return mockTools.call(toolId, input, ctx);
  },
};

interface RunBody {
  id: string;
  agentId: string;
  version: number | null;
  mode: string;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  output: string | null;
  startedAt: string;
  finishedAt: string | null;
  events: { seq: number; type: string; nodeId: string | null; detail: Record<string, unknown>; at: string }[];
  approval: { id: string; nodeId: string; summary: string; expiresAt: string } | null;
}

function templateManifest(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`unknown template ${id}`);
  return structuredClone(found.manifest);
}

function sampleInput(id: string): Record<string, string> {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`unknown template ${id}`);
  return { ...found.sampleInput };
}

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'a'): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${baseUrl}${pathname}`, { ...init, headers });
  seenBodies.push(await response.clone().text());
  return response;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });

async function createAgentHttp(user: string, templateId: string): Promise<{ id: string; revision: number; manifest: AgentManifest }> {
  const response = await call('/api/agents', json({ templateId }), user);
  expect(response.status).toBe(201);
  const body = await response.json() as { agent: { id: string; revision: number; manifest: AgentManifest } };
  return body.agent;
}

async function startRunHttp(user: string, agentId: string, body: unknown): Promise<Response> {
  return call(`/api/agents/${agentId}/runs`, json(body), user);
}

async function runJson(response: Response): Promise<RunBody> {
  const body = await response.json() as { ok: boolean; run: RunBody };
  return body.run;
}

async function auditActions(runId: string): Promise<string[]> {
  const { sql } = await import('drizzle-orm');
  const result = await testDb.db.execute(sql`SELECT action FROM audit_events WHERE target_id = ${runId} ORDER BY created_at ASC`);
  const rows = ((result as unknown as { rows?: { action: string }[] }).rows
    ?? (result as unknown as { action: string }[]));
  return rows.map((r) => r.action);
}

/** DB facade whose writes fail once `state.crashed` flips: a dead process that cannot persist anything else. */
function crashableDb(real: typeof testDb.db, state: { crashed: boolean }): typeof testDb.db {
  const writes = new Set(['transaction', 'insert', 'update', 'delete']);
  return new Proxy(real, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (state.crashed && writes.has(String(prop))) {
          throw new Error('simulated crash: database writes unavailable');
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as typeof testDb.db;
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  const app = express();
  app.use('/api/agents', createAgentRouter({
    enabled: () => enabled,
    getDb: () => testDb.db,
    runtime: { model: stubModel, tools: countingTools, now: () => new Date(nowMs) },
    resolveUser: async (req, res) => {
      const user = req.get('x-test-user');
      if (!user) {
        res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
        return null;
      }
      return `supabase:${user}`;
    },
  }));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  calls.length = 0;
  nowMs = Date.now();
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await testDb.close();
});

describe('runs API flag', () => {
  it('answers 404 for runs routes when disabled, before authentication', async () => {
    enabled = false;
    const response = await call('/api/agents/some-id/runs', json({ input: {} }), null);
    expect(response.status).toBe(404);
    enabled = true;
  });
});

describe('runs lifecycle', () => {
  it('starts a hotel run, pauses for approval, books exactly once after approval', async () => {
    const user = 'life-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');

    const started = await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') });
    expect(started.status).toBe(201);
    const run = await runJson(started);
    expect(run).toMatchObject({ status: 'waiting_approval', mode: 'simulation', version: null, output: null });
    expect(run.approval).toMatchObject({ nodeId: 'book' });
    expect(run.approval?.summary).toContain('hotel-001');
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(0);

    const decided = await call(`/api/agents/${agent.id}/runs/${run.id}/approvals/${run.approval!.id}`, json({ decision: 'approved' }), user);
    expect(decided.status).toBe(200);
    const decidedRun = await runJson(decided);
    expect(decidedRun).toMatchObject({ status: 'succeeded', output: 'Booked: BOOKING-1001', approval: null });
    expect(decidedRun.events.map((e) => e.type)).toContain('approval_decided');
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(1);

    expect(await auditActions(run.id)).toEqual(['run.started', 'run.approval_decided']);

    const fetched = await call(`/api/agents/${agent.id}/runs/${run.id}`, {}, user);
    expect(fetched.status).toBe(200);
    await expect(fetched.json()).resolves.toMatchObject({ run: { id: run.id, status: 'succeeded' } });

    const listed = await call(`/api/agents/${agent.id}/runs`, {}, user);
    const listBody = await listed.json() as { runs: RunBody[] };
    expect(listBody.runs).toHaveLength(1);
    expect(listBody.runs[0]).toMatchObject({ id: run.id, status: 'succeeded' });
    expect(listBody.runs[0].events).toBeUndefined();

    const cancelDone = await call(`/api/agents/${agent.id}/runs/${run.id}/cancel`, json({}), user);
    expect(cancelDone.status).toBe(409);
  });

  it('runs a published version instead of the draft when version is given', async () => {
    const user = 'version-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const published = await call(`/api/agents/${agent.id}/publish`, json({ revision: 1 }), user);
    expect(published.status).toBe(201);

    const edited = structuredClone(agent.manifest);
    const doneNode = edited.workflow.nodes.find((n) => n.id === 'done');
    if (!doneNode || doneNode.kind !== 'output') throw new Error('done node missing');
    doneNode.config.text = 'Draft run: {{booking}}';
    const saved = await call(`/api/agents/${agent.id}`, put({ manifest: edited, revision: 1 }), user);
    expect(saved.status).toBe(200);

    const versioned = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking'), version: 1 }));
    expect(versioned.version).toBe(1);
    const approvedVersioned = await call(`/api/agents/${agent.id}/runs/${versioned.id}/approvals/${versioned.approval!.id}`, json({ decision: 'approved' }), user);
    expect(await runJson(approvedVersioned)).toMatchObject({ status: 'succeeded', output: 'Booked: BOOKING-1001' });

    const draft = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') }));
    expect(draft.version).toBeNull();
    const approvedDraft = await call(`/api/agents/${agent.id}/runs/${draft.id}/approvals/${draft.approval!.id}`, json({ decision: 'approved' }), user);
    expect(await runJson(approvedDraft)).toMatchObject({ status: 'succeeded', output: 'Draft run: BOOKING-1001' });
  });

  it('validates run bodies: exact input keys, value length, known version', async () => {
    const user = 'validation-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const good = sampleInput('hotel-booking');

    expect((await startRunHttp(user, agent.id, {})).status).toBe(400);
    expect((await startRunHttp(user, agent.id, { input: { city: 'Kyoto' } })).status).toBe(400);
    expect((await startRunHttp(user, agent.id, { input: { ...good, extra: 'x' } })).status).toBe(400);
    expect((await startRunHttp(user, agent.id, { input: { ...good, guest: 'x'.repeat(2001) } })).status).toBe(400);
    expect((await startRunHttp(user, agent.id, { input: good, version: 99 })).status).toBe(404);
    expect((await startRunHttp(user, agent.id, { input: good, workspaceId: 'ws-1' })).status).toBe(400);
    expect((await startRunHttp(user, agent.id, { input: good })).status).toBe(201);
  });

  it('answers 422 with issues for a draft whose manifest has unreachable nodes', async () => {
    const userId = 'supabase:issues-owner';
    const manifest = templateManifest('support-triage');
    manifest.workflow.nodes.push({ id: 'orphan', kind: 'llm', label: 'Orphan', config: { prompt: 'Hi', outputKey: 'orphan' } });
    const created = await createAgent(testDb.db, userId, manifest);
    if (created.kind !== 'ok') throw new Error(`createAgent ${created.kind}`);

    const response = await startRunHttp('issues-owner', created.value.id, { input: { question: 'Help?' } });
    expect(response.status).toBe(422);
    const body = await response.json() as { issues: { code: string; nodeId?: string }[] };
    expect(body.issues).toContainEqual(expect.objectContaining({ code: 'unreachable', nodeId: 'orphan' }));
  });

  it('gives 429 on the eleventh active run in a workspace', async () => {
    const user = 'limit-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    for (let i = 0; i < 10; i++) {
      const response = await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') });
      expect(response.status, `run ${i + 1}`).toBe(201);
    }
    const eleventh = await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') });
    expect(eleventh.status).toBe(429);
  });
});

describe('run idempotency keys (Slice B)', () => {
  it('same key + same payload replays the original run (200, no duplicate audit or row)', async () => {
    const user = 'idem-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const body = { input: sampleInput('hotel-booking'), idempotencyKey: 'start-1' };

    const first = await startRunHttp(user, agent.id, body);
    expect(first.status).toBe(201);
    const firstRun = await runJson(first);

    const replay = await startRunHttp(user, agent.id, body);
    expect(replay.status).toBe(200);
    const replayRun = await runJson(replay);
    expect(replayRun.id).toBe(firstRun.id);

    expect(await auditActions(firstRun.id)).toEqual(['run.started']);
    const listed = await (await call(`/api/agents/${agent.id}/runs`, {}, user)).json() as { runs: RunBody[] };
    expect(listed.runs).toHaveLength(1);
  });

  it('concurrent same-key starts create exactly one run (201 + 200 replay)', async () => {
    const user = 'idem-owner-race';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const body = { input: sampleInput('hotel-booking'), idempotencyKey: 'race-key' };

    const [r1, r2] = await Promise.all([
      startRunHttp(user, agent.id, body),
      startRunHttp(user, agent.id, body),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect((await runJson(r1)).id).toBe((await runJson(r2)).id);
    const listed = await (await call(`/api/agents/${agent.id}/runs`, {}, user)).json() as { runs: RunBody[] };
    expect(listed.runs).toHaveLength(1);
  });

  it('same key for a different agent in the workspace is a 409 conflict', async () => {
    const user = 'idem-owner-2';
    const first = await createAgentHttp(user, 'hotel-booking');
    const second = await createAgentHttp(user, 'hotel-booking');
    const body = { input: sampleInput('hotel-booking'), idempotencyKey: 'shared-key' };
    expect((await startRunHttp(user, first.id, body)).status).toBe(201);

    const conflict = await startRunHttp(user, second.id, body);
    expect(conflict.status).toBe(409);
    await expect(conflict.json()).resolves.toMatchObject({ ok: false });
  });

  it('different keys (or no key) start distinct runs', async () => {
    const user = 'idem-owner-3';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const a = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking'), idempotencyKey: 'k-a' }));
    const b = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking'), idempotencyKey: 'k-b' }));
    const c = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') }));
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
  });

  it('keys are scoped per workspace: another owner may reuse the same key value', async () => {
    const one = await createAgentHttp('idem-owner-4', 'hotel-booking');
    const two = await createAgentHttp('idem-owner-5', 'hotel-booking');
    const body = { input: sampleInput('hotel-booking'), idempotencyKey: 'same-value' };
    expect((await startRunHttp('idem-owner-4', one.id, body)).status).toBe(201);
    expect((await startRunHttp('idem-owner-5', two.id, body)).status).toBe(201);
  });

  it('empty or oversized keys are 400', async () => {
    const user = 'idem-owner-6';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const empty = await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking'), idempotencyKey: '' });
    expect(empty.status).toBe(400);
    const huge = await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking'), idempotencyKey: 'k'.repeat(129) });
    expect(huge.status).toBe(400);
  });
});

describe('approvals over HTTP', () => {
  it('two parallel approvals give one 200, one 409 and exactly one booking', async () => {
    const user = 'parallel-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const run = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') }));
    const approvalId = run.approval!.id;

    const responses = await Promise.all([
      call(`/api/agents/${agent.id}/runs/${run.id}/approvals/${approvalId}`, json({ decision: 'approved' }), user),
      call(`/api/agents/${agent.id}/runs/${run.id}/approvals/${approvalId}`, json({ decision: 'approved' }), user),
    ]);
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(1);

    const fetched = await runJson(await call(`/api/agents/${agent.id}/runs/${run.id}`, {}, user));
    expect(fetched).toMatchObject({ status: 'succeeded', output: 'Booked: BOOKING-1001' });
  });

  it('approving after cancel gives 409, and cancelling a cancelled run also gives 409', async () => {
    const user = 'cancel-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const run = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') }));

    const cancelled = await call(`/api/agents/${agent.id}/runs/${run.id}/cancel`, json({}), user);
    expect(cancelled.status).toBe(200);
    expect(await runJson(cancelled)).toMatchObject({ status: 'cancelled', approval: null });
    expect(await auditActions(run.id)).toContain('run.cancelled');

    const lateApprove = await call(`/api/agents/${agent.id}/runs/${run.id}/approvals/${run.approval!.id}`, json({ decision: 'approved' }), user);
    expect(lateApprove.status).toBe(409);
    const cancelAgain = await call(`/api/agents/${agent.id}/runs/${run.id}/cancel`, json({}), user);
    expect(cancelAgain.status).toBe(409);
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(0);
  });

  it('approving after expiry gives 409 and the run becomes failed with approval_expired', async () => {
    const user = 'expiry-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const run = await runJson(await startRunHttp(user, agent.id, { input: sampleInput('hotel-booking') }));
    expect(run.status).toBe('waiting_approval');

    nowMs += 25 * 60 * 60 * 1000;
    const late = await call(`/api/agents/${agent.id}/runs/${run.id}/approvals/${run.approval!.id}`, json({ decision: 'approved' }), user);
    expect(late.status).toBe(409);

    const fetched = await runJson(await call(`/api/agents/${agent.id}/runs/${run.id}`, {}, user));
    expect(fetched).toMatchObject({ status: 'failed', errorCode: 'approval_expired' });
    nowMs = Date.now();
  });

  it('another tenant gets 404 on all five run routes', async () => {
    const owner = 'tenant-owner';
    const agent = await createAgentHttp(owner, 'hotel-booking');
    const run = await runJson(await startRunHttp(owner, agent.id, { input: sampleInput('hotel-booking') }));
    const intruder = 'mallory';

    expect((await startRunHttp(intruder, agent.id, { input: sampleInput('hotel-booking') })).status).toBe(404);
    expect((await call(`/api/agents/${agent.id}/runs`, {}, intruder)).status).toBe(404);
    expect((await call(`/api/agents/${agent.id}/runs/${run.id}`, {}, intruder)).status).toBe(404);
    expect((await call(`/api/agents/${agent.id}/runs/${run.id}/approvals/${run.approval!.id}`, json({ decision: 'approved' }), intruder)).status).toBe(404);
    expect((await call(`/api/agents/${agent.id}/runs/${run.id}/cancel`, json({}), intruder)).status).toBe(404);
  });

  it('an editor gets 403 when approverRoles is owner-only; the owner can decide; a viewer cannot start runs', async () => {
    const manifest = templateManifest('hotel-booking');
    manifest.permissions.approverRoles = ['owner'];
    const created = await createAgent(testDb.db, 'supabase:boss', manifest);
    if (created.kind !== 'ok') throw new Error(`createAgent ${created.kind}`);
    const agentId = created.value.id;
    const workspaceId = created.value.workspaceId;
    await testDb.exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('membership-ed', '${workspaceId}', 'supabase:ed', 'editor')`);
    await testDb.exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('membership-view', '${workspaceId}', 'supabase:view', 'viewer')`);

    const input = sampleInput('hotel-booking');
    expect((await startRunHttp('view', agentId, { input })).status).toBe(403);

    const run = await runJson(await startRunHttp('ed', agentId, { input }));
    expect(run.status).toBe('waiting_approval');

    const editorDecision = await call(`/api/agents/${agentId}/runs/${run.id}/approvals/${run.approval!.id}`, json({ decision: 'approved' }), 'ed');
    expect(editorDecision.status).toBe(403);

    const viewerList = await call(`/api/agents/${agentId}/runs`, {}, 'view');
    expect(viewerList.status).toBe(200);

    const ownerDecision = await call(`/api/agents/${agentId}/runs/${run.id}/approvals/${run.approval!.id}`, json({ decision: 'approved' }), 'boss');
    expect(ownerDecision.status).toBe(200);
    expect(await runJson(ownerDecision)).toMatchObject({ status: 'succeeded' });
  });
});

describe('lease recovery', () => {
  it('GET recovers a running run whose lease expired after a crash', async () => {
    const userId = 'supabase:recover-owner';
    const manifest = templateManifest('support-triage');
    const created = await createAgent(testDb.db, userId, manifest);
    if (created.kind !== 'ok') throw new Error(`createAgent ${created.kind}`);
    const agentId = created.value.id;

    const state = { crashed: false };
    const crashingTools: ToolRuntime = {
      call: async (id, input, ctx) => {
        if (id === 'kb.search') {
          state.crashed = true;
          throw new Error('process died');
        }
        return mockTools.call(id, input, ctx);
      },
    };
    const crashDeps = {
      db: crashableDb(testDb.db, state),
      model: stubModel,
      tools: crashingTools,
      sleep: async () => {},
    };
    const runId = await runtimeStart(crashDeps, {
      workspaceId: created.value.workspaceId,
      agentId,
      version: null,
      manifest,
      startedBy: userId,
      input: { question: 'How do I reset my password?' },
    });
    await expect(runtimeAdvance(crashDeps, runId)).rejects.toThrow('simulated crash');
    await testDb.exec(`UPDATE execution_runs SET lease_until = now() - interval '1 minute' WHERE id = '${runId}'`);

    const recovered = await call(`/api/agents/${agentId}/runs/${runId}`, {}, 'recover-owner');
    expect(recovered.status).toBe(200);
    const run = await runJson(recovered);
    expect(run.status).toBe('waiting_approval');
    expect(calls.filter((c) => c.toolId === 'kb.search')).toHaveLength(1);
    expect(run.events.some((e) => e.type === 'step_finished' && e.nodeId === 'search')).toBe(true);
  });
});

describe('response hygiene', () => {
  it('never exposes workspaceId or owner ids in any response', () => {
    const all = seenBodies.join('\n');
    expect(all).not.toContain('workspaceId');
    expect(all).not.toContain('supabase:');
  });
});
