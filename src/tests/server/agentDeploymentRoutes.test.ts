// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentManifest } from '../../agents/manifest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;
let probeFails = false;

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
    resolveUser: async (req, res) => {
      const user = req.get('x-test-user');
      if (!user) {
        res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
        return null;
      }
      return `supabase:${user}`;
    },
    deploymentProbe: async () => (probeFails
      ? { ok: false, detail: 'endpoint returned 503' }
      : { ok: true, detail: 'simulated probe acknowledged the endpoint (no outbound request was made)' }),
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

async function createPublishedAgent(user = 'a'): Promise<{ agentId: string }> {
  const created = await call('/api/agents', json('POST', { manifest: template('support-triage') }), user);
  expect(created.status).toBe(201);
  const { agent } = await created.json() as { agent: { id: string } };
  const published = await call(`/api/agents/${agent.id}/publish`, json('POST', { revision: 1 }), user);
  expect(published.status).toBe(201);
  return { agentId: agent.id };
}

interface JobBody { deployment: { id: string; state: string; planHash: string; targetKind: string } }
interface DetailBody {
  deployment: {
    job: { id: string; state: string; planHash: string };
    steps: Array<{ kind: string; state: string }>;
    approvals: Array<{ decision: string; scopeHash: string }>;
    installation: { state: string; healthState: string } | null;
  };
}

