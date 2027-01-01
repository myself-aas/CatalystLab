// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { deploymentJobs } from '../../../server/db/agentSchema';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * WS-01 formal probe (Plan 12): two-tenant isolation + unauthenticated
 * discipline across every agents-API family, recorded as one matrix.
 * Isolation is API-layer (membership-scoped queries → 404, never 403 or
 * data), so the probe asserts the HTTP contract per surface: a user who
 * belongs only to ws-2 sees ws-1 resources as absent (404) on every
 * family — agents, versions, runs, profiles, deployments, connection
 * grants, memories, evaluation datasets, knowledge sources (workspace-
 * scoped), and the whole observability family — and gets 401 without a
 * identity. Positive controls prove the harness seeding is not vacuous.
 * Write probes use bodies that pass schema validation, so a 404 can
 * only come from the access check (never a validation 400 in disguise).
 * Connections-family isolation is covered by agentConnectionRoutes.
 */

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
const enabled = true;

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'owner-1'): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });
const get = (): RequestInit => ({ method: 'GET' });

async function bodyOf<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

interface AgentBody {
  ok: boolean;
  agent?: { id: string; revision: number; manifest: unknown };
}

let agentA = ''; // ws-1 (owner-1)
let agentB = ''; // ws-2 (owner-2)
let sourceA = ''; // knowledge source in ws-1
let manifestA: unknown;
let revisionA = 1;

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2')",
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-o1', 'ws-1', 'supabase:owner-1', 'owner'),
     ('mem-o2', 'ws-2', 'supabase:owner-2', 'owner')`,
  );
  const app = express();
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
  }));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const createdA = await bodyOf<AgentBody>(await call('/api/agents', json({ templateId: 'hotel-booking' }), 'owner-1'));
  if (!createdA.agent) throw new Error('ws-1 agent seed failed');
  agentA = createdA.agent.id;
  manifestA = createdA.agent.manifest;
  revisionA = createdA.agent.revision;
  const createdB = await bodyOf<AgentBody>(await call('/api/agents', json({ templateId: 'hotel-booking' }), 'owner-2'));
  if (!createdB.agent) throw new Error('ws-2 agent seed failed');
  agentB = createdB.agent.id;
  const source = await bodyOf<{ ok: boolean; source?: { id: string } }>(
    await call('/api/agents/knowledge-sources', json({ name: 'Ws1 source', kind: 'text' }), 'owner-1'),
  );
  if (!source.source) throw new Error('ws-1 knowledge seed failed');
  sourceA = source.source.id;
  // One ws-1 deployment job so the Deployment Center list has rows to leak-check.
  await testDb.db.insert(deploymentJobs).values({
    id: 'job-ws1-1',
    workspaceId: 'ws-1',
    agentId: agentA,
    version: 1,
    targetKind: 'website_widget',
    idempotencyKey: 'job-ws1-1-key',
    planHash: 'p'.repeat(64),
    manifestDigest: 'm'.repeat(64),
    adapterVersion: 'mock-1',
    createdBy: 'supabase:owner-1',
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await testDb.close();
});

describe('tenant isolation matrix (WS-01 formal probe)', () => {
  it('positive controls: each owner sees their own agent', async () => {
    expect((await call(`/api/agents/${agentA}`, get(), 'owner-1')).status).toBe(200);
    expect((await call(`/api/agents/${agentB}`, get(), 'owner-2')).status).toBe(200);
    const listB = await bodyOf<{ agents: Array<{ id: string }> }>(await call('/api/agents', get(), 'owner-2'));
    expect(listB.agents.map((a) => a.id)).toContain(agentB);
    expect(listB.agents.map((a) => a.id)).not.toContain(agentA);
  });

  it('cross-workspace agent surfaces answer 404 (never 403 or data)', async () => {
    const A = `/api/agents/${agentA}`;
    const cases: Array<[string, string, RequestInit]> = [
      ['GET agent', A, get()],
      ['PUT agent', A, put({ manifest: manifestA, revision: revisionA })],
      ['POST publish', `${A}/publish`, json({ revision: revisionA })],
      ['GET versions', `${A}/versions`, get()],
      ['GET runs', `${A}/runs`, get()],
      ['GET run', `${A}/runs/nonexistent-run`, get()],
      ['GET profiles', `${A}/profiles`, get()],
      ['POST profiles', `${A}/profiles`, json({ name: 'Probe', description: '' })],
      ['GET deployments', `${A}/deployments`, get()],
      ['POST deployment approve', `${A}/deployments/nonexistent-job/approve`, json({ decision: 'approved' })],
      ['GET connection-grants', `${A}/connection-grants`, get()],
      ['GET memories', `${A}/memories`, get()],
      ['DELETE memory', `${A}/memories/nonexistent-key`, { method: 'DELETE' }],
      ['GET evaluation-datasets', `${A}/evaluation-datasets`, get()],
      ['GET observability metrics', `${A}/observability/metrics`, get()],
      ['GET observability trace', `${A}/observability/traces/nonexistent-run`, get()],
      ['GET observability audit', `${A}/observability/audit`, get()],
      ['GET observability alerts', `${A}/observability/alerts`, get()],
      ['POST observability evaluate', `${A}/observability/alerts/evaluate`, json({})],
      ['GET observability export', `${A}/observability/export`, get()],
    ];
    for (const [label, path, init] of cases) {
      const response = await call(path, init, 'owner-2');
      expect(response.status, `${label} (${path})`).toBe(404);
    }
  });

  it('knowledge sources are workspace-scoped (list hides, by-id 404s)', async () => {
    const list = await bodyOf<{ sources: Array<{ id: string }> }>(
      await call('/api/agents/knowledge-sources', get(), 'owner-2'),
    );
    expect(list.sources.map((s) => s.id)).not.toContain(sourceA);
    expect((await call(`/api/agents/knowledge-sources/${sourceA}`, get(), 'owner-2')).status).toBe(404);
    expect((await call(`/api/agents/knowledge-sources/${sourceA}`, { method: 'DELETE' }, 'owner-2')).status).toBe(404);
    // Positive control: the ws-1 owner still sees it.
    expect((await call(`/api/agents/knowledge-sources/${sourceA}`, get(), 'owner-1')).status).toBe(200);
  });

  it('hub lists are membership-scoped: workspaces and deployment center never leak ws-1 rows to ws-2', async () => {
    interface WorkspacesBody { workspaces: Array<{ id: string; name: string; role: string }> }
    interface CenterBody { deployments: Array<{ agentId: string; agentName: string; job: { id: string } }> }

    // Creating an agent also provisions the owner's personal workspace,
    // so membership lists have more than the seeded ws-1/ws-2 rows.
    const mine = await bodyOf<WorkspacesBody>(await call('/api/agents/workspaces', get(), 'owner-1'));
    expect(mine.workspaces.map((w) => w.id)).toContain('ws-1');
    expect(mine.workspaces.find((w) => w.id === 'ws-1')).toMatchObject({ name: 'Workspace 1', role: 'owner' });
    const theirs = await bodyOf<WorkspacesBody>(await call('/api/agents/workspaces', get(), 'owner-2'));
    expect(theirs.workspaces.map((w) => w.id)).toContain('ws-2');
    expect(theirs.workspaces.map((w) => w.id)).not.toContain('ws-1');
    expect(theirs.workspaces.find((w) => w.id === 'ws-2')?.role).toBe('owner');

    const centerMine = await bodyOf<CenterBody>(await call('/api/agents/deployments', get(), 'owner-1'));
    expect(centerMine.deployments.map((d) => d.job.id)).toContain('job-ws1-1');
    expect(centerMine.deployments[0].agentId).toBe(agentA);
    expect(centerMine.deployments[0].agentName.length).toBeGreaterThan(0);

    const centerTheirs = await bodyOf<CenterBody>(await call('/api/agents/deployments', get(), 'owner-2'));
    expect(centerTheirs.deployments.map((d) => d.job.id)).not.toContain('job-ws1-1');
    expect(centerTheirs.deployments.map((d) => d.agentId)).not.toContain(agentA);
  });

  it('unauthenticated requests answer 401 on representative surfaces', async () => {
    expect((await call('/api/agents', get(), null)).status).toBe(401);
    expect((await call(`/api/agents/${agentA}`, get(), null)).status).toBe(401);
    expect((await call('/api/agents/knowledge-sources', get(), null)).status).toBe(401);
    expect((await call(`/api/agents/${agentA}/observability/metrics`, get(), null)).status).toBe(401);
    expect((await call('/api/agents/workspaces', get(), null)).status).toBe(401);
    expect((await call('/api/agents/deployments', get(), null)).status).toBe(401);
  });
});
