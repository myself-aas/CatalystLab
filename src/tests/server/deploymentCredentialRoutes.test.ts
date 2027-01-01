// @vitest-environment node
import express from 'express';
import { sql } from 'drizzle-orm';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { createSecretStore } from '../../../server/agents/secrets';
import { keyringFromEntries } from '../../crypto/keys';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D9 HTTP surface for deployment credentials: create/list/delete over
 * sealed storage. Responses carry metadata only — never the secret or
 * its envelope. A missing keyring surfaces 503 (fail-closed).
 */

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let activeSecrets: ReturnType<typeof createSecretStore>;

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'owner-1'): Promise<Response> {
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
  activeSecrets = createSecretStore(
    await keyringFromEntries({ 1: Buffer.from(new Uint8Array(32).fill(5)).toString('base64') }, 1),
  );
  await testDb.exec(
    `INSERT INTO organizations (id, name, personal_owner_id) VALUES ('org-1', 'Owner One Org', 'supabase:owner-1')`,
  );
  await testDb.exec(
    `INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace One')`,
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-o1', 'ws-1', 'supabase:owner-1', 'owner'),
     ('mem-v1', 'ws-1', 'supabase:viewer-1', 'viewer')`,
  );
  const app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentRouter({
    enabled: () => true,
    getDb: () => testDb.db,
    secrets: async () => activeSecrets,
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
  await testDb.close();
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe('deployment credential routes (D9)', () => {
  it('creates, lists, and deletes credentials without ever exposing the secret', async () => {
    const created = await call('/api/agents/deployment-credentials', json('POST', {
      label: 'Docker Hub', kind: 'registry_token', secret: 'route-secret-123',
    }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as {
      credential: { id: string; label: string; kind: string };
    };
    expect(createdBody.credential).toMatchObject({ label: 'Docker Hub', kind: 'registry_token' });
    expect(JSON.stringify(createdBody)).not.toContain('route-secret-123');

    const { db } = testDb;
    const stored = await (db.execute(sql`SELECT secret_sealed FROM deployment_credentials WHERE id = ${createdBody.credential.id}`) as Promise<{ rows?: Record<string, unknown>[] }>);
    expect(JSON.stringify(stored.rows?.[0]?.secret_sealed ?? '')).not.toContain('route-secret-123');

    const listed = await call('/api/agents/deployment-credentials');
    expect(listed.status).toBe(200);
    const listedBody = await listed.json() as { credentials: { id: string }[] };
    expect(listedBody.credentials.some((row) => row.id === createdBody.credential.id)).toBe(true);
    expect(JSON.stringify(listedBody)).not.toContain('route-secret-123');

    // Workspace-level routes resolve the caller's personal workspace:
    // another user's credential lands in *their* workspace and never
    // appears in the owner's list.
    const otherCreate = await call('/api/agents/deployment-credentials', json('POST', {
      label: 'Someone else', kind: 'api_key', secret: 'theirs',
    }), 'viewer-1');
    expect(otherCreate.status).toBe(201);
    const otherBody = await otherCreate.json() as { credential: { id: string } };
    const ownerList = await call('/api/agents/deployment-credentials');
    const ownerListBody = await ownerList.json() as { credentials: { id: string }[] };
    expect(ownerListBody.credentials.some((row) => row.id === otherBody.credential.id)).toBe(false);

    const removed = await call(`/api/agents/deployment-credentials/${createdBody.credential.id}`, json('DELETE', {}));
    expect(removed.status).toBe(200);
    const removedAgain = await call(`/api/agents/deployment-credentials/${createdBody.credential.id}`, json('DELETE', {}));
    expect(removedAgain.status).toBe(404);
  });

  it('validates bodies and auth; missing keyring is a clean 503', async () => {
    const badBody = await call('/api/agents/deployment-credentials', json('POST', {
      label: 'Bad', kind: 'nope', secret: 'x',
    }));
    expect(badBody.status).toBe(400);

    const emptySecret = await call('/api/agents/deployment-credentials', json('POST', {
      label: 'Bad', kind: 'api_key', secret: '',
    }));
    expect(emptySecret.status).toBe(400);

    const unauthenticated = await call('/api/agents/deployment-credentials', json('POST', {
      label: 'X', kind: 'api_key', secret: 'y',
    }), null);
    expect(unauthenticated.status).toBe(401);

    const previous = activeSecrets;
    activeSecrets = createSecretStore(null);
    try {
      const noKeyring = await call('/api/agents/deployment-credentials', json('POST', {
        label: 'NoKeyring', kind: 'api_key', secret: 'y',
      }));
      expect(noKeyring.status).toBe(503);
    } finally {
      activeSecrets = previous;
    }
  });
});
