// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { createAgent } from '../../../server/agents/repository';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentManifest } from '../../agents/manifest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;
const seenBodies: string[] = [];

function template(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`no template ${id}`);
  return structuredClone(found.manifest);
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

beforeAll(async () => {
  testDb = await createAgentTestDb();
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
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await testDb.close();
});

describe('agents API flag', () => {
  it('answers 404 on all nine routes when disabled, before authentication', async () => {
    enabled = false;
    const manifest = template('support-triage');
    const routes: [string, RequestInit][] = [
      ['/api/agents/capabilities', {}],
      ['/api/agents', {}],
      ['/api/agents', json({ templateId: 'support-triage' })],
      ['/api/agents/some-id', {}],
      ['/api/agents/some-id', put({ manifest, revision: 1 })],
      ['/api/agents/some-id/publish', json({ revision: 1 })],
      ['/api/agents/some-id/versions', {}],
      ['/api/agents/some-id/versions/1/restore', json({ expectedRevision: 1 })],
      ['/api/agents/some-id/archive', json({})],
    ];
    for (const [pathname, init] of routes) {
      const response = await call(pathname, init, null);
      expect(response.status, pathname).toBe(404);
    }
    enabled = true;
  });
});

describe('agents API', () => {
  it('requires sign-in for capabilities and reports simulation mode', async () => {
    expect((await call('/api/agents/capabilities', {}, null)).status).toBe(401);
    const response = await call('/api/agents/capabilities');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, mode: 'simulation', compiler: 'deterministic' });
  });

  it('runs create, save, publish, versions, restore and archive', async () => {
    const created = await call('/api/agents', json({ templateId: 'support-triage' }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { ok: boolean; agent: Record<string, unknown> };
    expect(createdBody.agent).toMatchObject({ name: 'Support triage', revision: 1, latestVersion: null, role: 'owner', issues: [] });
    expect(createdBody.agent.manifest).toEqual(template('support-triage'));
    const agentId = createdBody.agent.id as string;

    const list = await call('/api/agents');
    const listBody = await list.json() as { agents: Record<string, unknown>[] };
    expect(listBody.agents).toContainEqual(expect.objectContaining({ id: agentId, name: 'Support triage', revision: 1, latestVersion: null }));
    expect(listBody.agents[0]).not.toHaveProperty('manifest');

    const renamed = template('support-triage');
    renamed.name = 'Renamed via API';
    const saved = await call(`/api/agents/${agentId}`, put({ manifest: renamed, revision: 1 }));
    expect(saved.status).toBe(200);
    await expect(saved.json()).resolves.toMatchObject({ agent: { revision: 2, name: 'Renamed via API' } });

    const stale = await call(`/api/agents/${agentId}`, put({ manifest: renamed, revision: 1 }));
    expect(stale.status).toBe(409);

    const published = await call(`/api/agents/${agentId}/publish`, json({ revision: 2 }));
    expect(published.status).toBe(201);
    await expect(published.json()).resolves.toEqual({ ok: true, version: 1 });

    const versions = await call(`/api/agents/${agentId}/versions`);
    const versionsBody = await versions.json() as { versions: { version: number; manifest: AgentManifest; publishedAt: string }[] };
    expect(versionsBody.versions).toHaveLength(1);
    expect(versionsBody.versions[0].manifest).toEqual(renamed);
    expect(typeof versionsBody.versions[0].publishedAt).toBe('string');

    const restored = await call(`/api/agents/${agentId}/versions/1/restore`, json({ expectedRevision: 2 }));
    expect(restored.status).toBe(200);
    await expect(restored.json()).resolves.toMatchObject({ agent: { revision: 3, manifest: renamed } });

    const archived = await call(`/api/agents/${agentId}/archive`, json({}));
    expect(archived.status).toBe(204);
    expect((await call(`/api/agents/${agentId}`)).status).toBe(404);
  });

  it('rejects bad bodies with 400, including an extra workspaceId', async () => {
    expect((await call('/api/agents', json({}))).status).toBe(400);
    expect((await call('/api/agents', json({ templateId: 'nope' }))).status).toBe(400);
    expect((await call('/api/agents', json({ templateId: 'support-triage', workspaceId: 'ws-1' }))).status).toBe(400);
    expect((await call('/api/agents', json({ manifest: { nope: true } }))).status).toBe(400);
  });

  it('creates an equal draft from an exported manifest', async () => {
    const created = await call('/api/agents', json({ templateId: 'hotel-booking' }));
    const agent = ((await created.json()) as { agent: { id: string; manifest: AgentManifest } }).agent;
    const fetched = await call(`/api/agents/${agent.id}`);
    const exported = ((await fetched.json()) as { agent: { manifest: AgentManifest } }).agent.manifest;
    const recreated = await call('/api/agents', json({ manifest: exported }));
    expect(recreated.status).toBe(201);
    const recreatedBody = await recreated.json() as { agent: { id: string; manifest: AgentManifest } };
    expect(recreatedBody.agent.id).not.toBe(agent.id);
    expect(recreatedBody.agent.manifest).toEqual(exported);
  });

  it('TMP-05: template creates are isolated clones; mutating one draft never touches the registry or later creates', async () => {
    const pristine = template('meeting-brief');

    const first = await call('/api/agents', json({ templateId: 'meeting-brief' }));
    expect(first.status).toBe(201);
    const firstBody = await first.json() as { agent: { id: string; manifest: AgentManifest } };
    expect(firstBody.agent.manifest).toEqual(pristine);

    // Mutate the created draft (rename + node label) and save it back.
    const mutated = structuredClone(firstBody.agent.manifest);
    mutated.name = 'Mutated draft';
    const node = mutated.workflow.nodes.find((entry) => entry.id === 'events');
    if (node) node.label = 'Mutated label';
    const saved = await call(`/api/agents/${firstBody.agent.id}`, put({ manifest: mutated, revision: 1 }));
    expect(saved.status).toBe(200);

    // A fresh create from the same template is still pristine, and so is the registry.
    const second = await call('/api/agents', json({ templateId: 'meeting-brief' }));
    expect(second.status).toBe(201);
    const secondBody = await second.json() as { agent: { manifest: AgentManifest } };
    expect(secondBody.agent.manifest).toEqual(pristine);
    expect(AGENT_TEMPLATES.find((entry) => entry.id === 'meeting-brief')?.manifest).toEqual(pristine);
  });

  it('maps invalid publish to 422 with issues, missing to 404 and viewer writes to 403', async () => {
    const manifest = template('support-triage');
    manifest.workflow.nodes.push({ id: 'orphan', kind: 'llm', label: 'Orphan', config: { prompt: 'Hi', outputKey: 'orphan' } });
    const created = await call('/api/agents', json({ manifest }));
    const agentId = ((await created.json()) as { agent: { id: string } }).agent.id;
    const published = await call(`/api/agents/${agentId}/publish`, json({ revision: 1 }));
    expect(published.status).toBe(422);
    const publishedBody = await published.json() as { issues: { code: string }[] };
    expect(publishedBody.issues).toContainEqual(expect.objectContaining({ code: 'unreachable', nodeId: 'orphan' }));

    expect((await call('/api/agents/00000000-0000-0000-0000-000000000000')).status).toBe(404);
    expect((await call('/api/agents/00000000-0000-0000-0000-000000000000/publish', json({ revision: 1 }))).status).toBe(404);

    const { db, exec } = testDb;
    const rows = await db.execute<{ workspace_id: string }>(await import('drizzle-orm').then(({ sql }) => sql`select workspace_id from agents where id = ${agentId}`));
    const list = (rows as unknown as { rows?: { workspace_id: string }[] }).rows ?? (rows as unknown as { workspace_id: string }[]);
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('membership-api-viewer', '${list[0].workspace_id}', 'supabase:viewer', 'viewer')`);
    const viewerSave = await call(`/api/agents/${agentId}`, put({ manifest: template('support-triage'), revision: 1 }), 'viewer');
    expect(viewerSave.status).toBe(403);
  });

  it('maps the workspace agent limit to 429', async () => {
    const { db } = testDb;
    // Fill a fresh user's workspace through the repository, then create over HTTP.
    // (User "a" already has agents from earlier tests, so use a dedicated user.)
    for (let i = 0; i < 50; i++) {
      const manifest = template('support-triage');
      manifest.name = `Filler ${i + 1}`;
      const outcome = await createAgent(db, 'supabase:limit', manifest);
      if (outcome.kind !== 'ok') throw new Error(`filler ${i + 1}: ${outcome.kind}`);
    }
    const response = await call('/api/agents', json({ templateId: 'support-triage' }), 'limit');
    expect(response.status).toBe(429);
  }, 120_000);

  it('exposes only the caller’s own workspaceId, and never owner ids, in any response', async () => {
    // Item 111 deliberately added workspaceId to agent summaries so the
    // studio can scope by workspace; the contract is now that a caller
    // only ever sees workspace ids they belong to — and owner user ids
    // still never appear anywhere. Seed an agent here so the assertions
    // hold regardless of test execution order (suite shuffles).
    await call('/api/agents', json({ templateId: 'support-triage' }));
    const mine = (await (await call('/api/agents')).json()) as { agents: { workspaceId: string }[] };
    const workspaces = (await (await call('/api/agents/workspaces')).json()) as { workspaces: { id: string }[] };
    const ownIds = new Set(workspaces.workspaces.map((w) => w.id));
    expect(ownIds.size).toBeGreaterThan(0);
    for (const agent of mine.agents) expect(ownIds.has(agent.workspaceId)).toBe(true);

    const all = seenBodies.join('\n');
    expect(all).not.toContain('supabase:a');
    expect(all).not.toContain('supabase:limit');
    expect(all).not.toContain('supabase:viewer');
  });
});
