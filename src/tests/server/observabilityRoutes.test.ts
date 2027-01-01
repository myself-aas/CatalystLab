// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentManifest } from '../../agents/manifest';
import { eq } from 'drizzle-orm';
import { agents, executionRuns } from '../../../server/db/agentSchema';
import { createAgentTestDb, seedRunProfilePin, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;

const NOW = new Date('2026-12-31T12:00:00.000Z');
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

function template(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`no template ${id}`);
  return structuredClone(found.manifest);
}

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'a'): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

beforeAll(async () => {
  testDb = await createAgentTestDb();
  const app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentRouter({
    enabled: () => enabled,
    getDb: () => testDb.db,
    observabilityNow: () => NOW,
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

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await testDb.close();
});

async function createAgent(user = 'a'): Promise<{ agentId: string; workspaceId: string }> {
  const created = await call('/api/agents', json('POST', { manifest: template('support-triage') }), user);
  expect(created.status).toBe(201);
  const { agent } = await created.json() as { agent: { id: string } };
  const [row] = await testDb.db.select({ workspaceId: agents.workspaceId }).from(agents)
    .where(eq(agents.id, agent.id)).limit(1);
  if (!row) throw new Error('seeded agent row missing');
  return { agentId: agent.id, workspaceId: row.workspaceId };
}

let runCounter = 0;
const failedRunPins = new Map<string, { profileVersionId: string; manifestDigest: string }>();
async function seedFailedRuns(agentId: string, workspaceId: string, count: number) {
  if (!failedRunPins.has(agentId)) {
    failedRunPins.set(agentId, await seedRunProfilePin(testDb.db, agentId, workspaceId));
  }
  const pin = failedRunPins.get(agentId)!;
  for (let i = 0; i < count; i++) {
    runCounter += 1;
    await testDb.db.insert(executionRuns).values({
      id: `route-run-${runCounter}`,
      workspaceId,
      agentId,
      version: 1,
      manifest: template('support-triage'),
      mode: 'simulation',
      status: 'failed',
      tokensUsed: 3,
      steps: 1,
      startedBy: 'supabase:a',
      startedAt: at(-30 * 60 * 1000),
      finishedAt: at(-30 * 60 * 1000 + 1000),
      profileVersionId: pin.profileVersionId,
      manifestDigest: pin.manifestDigest,
    });
  }
}

describe('observability routes', () => {
  it('serves metrics, evaluates alerts, lists and acknowledges them over HTTP', async () => {
    const { agentId, workspaceId } = await createAgent();

    const metricsRes = await call(`/api/agents/${agentId}/observability/metrics`);
    expect(metricsRes.status).toBe(200);
    const metricsBody = await metricsRes.json() as { metrics: { runs: { sampled: number } } };
    expect(metricsBody.metrics.runs.sampled).toBe(0);

    await seedFailedRuns(agentId, workspaceId, 4);

    const evaluateRes = await call(`/api/agents/${agentId}/observability/alerts/evaluate`, json('POST', {}));
    expect(evaluateRes.status).toBe(200);
    const evaluated = await evaluateRes.json() as {
      evaluation: { created: Array<{ id: string; ruleId: string }> };
    };
    expect(evaluated.evaluation.created).toHaveLength(1);
    expect(evaluated.evaluation.created[0]?.ruleId).toBe('run_error_rate_high');
    const occurrenceId = evaluated.evaluation.created[0]!.id;

    const listRes = await call(`/api/agents/${agentId}/observability/alerts`);
    expect(listRes.status).toBe(200);
    const listed = await listRes.json() as { alerts: Array<{ id: string; state: string }> };
    expect(listed.alerts).toHaveLength(1);

    const ackRes = await call(`/api/agents/${agentId}/observability/alerts/${occurrenceId}/ack`, json('POST', {}));
    expect(ackRes.status).toBe(200);
    const acked = await ackRes.json() as { alert: { state: string; acknowledgedBy: string } };
    expect(acked.alert.state).toBe('acknowledged');
    expect(acked.alert.acknowledgedBy).toBe('supabase:a');
  });

  it('rejects stray body keys, unauthenticated calls, and other tenants', async () => {
    const { agentId } = await createAgent();

    const stray = await call(`/api/agents/${agentId}/observability/alerts/evaluate`, json('POST', { workspaceId: 'x' }));
    expect(stray.status).toBe(400);

    const unauthenticated = await call(`/api/agents/${agentId}/observability/metrics`, {}, null);
    expect(unauthenticated.status).toBe(401);

    const otherTenant = await call(`/api/agents/${agentId}/observability/metrics`, {}, 'b');
    expect(otherTenant.status).toBe(404);
  });

  it('hides everything behind the kill switch', async () => {
    const { agentId } = await createAgent();
    enabled = false;
    try {
      const res = await call(`/api/agents/${agentId}/observability/metrics`);
      expect(res.status).toBe(404);
    } finally {
      enabled = true;
    }
  });

  it('forbids viewer mutations and serves audit + export reads', async () => {
    const { agentId, workspaceId } = await createAgent();
    await testDb.exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-route-viewer', '${workspaceId}', 'supabase:viewer', 'viewer')`,
    );

    const evaluate = await call(`/api/agents/${agentId}/observability/alerts/evaluate`, json('POST', {}), 'viewer');
    expect(evaluate.status).toBe(403);
    const purge = await call(`/api/agents/${agentId}/observability/retention/purge`, json('POST', {}), 'viewer');
    expect(purge.status).toBe(403);

    const audit = await call(`/api/agents/${agentId}/observability/audit`, {}, 'viewer');
    expect(audit.status).toBe(200);
    const auditBody = await audit.json() as { audit: Array<{ action: string }> };
    expect(auditBody.audit.some((e) => e.action === 'agent.created')).toBe(true);

    const exportRes = await call(`/api/agents/${agentId}/observability/export`, {}, 'viewer');
    expect(exportRes.status).toBe(200);
    const bundle = await exportRes.json() as { bundle: Record<string, unknown> };
    expect(bundle.bundle['agent']).toBeTruthy();
    expect(Object.keys(bundle.bundle)).not.toContain('connections');
  });

  it('requires typed confirmation and ownership for erasure', async () => {
    const { agentId, workspaceId } = await createAgent();
    await testDb.exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-route-editor', '${workspaceId}', 'supabase:editor', 'editor')`,
    );

    const wrongConfirm = await call(`/api/agents/${agentId}/observability/erase`, json('POST', { confirm: 'erase' }));
    expect(wrongConfirm.status).toBe(422);

    const editorAttempt = await call(`/api/agents/${agentId}/observability/erase`, json('POST', { confirm: 'ERASE' }), 'editor');
    expect(editorAttempt.status).toBe(403);

    const erased = await call(`/api/agents/${agentId}/observability/erase`, json('POST', { confirm: 'ERASE' }));
    expect(erased.status).toBe(200);
    const body = await erased.json() as { erasure: { archived: boolean } };
    expect(body.erasure.archived).toBe(true);

    const after = await call(`/api/agents/${agentId}/observability/metrics`);
    expect(after.status).toBe(404);
  });

  it('serves a trace for a seeded run and 404s unknown runs', async () => {
    const { agentId, workspaceId } = await createAgent();
    const pin = await seedRunProfilePin(testDb.db, agentId, workspaceId);
    await testDb.db.insert(executionRuns).values({
      id: 'route-trace-run',
      workspaceId,
      agentId,
      version: 1,
      manifest: template('support-triage'),
      mode: 'simulation',
      status: 'succeeded',
      tokensUsed: 1,
      steps: 1,
      startedBy: 'supabase:a',
      startedAt: at(-60000),
      finishedAt: at(-59000),
      profileVersionId: pin.profileVersionId,
      manifestDigest: pin.manifestDigest,
    });
    const traceRes = await call(`/api/agents/${agentId}/observability/traces/route-trace-run`);
    expect(traceRes.status).toBe(200);
    const traceBody = await traceRes.json() as { trace: { run: { id: string } } };
    expect(traceBody.trace.run.id).toBe('route-trace-run');

    const unknown = await call(`/api/agents/${agentId}/observability/traces/run-nope`);
    expect(unknown.status).toBe(404);
  });
});
