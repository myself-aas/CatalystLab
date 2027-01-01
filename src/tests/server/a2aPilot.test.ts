// @vitest-environment node
import express from 'express';
import { eq } from 'drizzle-orm';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgentRouter } from '../../../server/agents/routes';
import { createAgent, publishAgent } from '../../../server/agents/repository';
import { createSecretStore } from '../../../server/agents/secrets';
import { keyringFromEntries } from '../../crypto/keys';
import {
  auditEvents, executionRuns,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, seedRunProfilePin, type AgentTestDb } from '../helpers/agentDb';

/**
 * D16 A2A pilot: A2A-01 card shape/allowlist, A2A-02 availability and
 * authz (flag off, unpublished, non-member, viewer), A2A-03 trace
 * propagation + delegated hourly budget.
 */

const OWNER = 'supabase:owner';
const VIEWER = 'supabase:viewer';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let publishedAgentId: string;
let draftAgentId: string;
let workspaceId: string;

function template(): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === 'support-triage');
  if (!found) throw new Error('no template');
  return structuredClone(found.manifest);
}

async function call(
  pathname: string, init: RequestInit = {}, user: string | null = OWNER,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

const rpc = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

const messageSend = (text: string, extra: Record<string, unknown> = {}) => ({
  jsonrpc: '2.0',
  id: 'req-1',
  method: 'message/send',
  params: {
    message: { kind: 'message', messageId: 'msg-1', role: 'user', parts: [{ kind: 'text', text }] },
    ...extra,
  },
});

beforeAll(async () => {
  process.env.A2A_PILOT = '1';
  testDb = await createAgentTestDb();
  const created = await createAgent(testDb.db, OWNER, template());
  if (created.kind !== 'ok') throw new Error('agent create failed');
  publishedAgentId = created.value.id;
  workspaceId = created.value.workspaceId;
  const published = await publishAgent(testDb.db, OWNER, publishedAgentId, created.value.revision);
  if (published.kind !== 'ok') throw new Error('publish failed');

  const draft = await createAgent(testDb.db, OWNER, template());
  if (draft.kind !== 'ok') throw new Error('draft create failed');
  draftAgentId = draft.value.id;

  await testDb.db.execute(
    (await import('drizzle-orm')).sql`INSERT INTO memberships (id, workspace_id, user_id, role)
      VALUES ('mem-viewer-a2a', ${workspaceId}, ${VIEWER}, 'viewer')`,
  );

  const app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentRouter({
    enabled: () => true,
    getDb: () => testDb.db,
    secrets: async () => createSecretStore(
      await keyringFromEntries({ 1: Buffer.from(new Uint8Array(32).fill(5)).toString('base64') }, 1),
    ),
    resolveUser: async (req, res) => {
      const user = req.get('x-test-user');
      if (!user) {
        res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
        return null;
      }
      return user;
    },
  }));
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => { server.once('listening', resolve); });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  delete process.env.A2A_PILOT;
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
  await testDb.close();
});

describe('A2A-01 Agent Card', () => {
  it('serves an allowlisted card for a published agent', async () => {
    const res = await call(`/api/agents/${publishedAgentId}/agent-card.json`);
    expect(res.status).toBe(200);
    const card = await res.json();
    expect(card.name).toBe('Support triage');
    expect(card.version).toBe('1');
    expect(card.url).toBe(`/api/agents/${publishedAgentId}/a2a/messages`);
    expect(card.capabilities).toEqual({ streaming: false, pushNotifications: false });
    expect(card.skills.map((s: { id: string }) => s.id)).toEqual(['kb.search', 'ticket.create']);
    // Allowlist: no drafts, configs, grants, or envelopes leak.
    const serialized = JSON.stringify(card);
    expect(serialized).not.toContain('draft');
    expect(serialized).not.toContain('sealed');
    expect(serialized).not.toContain('inputKeys');
  });

  it('404s unpublished agents, strangers, and anonymous callers', async () => {
    expect((await call(`/api/agents/${draftAgentId}/agent-card.json`)).status).toBe(404);
    expect((await call(`/api/agents/${publishedAgentId}/agent-card.json`, {}, 'supabase:stranger')).status).toBe(404);
    expect((await call(`/api/agents/${publishedAgentId}/agent-card.json`, {}, null)).status).toBe(401);
    expect((await call('/api/agents/nope/agent-card.json')).status).toBe(404);
  });
});