describe('deployment routes', () => {
  it('answers 404 with the flag off (before auth) and 401 without a user when on', async () => {
    enabled = false;
    const off = await call('/api/agents/some-agent/deployments', {}, null);
    expect(off.status).toBe(404);
    enabled = true;
    const unauthenticated = await call('/api/agents/some-agent/deployments', {}, null);
    expect(unauthenticated.status).toBe(401);
  });

  it('rejects malformed plan bodies with 400', async () => {
    const { agentId } = await createPublishedAgent();
    for (const body of [
      { targetKind: 'kubernetes', idempotencyKey: 'k1' },
      { targetKind: 'website_widget' },
      { targetKind: 'website_widget', idempotencyKey: 'k2', workspaceId: 'sneaky' },
      { targetKind: 'website_widget', idempotencyKey: '' },
      { targetKind: 'website_widget', idempotencyKey: 'k3', version: -1 },
    ]) {
      const response = await call(`/api/agents/${agentId}/deployments`, json('POST', body));
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('runs the widget lifecycle over HTTP: plan → approve → apply → active', async () => {
    const { agentId } = await createPublishedAgent();
    const planned = await call(`/api/agents/${agentId}/deployments`, json('POST', {
      targetKind: 'website_widget',
      idempotencyKey: 'http-widget-1',
    }));
    expect(planned.status).toBe(201);
    const { deployment: job } = await planned.json() as JobBody;
    expect(job.state).toBe('planned');
    expect(job.planHash).toMatch(/^[0-9a-f]{64}$/);

    const earlyApply = await call(`/api/agents/${agentId}/deployments/${job.id}/apply`, json('POST', {}));
    expect(earlyApply.status).toBe(409);

    const approved = await call(`/api/agents/${agentId}/deployments/${job.id}/approve`, json('POST', { decision: 'approved' }));
    expect(approved.status).toBe(201);
    const approval = await approved.json() as { approval: { scopeHash: string } };
    expect(approval.approval.scopeHash).toBe(job.planHash);

    const applied = await call(`/api/agents/${agentId}/deployments/${job.id}/apply`, json('POST', {}));
    expect(applied.status).toBe(200);
    const detail = await applied.json() as DetailBody;
    expect(detail.deployment.job.state).toBe('active');
    expect(detail.deployment.installation).toMatchObject({ state: 'active', healthState: 'healthy' });

    const listed = await call(`/api/agents/${agentId}/deployments`);
    expect(listed.status).toBe(200);
    const list = await listed.json() as { deployments: Array<{ job: { id: string }; installation: unknown }> };
    expect(list.deployments).toHaveLength(1);
    expect(list.deployments[0]?.installation).not.toBeNull();
  });

  it('maps preflight failure to 422 with issues and writes no job', async () => {
    const { agentId } = await createPublishedAgent();
    const response = await call(`/api/agents/${agentId}/deployments`, json('POST', {
      targetKind: 'rest_webhook',
      targetConfig: { endpointUrl: 'https://10.0.0.5/hook' },
      idempotencyKey: 'http-ssrf',
    }));
    expect(response.status).toBe(422);
    const body = await response.json() as { issues?: string[] };
    expect(body.issues?.length).toBeGreaterThan(0);
    const listed = await call(`/api/agents/${agentId}/deployments`);
    const list = await listed.json() as { deployments: unknown[] };
    expect(list.deployments).toEqual([]);
  });

  it('returns 404 for unknown jobs and cross-tenant access, 403 for viewer mutations', async () => {
    const { agentId } = await createPublishedAgent();
    const planned = await call(`/api/agents/${agentId}/deployments`, json('POST', {
      targetKind: 'website_widget',
      idempotencyKey: 'http-tenant',
    }));
    const { deployment: job } = await planned.json() as JobBody;

    const unknownJob = await call(`/api/agents/${agentId}/deployments/job-nope`);
    expect(unknownJob.status).toBe(404);
    const strangerList = await call(`/api/agents/${agentId}/deployments`, {}, 'b');
    expect(strangerList.status).toBe(404);
    const strangerDetail = await call(`/api/agents/${agentId}/deployments/${job.id}`, {}, 'b');
    expect(strangerDetail.status).toBe(404);

    await testDb.exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role)
       SELECT 'm-http-viewer', workspace_id, 'supabase:viewer1', 'viewer' FROM agents WHERE id = '${agentId}'`,
    );
    const viewerPlan = await call(`/api/agents/${agentId}/deployments`, json('POST', {
      targetKind: 'website_widget',
      idempotencyKey: 'viewer-plan',
    }), 'viewer1');
    expect(viewerPlan.status).toBe(403);
    const viewerList = await call(`/api/agents/${agentId}/deployments`, {}, 'viewer1');
    expect(viewerList.status).toBe(200);
    const viewerApply = await call(`/api/agents/${agentId}/deployments/${job.id}/apply`, json('POST', {}), 'viewer1');
    expect(viewerApply.status).toBe(403);
  });

  it('probe failure surfaces as a failed job (200) with compensated installation', async () => {
    const { agentId } = await createPublishedAgent();
    const planned = await call(`/api/agents/${agentId}/deployments`, json('POST', {
      targetKind: 'rest_webhook',
      targetConfig: { endpointUrl: 'https://hooks.example.com/agents/hook' },
      idempotencyKey: 'http-probe-fail',
    }));
    const { deployment: job } = await planned.json() as JobBody;
    await call(`/api/agents/${agentId}/deployments/${job.id}/approve`, json('POST', { decision: 'approved' }));
    probeFails = true;
    try {
      const applied = await call(`/api/agents/${agentId}/deployments/${job.id}/apply`, json('POST', {}));
      expect(applied.status).toBe(200);
      const detail = await applied.json() as DetailBody;
      expect(detail.deployment.job.state).toBe('failed');
      expect(detail.deployment.installation).toMatchObject({ state: 'failed', healthState: 'unhealthy' });
      expect(detail.deployment.steps.map((s) => s.kind)).toContain('rollback');
    } finally {
      probeFails = false;
    }
  });

  it('rollback and uninstall work over HTTP; reconcile reports in-sync', async () => {
    const { agentId } = await createPublishedAgent();
    const planned = await call(`/api/agents/${agentId}/deployments`, json('POST', {
      targetKind: 'website_widget',
      idempotencyKey: 'http-rb',
    }));
    const { deployment: job } = await planned.json() as JobBody;
    await call(`/api/agents/${agentId}/deployments/${job.id}/approve`, json('POST', { decision: 'approved' }));
    await call(`/api/agents/${agentId}/deployments/${job.id}/apply`, json('POST', {}));

    const reconciled = await call(`/api/agents/${agentId}/deployments/${job.id}/reconcile`, json('POST', {}));
    expect(reconciled.status).toBe(200);
    const report = await reconciled.json() as { reconcile: { inSync: boolean; drift: string[] } };
    expect(report.reconcile.inSync).toBe(true);

    const rolled = await call(`/api/agents/${agentId}/deployments/${job.id}/rollback`, json('POST', {}));
    expect(rolled.status).toBe(200);
    const rolledDetail = await rolled.json() as DetailBody;
    expect(rolledDetail.deployment.job.state).toBe('rolled_back');

    const rolledAgain = await call(`/api/agents/${agentId}/deployments/${job.id}/rollback`, json('POST', {}));
    expect(rolledAgain.status).toBe(409);
  });
});
