// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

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
    await exec(
      `INSERT INTO connections (id, workspace_id, kind, provider, label, created_by)
       VALUES ('conn-fk', 'ws-2', 'api_key', 'mock', 'FK target', 'user-1')`,
    );
    await expect(exec("DELETE FROM workspaces WHERE id = 'ws-2'")).rejects.toThrow();

    await exec(
      `INSERT INTO agent_connection_grants (id, agent_id, workspace_id, connection_id, created_by)
       VALUES ('grant-fk', 'agent-1', 'ws-1', 'conn-seal-ok', 'user-1')`,
    );
    await expect(exec("DELETE FROM agents WHERE id = 'agent-1'")).rejects.toThrow();
    await expect(exec("DELETE FROM connections WHERE id = 'conn-seal-ok'")).rejects.toThrow();
  });

  it('mcp_tools is unique per (server, tool name)', async () => {
    await exec(
      `INSERT INTO mcp_servers (id, workspace_id, name, endpoint, created_by)
       VALUES ('mcp-1', 'ws-1', 'Mock MCP', 'https://mock.invalid/mcp', 'user-1')`,
    );
    const insertTool = (id: string) =>
      exec(
        `INSERT INTO mcp_tools (id, server_id, workspace_id, name, schema, schema_hash)
         VALUES ('${id}', 'mcp-1', 'ws-1', 'search', '{"type":"object"}'::jsonb, 'abc123')`,
      );
    await insertTool('tool-1');
    await expect(insertTool('tool-2')).rejects.toThrow();
  });

  it('agent_connection_grants is unique per (agent, connection)', async () => {
    await exec(
      `INSERT INTO agent_connection_grants (id, agent_id, workspace_id, connection_id, created_by)
       VALUES ('grant-1', 'agent-1', 'ws-1', 'conn-fk', 'user-1')`,
    );
    await expect(
      exec(
        `INSERT INTO agent_connection_grants (id, agent_id, workspace_id, connection_id, created_by)
         VALUES ('grant-2', 'agent-1', 'ws-1', 'conn-fk', 'user-1')`,
      ),
    ).rejects.toThrow();
  });

  it('oauth_states stores hashed state uniquely with expiry and consumption stamp', async () => {
    const insertState = (id: string) =>
      exec(
        `INSERT INTO oauth_states (id, connection_id, workspace_id, user_id, state_hash, nonce_hash, code_challenge, verifier_hash, expires_at)
         VALUES ('${id}', 'conn-seal-ok', 'ws-1', 'user-1', 'state-hash-1', 'nonce-hash-1', 'challenge-1', 'verifier-hash-1', now() + interval '10 minutes')`,
      );
    await insertState('state-1');
    await expect(insertState('state-2')).rejects.toThrow();
  });
});