describe('A2A-02 message/send gating', () => {
  it('rejects bad envelopes, unknown methods, and non-text parts as JSON-RPC errors', async () => {
    const badMethod = await (await call(
      `/api/agents/${publishedAgentId}/a2a/messages`,
      rpc({ jsonrpc: '2.0', id: 7, method: 'tasks/get', params: {} }),
    )).json();
    expect(badMethod.error.code).toBe(-32601);

    const badParts = await (await call(
      `/api/agents/${publishedAgentId}/a2a/messages`,
      rpc({
        jsonrpc: '2.0', id: 8, method: 'message/send',
        params: { message: { parts: [{ kind: 'file', url: 'https://x.test/f' }] } },
      }),
    )).json();
    expect(badParts.error.code).toBe(-32602);

    const oversized = await (await call(
      `/api/agents/${publishedAgentId}/a2a/messages`,
      rpc(messageSend('x'.repeat(4001))),
    )).json();
    expect(oversized.error.code).toBe(-32602);
  });

  it('hides unavailable agents behind one error and forbids viewers', async () => {
    const stranger = await (await call(
      `/api/agents/${publishedAgentId}/a2a/messages`, rpc(messageSend('hi')), 'supabase:stranger',
    )).json();
    expect(stranger.error.code).toBe(-32004);

    const unpublished = await (await call(
      `/api/agents/${draftAgentId}/a2a/messages`, rpc(messageSend('hi')),
    )).json();
    expect(unpublished.error.code).toBe(-32004);

    const viewer = await call(
      `/api/agents/${publishedAgentId}/a2a/messages`, rpc(messageSend('hi')), VIEWER,
    );
    expect(viewer.status).toBe(403);
  });
});

describe('A2A-03 trace propagation + budget', () => {
  it('creates a run from message text and records the traceparent in the audit ledger', async () => {
    const res = await call(
      `/api/agents/${publishedAgentId}/a2a/messages`,
      rpc(messageSend('How do I reset my password?', {
        metadata: { traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' },
      })),
    );
    const body = await res.json();
    expect(body.result.kind).toBe('task');
    expect(body.result.status.state).toBe('submitted');
    const runId = body.result.id as string;

    const runs = await testDb.db.select().from(executionRuns).where(eq(executionRuns.id, runId));
    expect(runs).toHaveLength(1);
    expect(runs[0].startedBy).toBe(`a2a:${OWNER}`);
    expect(runs[0].state).toMatchObject({ question: 'How do I reset my password?' });

    const audits = await testDb.db.select().from(auditEvents)
      .where(eq(auditEvents.action, 'a2a.message_received'));
    expect(audits).toHaveLength(1);
    expect(audits[0].detail).toMatchObject({
      traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
      messageId: 'msg-1',
    });
  });

  it('rate-limits beyond the delegated hourly budget', async () => {
    // Isolated workspace (fresh owner): the budget is per-workspace, so
    // seeded runs here must not starve the trace-propagation test when
    // --sequence.shuffle runs this test first.
    const BUDGET_OWNER = 'supabase:budget-owner';
    const created = await createAgent(testDb.db, BUDGET_OWNER, template());
    if (created.kind !== 'ok') throw new Error('budget agent create failed');
    const budgetAgentId = created.value.id;
    const budgetWorkspaceId = created.value.workspaceId;
    const published = await publishAgent(testDb.db, BUDGET_OWNER, budgetAgentId, created.value.revision);
    if (published.kind !== 'ok') throw new Error('budget agent publish failed');

    const pin = await seedRunProfilePin(testDb.db, budgetAgentId, budgetWorkspaceId);
    for (let i = 0; i < 10; i++) {
      await testDb.db.insert(executionRuns).values({
        id: `a2a-budget-${i}`,
        workspaceId: budgetWorkspaceId,
        agentId: budgetAgentId,
        version: 1,
        manifest: template(),
        mode: 'simulation',
        status: 'succeeded',
        tokensUsed: 1,
        steps: 1,
        startedBy: `a2a:${BUDGET_OWNER}`,
        startedAt: new Date(),
        finishedAt: new Date(),
        profileVersionId: pin.profileVersionId,
        manifestDigest: pin.manifestDigest,
      });
    }
    const body = await (await call(
      `/api/agents/${budgetAgentId}/a2a/messages`, rpc(messageSend('one too many')), BUDGET_OWNER,
    )).json();
    expect(body.error.code).toBe(-32029);
  });
});

describe('pilot flag', () => {
  it('404s both endpoints when A2A_PILOT is off', async () => {
    delete process.env.A2A_PILOT;
    try {
      expect((await call(`/api/agents/${publishedAgentId}/agent-card.json`)).status).toBe(404);
      expect((await call(`/api/agents/${publishedAgentId}/a2a/messages`, rpc(messageSend('hi')))).status).toBe(404);
    } finally {
      process.env.A2A_PILOT = '1';
    }
  });
});
