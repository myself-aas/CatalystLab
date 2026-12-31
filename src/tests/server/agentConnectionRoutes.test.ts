// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { createMockProviderAdapter } from '../../../server/agents/providerAdapters';
import { createSecretStore } from '../../../server/agents/secrets';
import { keyringFromEntries } from '../../crypto/keys';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;
const mockAdapter = createMockProviderAdapter();
let testSecrets: ReturnType<typeof createSecretStore>;

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'owner-1'): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const del = (body: unknown = {}): RequestInit => ({ method: 'DELETE', body: JSON.stringify(body) });

beforeAll(async () => {
  testDb = await createAgentTestDb();
  testSecrets = createSecretStore(
    await keyringFromEntries({ 1: Buffer.from(new Uint8Array(32).fill(5)).toString('base64') }, 1),
  );
  await testDb.exec(
    `INSERT INTO organizations (id, name, personal_owner_id) VALUES
     ('org-1', 'Owner One Org', 'supabase:owner-1'), ('org-2', 'Owner Two Org', 'supabase:owner-2')`,
  );
  await testDb.exec(
    `INSERT INTO workspaces (id, organization_id, name) VALUES
     ('ws-1', 'org-1', 'Workspace One'), ('ws-2', 'org-2', 'Workspace Two')`,
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-o1', 'ws-1', 'supabase:owner-1', 'owner'),
     ('mem-v1', 'ws-1', 'supabase:viewer-1', 'viewer'),
     ('mem-o2', 'ws-2', 'supabase:owner-2', 'owner')`,
  );
  const app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentRouter({
    enabled: () => enabled,
    getDb: () => testDb.db,
    secrets: async () => testSecrets,
    providerAdapter: () => mockAdapter,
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

interface ConnectionBody { ok: boolean; connection?: { id: string; status: string; hasSecret: boolean }; error?: string }

async function createConnection(label: string, extra: Record<string, unknown> = {}, user = 'owner-1') {
  const response = await call('/api/agents/connections', json({ kind: 'api_key', provider: 'mock', label, ...extra }), user);
  return { response, body: await response.json() as ConnectionBody };
}

describe('connections API flag and auth (AUTH-01…04)', () => {
  it('answers 404 with the flag off, before authentication', async () => {
    enabled = false;
    expect((await call('/api/agents/connections', {}, null)).status).toBe(404);
    expect((await call('/api/agents/mcp-servers', {}, null)).status).toBe(404);
    enabled = true;
  });

  it('answers 401 without a token', async () => {
    expect((await call('/api/agents/connections', {}, null)).status).toBe(401);
    expect((await call('/api/agents/connections', json({ kind: 'oauth', provider: 'mock', label: 'X' }), null)).status).toBe(401);
  });

  it('unknown connection ids are 404 and foreign ids never resolve cross-tenant', async () => {
    const { body } = await createConnection('Tenant Route');
    expect(body.connection).toBeDefined();
    expect((await call('/api/agents/connections/nope-id')).status).toBe(404);
    expect((await call(`/api/agents/connections/${body.connection?.id}`, {}, 'owner-2')).status).toBe(404);
    expect((await call('/api/agents/connections', {}, 'owner-2')).status).toBe(200);
  });
});

describe('connection lifecycle routes', () => {
  it('creates with 201 and never leaks secret material in the body', async () => {
    const response = await call('/api/agents/connections', json({
      kind: 'api_key', provider: 'mock', label: 'Route Secret', secret: 'sk-route-secret-999',
    }));
    expect(response.status).toBe(201);
    const text = await response.text();
    expect(text).not.toContain('sk-route-secret-999');
    expect(text).not.toContain('secretSealed');
    const body = JSON.parse(text) as ConnectionBody;
    expect(body.connection).toMatchObject({ status: 'pending', hasSecret: true });
  });

  it('rejects unknown and secret-shaped keys with 400 (strict bodies)', async () => {
    for (const bad of [
      { kind: 'api_key', provider: 'mock', label: 'Bad Keys', secretSealed: { ct: 'x' } },
      { kind: 'api_key', provider: 'mock', label: 'Bad Keys', accessToken: 'leak' },
      { kind: 'api_key', provider: 'mock', label: 'Bad Keys', workspaceId: 'ws-2' },
      { kind: 'api_key', provider: 'mock' },
    ]) {
      const response = await call('/api/agents/connections', json(bad));
      expect(response.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('duplicate active label is 409', async () => {
    const first = await createConnection('Dup Route');
    expect(first.response.status).toBe(201);
    const second = await createConnection('dup route');
    expect(second.response.status).toBe(409);
  });

  it('oauth begin/callback happy path, replay rejected, disconnect answers 204', async () => {
    const created = await createConnection('OAuth Route', { kind: 'oauth' });
    const connectionId = created.body.connection?.id;
    if (!connectionId) throw new Error('setup failed');

    const begun = await call(`/api/agents/connections/${connectionId}/oauth/begin`, json({ redirectUri: 'https://mock.invalid/callback' }));
    expect(begun.status).toBe(200);
    const beginBody = await begun.json() as { ok: boolean; authorizeUrl: string };
    expect(beginBody.authorizeUrl).toContain('code_challenge_method=S256');
    const redirect = mockAdapter.simulateRedirect(beginBody.authorizeUrl);

    const callbackBody = { code: redirect.code, state: redirect.state, redirectUri: 'https://mock.invalid/callback' };
    const completed = await call(`/api/agents/connections/${connectionId}/oauth/callback`, json(callbackBody));
    expect(completed.status).toBe(200);
    const completedJson = await completed.json() as ConnectionBody;
    expect(completedJson.connection).toMatchObject({ status: 'connected', hasSecret: true });

    const replay = await call(`/api/agents/connections/${connectionId}/oauth/callback`, json(callbackBody));
    expect(replay.status).toBe(400);
    const replayJson = await replay.json() as { ok: boolean; code?: string };
    expect(replayJson.code).toBe('replayed-state');

    const disconnected = await call(`/api/agents/connections/${connectionId}/disconnect`, json({}));
    expect(disconnected.status).toBe(204);
    const after = await call(`/api/agents/connections/${connectionId}`);
    const afterJson = await after.json() as ConnectionBody;
    expect(afterJson.connection).toMatchObject({ status: 'disconnected', hasSecret: false });
  });

  it('mock-redirect bridge returns code+state for the panel connect flow', async () => {
    const created = await createConnection('Mock Redirect Conn', { kind: 'oauth' });
    const connectionId = created.body.connection?.id;
    if (!connectionId) throw new Error('setup failed');
    const begun = await call(`/api/agents/connections/${connectionId}/oauth/begin`, json({ redirectUri: 'https://mock.invalid/callback' }));
    const { authorizeUrl } = await begun.json() as { authorizeUrl: string };
    const bridged = await call(`/api/agents/connections/${connectionId}/oauth/mock-redirect`, json({ authorizeUrl }));
    expect(bridged.status).toBe(200);
    const bridgedJson = await bridged.json() as { ok: boolean; code: string; state: string };
    expect(bridgedJson.code).toBeTruthy();
    expect(bridgedJson.state).toBeTruthy();
    const completed = await call(`/api/agents/connections/${connectionId}/oauth/callback`, json({
      code: bridgedJson.code, state: bridgedJson.state, redirectUri: 'https://mock.invalid/callback',
    }));
    expect(completed.status).toBe(200);
  });

  it('mock-redirect refuses non-mock providers (503) and unknown ids (404)', async () => {
    const created = await createConnection('Live-ish Conn', { kind: 'oauth', provider: 'acme' });
    const connectionId = created.body.connection?.id;
    if (!connectionId) throw new Error('setup failed');
    const refused = await call(`/api/agents/connections/${connectionId}/oauth/mock-redirect`, json({
      authorizeUrl: 'https://mock.invalid/authorize?state=x',
    }));
    expect(refused.status).toBe(503);
    expect((await call('/api/agents/connections/nope-id/oauth/mock-redirect', json({ authorizeUrl: 'https://mock.invalid/authorize?state=x' }))).status).toBe(404);
  });

  it('begin on a non-OAuth connection is a 400', async () => {
    const created = await createConnection('Begin ApiKey');
    const begun = await call(`/api/agents/connections/${created.body.connection?.id}/oauth/begin`, json({
      redirectUri: 'https://mock.invalid/callback',
    }));
    expect(begun.status).toBe(400);
  });
});

describe('MCP server routes', () => {
  const schema = { type: 'object', properties: { q: { type: 'string' } } };

  it('validates endpoints, discovers tools, quarantines drift and re-accepts', async () => {
    const bad = await call('/api/agents/mcp-servers', json({ name: 'Bad', endpoint: 'http://mcp.example.com/sse' }));
    expect(bad.status).toBe(400);
    const badText = await bad.text();
    expect(badText).not.toContain('mcp.example.com');

    const registered = await call('/api/agents/mcp-servers', json({ name: 'Route MCP', endpoint: 'https://route.example.com/mcp' }));
    expect(registered.status).toBe(201);
    const serverBody = await registered.json() as { ok: boolean; server: { id: string; status: string } };
    expect(serverBody.server.status).toBe('pending');
    const serverId = serverBody.server.id;

    mockAdapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: schema },
      { name: 'fetch', description: 'Fetch', inputSchema: schema },
    ]);
    const discovered = await call(`/api/agents/mcp-servers/${serverId}/discover`, json({}));
    expect(discovered.status).toBe(200);
    const discoveredJson = await discovered.json() as { ok: boolean; server: { status: string }; tools: { name: string; status: string }[] };
    expect(discoveredJson.server.status).toBe('trusted');
    expect(discoveredJson.tools).toHaveLength(2);

    // Drift 'search' → quarantined in the payload.
    mockAdapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: { type: 'object', properties: { other: { type: 'string' } } } },
      { name: 'fetch', description: 'Fetch', inputSchema: schema },
    ]);
    const drifted = await call(`/api/agents/mcp-servers/${serverId}/discover`, json({}));
    const driftedJson = await drifted.json() as { tools: { id: string; name: string; status: string }[] };
    const searchTool = driftedJson.tools.find((t) => t.name === 'search');
    expect(searchTool?.status).toBe('quarantined');
    if (!searchTool) throw new Error('search tool missing');

    // Tool listing endpoint (panel reads tools without re-discovering).
    const listed = await call(`/api/agents/mcp-servers/${serverId}/tools`);
    expect(listed.status).toBe(200);
    const listedJson = await listed.json() as { ok: boolean; tools: { name: string; status: string }[] };
    expect(listedJson.tools).toHaveLength(2);
    expect(listedJson.tools.find((t) => t.name === 'search')?.status).toBe('quarantined');
    expect((await call('/api/agents/mcp-servers/nope-server/tools')).status).toBe(404);

    const reaccepted = await call(`/api/agents/mcp-servers/${serverId}/tools/${searchTool.id}/reaccept`, json({}));
    expect(reaccepted.status).toBe(200);
    const reacceptedJson = await reaccepted.json() as { ok: boolean; tool: { status: string } };
    expect(reacceptedJson.tool.status).toBe('active');
  });
});

describe('grant routes + snapshot pin wiring', () => {
  it('grant CRUD is agent-scoped; viewers are forbidden; snapshots pin MCP tools', async () => {
    const agentResponse = await call('/api/agents', json({ templateId: 'support-triage' }));
    expect(agentResponse.status).toBe(201);
    const agentBody = await agentResponse.json() as { agent: { id: string } };
    const agentId = agentBody.agent.id;
    const published = await call(`/api/agents/${agentId}/publish`, json({ revision: 1 }));
    expect(published.status).toBe(201);
    const profileResponse = await call(`/api/agents/${agentId}/profiles`, json({ name: 'Route pins', description: '' }));
    expect(profileResponse.status).toBe(201);
    const profileBody = await profileResponse.json() as { profile: { id: string } };
    const profileId = profileBody.profile.id;

    // OAuth-connect a mock connection through the routes.
    const created = await createConnection('Grant Route Conn', { kind: 'oauth' });
    const connectionId = created.body.connection?.id;
    if (!connectionId) throw new Error('setup connection failed');
    const begun = await call(`/api/agents/connections/${connectionId}/oauth/begin`, json({ redirectUri: 'https://mock.invalid/callback' }));
    const { authorizeUrl } = await begun.json() as { authorizeUrl: string };
    const redirect = mockAdapter.simulateRedirect(authorizeUrl);
    const completed = await call(`/api/agents/connections/${connectionId}/oauth/callback`, json({
      code: redirect.code, state: redirect.state, redirectUri: 'https://mock.invalid/callback',
    }));
    expect(completed.status).toBe(200);

    // MCP server backed by the connection, with one discovered tool.
    mockAdapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
    ]);
    const serverResponse = await call('/api/agents/mcp-servers', json({
      name: 'Grant MCP', endpoint: 'https://grant.example.com/mcp', connectionId,
    }));
    expect(serverResponse.status).toBe(201);
    const serverBody = await serverResponse.json() as { server: { id: string } };
    const discovered = await call(`/api/agents/mcp-servers/${serverBody.server.id}/discover`, json({}));
    expect(discovered.status).toBe(200);

    // Grant CRUD (viewer forbidden on create).
    const viewerGrant = await call(`/api/agents/${agentId}/connection-grants`, json({ connectionId }), 'viewer-1');
    expect(viewerGrant.status).toBe(403);
    const grantResponse = await call(`/api/agents/${agentId}/connection-grants`, json({ connectionId }));
    expect(grantResponse.status).toBe(201);
    const grantBody = await grantResponse.json() as { ok: boolean; grant: { id: string } };
    const duplicate = await call(`/api/agents/${agentId}/connection-grants`, json({ connectionId }));
    expect(duplicate.status).toBe(409);
    const listResponse = await call(`/api/agents/${agentId}/connection-grants`);
    const listBody = await listResponse.json() as { ok: boolean; grants: unknown[] };
    expect(listBody.grants).toHaveLength(1);

    // Snapshot through the route carries real MCP pins (DB-level config assert).
    const latestConfigText = async (): Promise<string> => {
      const result = await testDb.exec(
        `SELECT config::text AS c FROM agent_profile_versions WHERE profile_id = '${profileId}' ORDER BY version DESC LIMIT 1`,
      );
      const first = Array.isArray(result) ? result[0] : result;
      const rows = (first as { rows?: Record<string, unknown>[] } | undefined)?.rows ?? [];
      return String(rows[0]?.c ?? '');
    };
    const snapshot = await call(`/api/agents/${agentId}/profiles/${profileId}/versions`, json({}));
    expect(snapshot.status).toBe(201);
    const configText = await latestConfigText();
    expect(configText).toContain('"schemaHash"');
    expect(configText).not.toContain('"mcpPins": []');

    // Revoke the grant; the next snapshot pins nothing.
    const revoked = await call(`/api/agents/${agentId}/connection-grants/${grantBody.grant.id}`, del());
    expect(revoked.status).toBe(200);
    const snapshot2 = await call(`/api/agents/${agentId}/profiles/${profileId}/versions`, json({}));
    expect(snapshot2.status).toBe(201);
    const config2Text = await latestConfigText();
    expect(config2Text).toContain('"mcpPins": []');
  });
});
