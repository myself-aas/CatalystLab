// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';
import { SecretOpenError } from '../../crypto/aead';
import { keyringFromEntries } from '../../crypto/keys';
import { createSecretStore, SecretsUnavailableError } from '../../../server/agents/secrets';
import {
  createConnection, createGrant, disconnectConnection, discoverMcpServer, getConnection,
  listGrants, listConnections, listMcpTools, registerMcpServer, resolveAgentMcpPins, revokeGrant,
} from '../../../server/agents/connections';
import { createMockProviderAdapter } from '../../../server/agents/providerAdapters';

let testDb: AgentTestDb;

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2')",
  );
  await testDb.exec(
    "INSERT INTO agents (id, workspace_id, name, draft) VALUES ('agent-1', 'ws-1', 'Agent One', '{}'::jsonb)",
  );
});

afterAll(async () => {
  await testDb.close();
});

const exec = (sql: string) => testDb.exec(sql);

describe('Plan 04 connections schema (010)', () => {
  // Self-sufficient prerequisites: never depend on rows from sibling tests
  // (shared-DB ordering/retry fragility under full-suite load).
  const ensureConnection = (id: string, workspaceId: string) => exec(
    `INSERT INTO connections (id, workspace_id, kind, provider, label, created_by)
     VALUES ('${id}', '${workspaceId}', 'oauth', 'mock', 'Seeded', 'user-1')
     ON CONFLICT (id) DO NOTHING`,
  );

  it('creates the five connections tables idempotently (double-applied by the harness)', async () => {
    const result = await exec(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('connections', 'oauth_states', 'mcp_servers', 'mcp_tools', 'agent_connection_grants')",
    );
    const found = JSON.stringify(result);
    for (const table of ['connections', 'oauth_states', 'mcp_servers', 'mcp_tools', 'agent_connection_grants']) {
      expect(found).toContain(table);
    }
  });

  it('connections.secret_sealed accepts an envelope object and rejects non-objects', async () => {
    // Reset first so this stays valid regardless of sibling-test execution.
    await exec("DELETE FROM oauth_states WHERE connection_id = 'conn-seal-ok'");
    await exec("DELETE FROM agent_connection_grants WHERE connection_id = 'conn-seal-ok'");
    await exec("DELETE FROM connections WHERE id = 'conn-seal-ok'");
    await exec(
      `INSERT INTO connections (id, workspace_id, kind, provider, label, secret_sealed, created_by)
       VALUES ('conn-seal-ok', 'ws-1', 'oauth', 'mock', 'Mock OAuth', '{"v":1,"kv":1,"iv":"aa","ct":"bb","tag":"cc"}'::jsonb, 'user-1')`,
    );
    await expect(
      exec(
        `INSERT INTO connections (id, workspace_id, kind, provider, label, secret_sealed, created_by)
         VALUES ('conn-seal-arr', 'ws-1', 'api_key', 'mock', 'Bad', '[]'::jsonb, 'user-1')`,
      ),
    ).rejects.toThrow();
    await expect(
      exec(
        `INSERT INTO connections (id, workspace_id, kind, provider, label, secret_sealed, created_by)
         VALUES ('conn-seal-str', 'ws-1', 'api_key', 'mock', 'Bad', '"plaintext"'::jsonb, 'user-1')`,
      ),
    ).rejects.toThrow();
  });

  it('FKs restrict deletes of referenced workspaces, agents and connections', async () => {
    await ensureConnection('conn-seal-ok', 'ws-1');
    await ensureConnection('conn-fk', 'ws-2');
    await expect(exec("DELETE FROM workspaces WHERE id = 'ws-2'")).rejects.toThrow();

    await exec(
      `INSERT INTO agent_connection_grants (id, agent_id, workspace_id, connection_id, created_by)
       VALUES ('grant-fk', 'agent-1', 'ws-1', 'conn-seal-ok', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    await expect(exec("DELETE FROM agents WHERE id = 'agent-1'")).rejects.toThrow();
    await expect(exec("DELETE FROM connections WHERE id = 'conn-seal-ok'")).rejects.toThrow();
  });

  it('mcp_tools is unique per (server, tool name)', async () => {
    await exec(
      `INSERT INTO mcp_servers (id, workspace_id, name, endpoint, created_by)
       VALUES ('mcp-1', 'ws-1', 'Mock MCP', 'https://mock.invalid/mcp', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    const insertTool = (id: string) =>
      exec(
        `INSERT INTO mcp_tools (id, server_id, workspace_id, name, schema, schema_hash)
         VALUES ('${id}', 'mcp-1', 'ws-1', 'search', '{"type":"object"}'::jsonb, 'abc123')`,
      );
    await exec(
      `INSERT INTO mcp_tools (id, server_id, workspace_id, name, schema, schema_hash)
       VALUES ('tool-1', 'mcp-1', 'ws-1', 'search', '{"type":"object"}'::jsonb, 'abc123')
       ON CONFLICT (id) DO NOTHING`,
    );
    await expect(insertTool('tool-2')).rejects.toThrow();
  });

  it('agent_connection_grants is unique per (agent, connection)', async () => {
    await ensureConnection('conn-fk', 'ws-2');
    await exec(
      `INSERT INTO agent_connection_grants (id, agent_id, workspace_id, connection_id, created_by)
       VALUES ('grant-1', 'agent-1', 'ws-1', 'conn-fk', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    await expect(
      exec(
        `INSERT INTO agent_connection_grants (id, agent_id, workspace_id, connection_id, created_by)
         VALUES ('grant-2', 'agent-1', 'ws-1', 'conn-fk', 'user-1')`,
      ),
    ).rejects.toThrow();
  });

  it('oauth_states stores hashed state uniquely with expiry and consumption stamp', async () => {
    await ensureConnection('conn-seal-ok', 'ws-1');
    const insertState = (id: string) =>
      exec(
        `INSERT INTO oauth_states (id, connection_id, workspace_id, user_id, state_hash, nonce_hash, code_challenge, verifier_hash, redirect_uri, expires_at)
         VALUES ('${id}', 'conn-seal-ok', 'ws-1', 'user-1', 'state-hash-1', 'nonce-hash-1', 'challenge-1', 'verifier-hash-1', 'https://mock.invalid/callback', now() + interval '10 minutes')`,
      );
    await exec(
      `INSERT INTO oauth_states (id, connection_id, workspace_id, user_id, state_hash, nonce_hash, code_challenge, verifier_hash, redirect_uri, expires_at)
       VALUES ('state-1', 'conn-seal-ok', 'ws-1', 'user-1', 'state-hash-1', 'nonce-hash-1', 'challenge-1', 'verifier-hash-1', 'https://mock.invalid/callback', now() + interval '10 minutes')
       ON CONFLICT (id) DO NOTHING`,
    );
    await expect(insertState('state-2')).rejects.toThrow();
  });
});

describe('Plan 04 sealed secrets + connection lifecycle', () => {
  let secrets: ReturnType<typeof createSecretStore>;
  let noSecrets: ReturnType<typeof createSecretStore>;

  beforeAll(async () => {
    const keyB64 = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');
    const keyring = await keyringFromEntries({ 1: keyB64 }, 1);
    secrets = createSecretStore(keyring);
    noSecrets = createSecretStore(null);
    await exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
       ('mem-owner-1', 'ws-1', 'owner-1', 'owner'), ('mem-viewer-1', 'ws-1', 'viewer-1', 'viewer'), ('mem-owner-2', 'ws-2', 'owner-2', 'owner')
       ON CONFLICT (workspace_id, user_id) DO NOTHING`,
    );
  });

  it('seal/open round-trips; wrong context and tampered envelopes fail closed', async () => {
    const envelope = await secrets.sealConnectionSecret('conn-x', 'sk-secret-123');
    expect(envelope).toMatchObject({ v: 1, kv: 1 });
    expect(JSON.stringify(envelope)).not.toContain('sk-secret-123');
    await expect(secrets.openConnectionSecret('conn-x', envelope)).resolves.toBe('sk-secret-123');
    await expect(secrets.openConnectionSecret('conn-other', envelope)).rejects.toBeInstanceOf(SecretOpenError);
    const tampered = { ...envelope, ct: `${envelope.ct.slice(0, -2)}AA` };
    await expect(secrets.openConnectionSecret('conn-x', tampered)).rejects.toBeInstanceOf(SecretOpenError);
    await expect(secrets.sealConnectionSecret('conn-x', 'again')).resolves.toBeTypeOf('object');
    await expect(noSecrets.sealConnectionSecret('conn-x', 'sk')).rejects.toBeInstanceOf(SecretsUnavailableError);
    await expect(noSecrets.openConnectionSecret('conn-x', envelope)).rejects.toBeInstanceOf(SecretsUnavailableError);
  });

  it('create/list/get/disconnect lifecycle stores only a sealed envelope', async () => {
    const created = await createConnection(testDb.db, secrets, 'owner-1', 'ws-1', {
      kind: 'api_key', provider: 'mock', label: 'Lifecycle API', secret: 'sk-secret-123', scopes: ['read'],
    });
    expect(created.kind).toBe('ok');
    if (created.kind !== 'ok') return;
    expect(created.value).toMatchObject({ status: 'pending', hasSecret: true, label: 'Lifecycle API' });
    expect(created.value).not.toHaveProperty('secretSealed');
    expect(created.value).not.toHaveProperty('secret');
    expect(JSON.stringify(created.value)).not.toContain('sk-secret-123');

    const listed = await listConnections(testDb.db, 'owner-1', 'ws-1');
    expect(listed.kind).toBe('ok');
    if (listed.kind === 'ok') expect(listed.value.map((c) => c.id)).toContain(created.value.id);

    const fetched = await getConnection(testDb.db, 'owner-1', 'ws-1', created.value.id);
    expect(fetched).toMatchObject({ kind: 'ok', value: { id: created.value.id, hasSecret: true } });

    // The stored row holds an envelope, never the plaintext.
    const raw = JSON.stringify(await exec(`SELECT secret_sealed::text AS s FROM connections WHERE id = '${created.value.id}'`));
    expect(raw).not.toContain('sk-secret-123');
    expect(raw).toContain('\\"ct\\"');

    const disconnected = await disconnectConnection(testDb.db, 'owner-1', 'ws-1', created.value.id);
    expect(disconnected).toMatchObject({ kind: 'ok', value: { status: 'disconnected', hasSecret: false } });
    const wiped = JSON.stringify(await exec(`SELECT count(*) AS n FROM connections WHERE id = '${created.value.id}' AND secret_sealed IS NULL`));
    expect(wiped).toContain('1');

    // Audit rows carry ids/status only — no secret material.
    const audit = JSON.stringify(await exec(`SELECT action, detail::text AS d FROM audit_events WHERE target_id = '${created.value.id}'`));
    expect(audit).not.toContain('sk-secret-123');
    expect(audit).toContain('connection.created');
    expect(audit).toContain('connection.disconnected');
  });

  it('missing keyring fails closed: secret-bearing creates store nothing', async () => {
    await expect(
      createConnection(testDb.db, noSecrets, 'owner-1', 'ws-1', {
        kind: 'api_key', provider: 'mock', label: 'No Keyring', secret: 'sk-secret-123',
      }),
    ).rejects.toBeInstanceOf(SecretsUnavailableError);
    const listed = await listConnections(testDb.db, 'owner-1', 'ws-1');
    if (listed.kind === 'ok') expect(listed.value.map((c) => c.label)).not.toContain('No Keyring');

    // Secret-less creates still work without a keyring.
    const bare = await createConnection(testDb.db, noSecrets, 'owner-1', 'ws-1', {
      kind: 'oauth', provider: 'mock', label: 'Bare OAuth',
    });
    expect(bare).toMatchObject({ kind: 'ok', value: { hasSecret: false, status: 'pending' } });
  });

  it('duplicate active label conflicts per workspace; disconnect frees the label', async () => {
    const first = await createConnection(testDb.db, secrets, 'owner-1', 'ws-1', {
      kind: 'oauth', provider: 'mock', label: 'Dup Label',
    });
    expect(first.kind).toBe('ok');
    const dupe = await createConnection(testDb.db, secrets, 'owner-1', 'ws-1', {
      kind: 'oauth', provider: 'mock', label: 'dup label',
    });
    expect(dupe).toEqual({ kind: 'conflict' });

    // Same label in another workspace is fine.
    const otherWs = await createConnection(testDb.db, secrets, 'owner-2', 'ws-2', {
      kind: 'oauth', provider: 'mock', label: 'Dup Label',
    });
    expect(otherWs.kind).toBe('ok');

    if (first.kind === 'ok') {
      await disconnectConnection(testDb.db, 'owner-1', 'ws-1', first.value.id);
      const recreated = await createConnection(testDb.db, secrets, 'owner-1', 'ws-1', {
        kind: 'oauth', provider: 'mock', label: 'Dup Label',
      });
      expect(recreated.kind).toBe('ok');
    }
  });

  it('cross-workspace access is missing (404 semantics) and viewers cannot mutate', async () => {
    const created = await createConnection(testDb.db, secrets, 'owner-1', 'ws-1', {
      kind: 'api_key', provider: 'mock', label: 'Tenant Guard',
    });
    if (created.kind !== 'ok') throw new Error('setup create failed');

    expect(await getConnection(testDb.db, 'owner-2', 'ws-1', created.value.id)).toEqual({ kind: 'missing' });
    expect(await getConnection(testDb.db, 'owner-1', 'ws-2', created.value.id)).toEqual({ kind: 'missing' });
    expect(await listConnections(testDb.db, 'owner-2', 'ws-1')).toEqual({ kind: 'missing' });
    expect(await disconnectConnection(testDb.db, 'owner-2', 'ws-1', created.value.id)).toEqual({ kind: 'missing' });

    const viewerList = await listConnections(testDb.db, 'viewer-1', 'ws-1');
    expect(viewerList.kind).toBe('ok');
    expect(
      await createConnection(testDb.db, secrets, 'viewer-1', 'ws-1', { kind: 'oauth', provider: 'mock', label: 'Viewer lifelong' }),
    ).toEqual({ kind: 'forbidden' });
    expect(await disconnectConnection(testDb.db, 'viewer-1', 'ws-1', created.value.id)).toEqual({ kind: 'forbidden' });
  });
});

describe('agent grants + MCP pin resolution (Plan 04 Task 5)', () => {
  let secrets: ReturnType<typeof createSecretStore>;
  let adapter: ReturnType<typeof createMockProviderAdapter>;

  beforeAll(async () => {
    const keyB64 = Buffer.from(new Uint8Array(32).fill(11)).toString('base64');
    secrets = createSecretStore(await keyringFromEntries({ 1: keyB64 }, 1));
    adapter = createMockProviderAdapter();
    await exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
       ('mem-g-owner-1', 'ws-1', 'owner-1', 'owner'), ('mem-g-viewer-1', 'ws-1', 'viewer-1', 'viewer'),
       ('mem-g-owner-2', 'ws-2', 'owner-2', 'owner')
       ON CONFLICT (workspace_id, user_id) DO NOTHING`,
    );
  });

  async function connectedConnection(label: string) {
    const created = await createConnection(testDb.db, secrets, 'owner-1', 'ws-1', {
      kind: 'mcp', provider: 'mock', label,
    });
    if (created.kind !== 'ok') throw new Error('setup connection failed');
    await exec(`UPDATE connections SET status = 'connected' WHERE id = '${created.value.id}'`);
    return created.value;
  }

  async function serverWithTools(connectionId: string, name: string) {
    const registered = await registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name, endpoint: `https://${name.toLowerCase().replaceAll(' ', '-')}.example.com/mcp`, connectionId,
    });
    if (registered.kind !== 'ok') throw new Error('setup server failed');
    return registered.value;
  }

  it('no grant resolves zero pins (deny by default)', async () => {
    const connection = await connectedConnection('Deny Default');
    const server = await serverWithTools(connection.id, 'Deny MCP');
    adapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
    ]);
    await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', server.id);
    expect(await resolveAgentMcpPins(testDb.db, 'ws-1', 'agent-1')).toEqual([]);
  });

  it('grant lifecycle, allowlist, quarantine exclusion and disconnect suspension', async () => {
    const connection = await connectedConnection('Grant Lifecycle');
    const server = await serverWithTools(connection.id, 'Grant MCP');
    const schema = { type: 'object', properties: { q: { type: 'string' } } };
    adapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: schema },
      { name: 'fetch', description: 'Fetch', inputSchema: schema },
      { name: 'legacy', description: 'Legacy', inputSchema: schema },
    ]);
    await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', server.id);
    // Drift 'legacy' into quarantine.
    adapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: schema },
      { name: 'fetch', description: 'Fetch', inputSchema: schema },
      { name: 'legacy', description: 'Legacy', inputSchema: { type: 'object', properties: { other: { type: 'string' } } } },
    ]);
    await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', server.id);

    const grant = await createGrant(testDb.db, 'owner-1', 'ws-1', 'agent-1', { connectionId: connection.id });
    expect(grant.kind).toBe('ok');
    expect(await createGrant(testDb.db, 'owner-1', 'ws-1', 'agent-1', { connectionId: connection.id }))
      .toEqual({ kind: 'conflict' });

    const pins = await resolveAgentMcpPins(testDb.db, 'ws-1', 'agent-1');
    expect(pins.map((p) => p.serverId)).toEqual([server.id, server.id]);
    const tools = (await listMcpTools(testDb.db, 'owner-1', 'ws-1', server.id));
    if (tools.kind !== 'ok') throw new Error('list tools failed');
    const activeHashes = tools.value.filter((t) => t.status === 'active').map((t) => t.schemaHash).sort();
    expect(pins.map((p) => p.schemaHash).sort()).toEqual(activeHashes);
    expect(pins).toHaveLength(2);

    // Revoke, then re-grant with an allowlist containing only 'fetch'.
    if (grant.kind !== 'ok') throw new Error('grant missing');
    expect((await revokeGrant(testDb.db, 'owner-1', 'ws-1', 'agent-1', grant.value.id)).kind).toBe('ok');
    expect(await resolveAgentMcpPins(testDb.db, 'ws-1', 'agent-1')).toEqual([]);
    expect(await revokeGrant(testDb.db, 'owner-1', 'ws-1', 'agent-1', grant.value.id)).toEqual({ kind: 'missing' });

    const fetchTool = tools.value.find((t) => t.name === 'fetch');
    if (!fetchTool) throw new Error('fetch tool missing');
    const allowGrant = await createGrant(testDb.db, 'owner-1', 'ws-1', 'agent-1', {
      connectionId: connection.id, toolIds: [fetchTool.id],
    });
    expect(allowGrant.kind).toBe('ok');
    const allowPins = await resolveAgentMcpPins(testDb.db, 'ws-1', 'agent-1');
    expect(allowPins).toEqual([{ serverId: server.id, toolId: fetchTool.id, schemaHash: fetchTool.schemaHash }]);

    // Disconnect suspends resolution entirely.
    await disconnectConnection(testDb.db, 'owner-1', 'ws-1', connection.id);
    expect(await resolveAgentMcpPins(testDb.db, 'ws-1', 'agent-1')).toEqual([]);
  });

  it('grant scoping: cross-workspace and foreign ids are missing; viewers forbidden', async () => {
    const ws2Connection = await createConnection(testDb.db, secrets, 'owner-2', 'ws-2', {
      kind: 'mcp', provider: 'mock', label: 'Other WS Conn',
    });
    if (ws2Connection.kind !== 'ok') throw new Error('setup failed');
    expect(await createGrant(testDb.db, 'owner-1', 'ws-1', 'agent-1', { connectionId: ws2Connection.value.id }))
      .toEqual({ kind: 'missing' });
    expect(await createGrant(testDb.db, 'owner-2', 'ws-2', 'agent-1', { connectionId: ws2Connection.value.id }))
      .toEqual({ kind: 'missing' });
    expect(await createGrant(testDb.db, 'viewer-1', 'ws-1', 'agent-1', { connectionId: ws2Connection.value.id }))
      .toEqual({ kind: 'forbidden' });
    expect(await listGrants(testDb.db, 'owner-2', 'ws-1', 'agent-1')).toEqual({ kind: 'missing' });
  });
});
