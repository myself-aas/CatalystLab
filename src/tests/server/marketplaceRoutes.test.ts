// @vitest-environment node
import express from 'express';
import { sql } from 'drizzle-orm';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentManifest } from '../../agents/manifest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D7 HTTP surface: listing lifecycle (create → submit → review →
 * clone → withdraw → delete) with the publisher-review separation of
 * duties enforced over the wire. Service semantics are covered in
 * marketplaceListings.test.ts.
 */

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;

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

function templateManifest(): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  return structuredClone(base.manifest) as AgentManifest;
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  const app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentRouter({
    enabled: () => true,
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
  await testDb.close();
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function publishedAgent(): Promise<string> {
  const created = await call('/api/agents', json('POST', { manifest: templateManifest() }));
  expect(created.status).toBe(201);
  const { agent } = await created.json() as { agent: { id: string } };
  const published = await call(`/api/agents/${agent.id}/publish`, json('POST', { revision: 1 }));
  expect(published.status).toBe(201);
  return agent.id;
}

/** Grant user `b` editor membership in the workspace that owns `agentId`. */
async function grantEditor(agentId: string): Promise<void> {
  const { db } = testDb;
  const agents = await (db.execute(sql`SELECT workspace_id FROM agents WHERE id = ${agentId}`) as Promise<{ rows?: Record<string, unknown>[] }>);
  const workspaceId = String((agents.rows ?? [])[0]?.workspace_id ?? '');
  expect(workspaceId).toBeTruthy();
  await db.execute(sql`INSERT INTO memberships (id, workspace_id, user_id, role)
    VALUES ('mem-route-b', ${workspaceId}, 'supabase:b', 'editor')
    ON CONFLICT (workspace_id, user_id) DO NOTHING`);
}

describe('marketplace listing routes (D7)', () => {
  it('runs the full lifecycle with publisher-review separation of duties', async () => {
    const agentId = await publishedAgent();
    await grantEditor(agentId);
    const base = `/api/agents/${agentId}/marketplace-listings`;

    const created = await call(base, json('POST', { title: 'Telemetry helper', category: 'IoT' }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as {
      listing: { id: string; status: string; sourceVersion: number; costTier: string; costDisclosure: string };
    };
    const listing = createdBody.listing;
    expect(listing.status).toBe('draft');
    expect(listing.sourceVersion).toBe(1);
    expect(listing.costDisclosure.length).toBeGreaterThan(0);

    const duplicate = await call(base, json('POST', { title: 'Again' }));
    expect(duplicate.status).toBe(409);

    const submitted = await call(`${base}/${listing.id}/submit`, json('POST', {}));
    expect(submitted.status).toBe(200);
    const submittedBody = await submitted.json() as { listing: { status: string } };
    expect(submittedBody.listing.status).toBe('pending_review');

    // The publisher cannot review their own listing.
    const selfReview = await call(`${base}/${listing.id}/review`, json('POST', { decision: 'approved' }));
    expect(selfReview.status).toBe(403);

    const reviewed = await call(`${base}/${listing.id}/review`, json('POST', {
      decision: 'approved', note: 'Looks safe.',
    }), 'b');
    expect(reviewed.status).toBe(200);
    const reviewedBody = await reviewed.json() as {
      listing: { status: string; reviewerId: string | null; reviewNote: string };
    };
    expect(reviewedBody.listing).toMatchObject({
      status: 'approved', reviewerId: 'supabase:b', reviewNote: 'Looks safe.',
    });

    const cloned = await call(`${base}/${listing.id}/clone`, json('POST', {}), 'b');
    expect(cloned.status).toBe(201);
    const clonedBody = await cloned.json() as { agent: { id: string } };
    expect(clonedBody.agent.id).not.toBe(agentId);

    // Approved listings must be withdrawn before deletion.
    const earlyDelete = await call(`${base}/${listing.id}`, json('DELETE', {}));
    expect(earlyDelete.status).toBe(422);

    const withdrawn = await call(`${base}/${listing.id}/withdraw`, json('POST', {}));
    expect(withdrawn.status).toBe(200);

    const removed = await call(`${base}/${listing.id}`, json('DELETE', {}));
    expect(removed.status).toBe(200);
    const gone = await call(`${base}/${listing.id}`);
    expect(gone.status).toBe(404);
  });

  it('validates bodies, auth, and tenancy', async () => {
    const agentId = await publishedAgent();
    const base = `/api/agents/${agentId}/marketplace-listings`;

    const badBody = await call(base, json('POST', { title: '' }));
    expect(badBody.status).toBe(400);

    const unauthenticated = await call(base, json('POST', { title: 'Nope' }), null);
    expect(unauthenticated.status).toBe(401);

    const unknownAgent = await call('/api/agents/no-such-agent/marketplace-listings', json('POST', { title: 'Nope' }));
    expect(unknownAgent.status).toBe(404);

    const badDecision = await call(`${base}/some-listing/review`, json('POST', { decision: 'shrug' }));
    expect(badDecision.status).toBe(400);
  });
});
