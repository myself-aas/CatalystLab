// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { createSecretStore } from '../../../server/agents/secrets';
import { keyringFromEntries } from '../../crypto/keys';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D14 HTTP surface: workspace observability + usage meters (JSON/CSV)
 * and owner-only member administration.
 */

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'supabase:owner'): Promise<Response> {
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
  await testDb.exec(
    `INSERT INTO organizations (id, name, personal_owner_id) VALUES ('org-1', 'Org One', 'supabase:owner')`,
  );
  await testDb.exec(
    `INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace One')`,
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-o', 'ws-1', 'supabase:owner', 'owner'),
     ('mem-e', 'ws-1', 'supabase:editor', 'editor'),
     ('mem-v', 'ws-1', 'supabase:viewer', 'viewer')`,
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
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
  await testDb.close();
});

describe('workspace observability routes (D14)', () => {
  it('serves the summary to members and 404s strangers and anonymous callers', async () => {
    const mine = await (await call('/api/agents/workspaces/ws-1/observability')).json();
    expect(mine.ok).toBe(true);
    expect(mine.summary.workspaceId).toBe('ws-1');
    expect(mine.summary.members).toBe(3);

    expect((await call('/api/agents/workspaces/ws-1/observability', {}, 'supabase:stranger')).status).toBe(404);
    expect((await call('/api/agents/workspaces/ws-1/observability', {}, null)).status).toBe(401);
    expect((await call('/api/agents/workspaces/ws-nope/observability')).status).toBe(404);
  });

  it('meters JSON for members and CSV for editors only', async () => {
    const meters = await (await call('/api/agents/workspaces/ws-1/usage-meters')).json();
    expect(meters.ok).toBe(true);
    expect(meters.meters.totals.runs).toBe(0);

    const csv = await call('/api/agents/workspaces/ws-1/usage-meters?format=csv', {}, 'supabase:editor');
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const text = await csv.text();
    expect(text.startsWith('agent_id,agent_name,runs,')).toBe(true);

    const viewerCsv = await call('/api/agents/workspaces/ws-1/usage-meters?format=csv', {}, 'supabase:viewer');
    expect(viewerCsv.status).toBe(403);
  });
});

describe('workspace member routes (D14)', () => {
  it('lets owners add, re-role, and remove members; editors are forbidden', async () => {
    const created = await call(
      '/api/agents/workspaces/ws-1/members', json('POST', { userId: 'supabase:new', role: 'editor' }),
    );
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.member).toMatchObject({ userId: 'supabase:new', role: 'editor' });

    const conflict = await call(
      '/api/agents/workspaces/ws-1/members', json('POST', { userId: 'supabase:new', role: 'viewer' }),
    );
    expect(conflict.status).toBe(409);

    const forbidden = await call(
      '/api/agents/workspaces/ws-1/members',
      json('POST', { userId: 'supabase:other', role: 'viewer' }),
      'supabase:editor',
    );
    expect(forbidden.status).toBe(403);

    const rerolled = await call(
      '/api/agents/workspaces/ws-1/members/supabase%3Anew', json('PATCH', { role: 'viewer' }),
    );
    expect(rerolled.status).toBe(200);
    expect((await rerolled.json()).member.role).toBe('viewer');

    const removed = await call(
      '/api/agents/workspaces/ws-1/members/supabase%3Anew', json('DELETE', {}),
    );
    expect(removed.status).toBe(200);

    const list = await (await call('/api/agents/workspaces/ws-1/members', {}, 'supabase:viewer')).json();
    expect(list.members.map((m: { userId: string }) => m.userId).sort())
      .toEqual(['supabase:editor', 'supabase:owner', 'supabase:viewer']);
  });

  it('validates bodies and guards the last owner', async () => {
    const bad = await call('/api/agents/workspaces/ws-1/members', json('POST', { role: 'viewer' }));
    expect(bad.status).toBe(400);

    const demote = await call(
      '/api/agents/workspaces/ws-1/members/supabase%3Aowner', json('PATCH', { role: 'editor' }),
    );
    expect(demote.status).toBe(409);
  });
});
