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

describe('agent profile routes', () => {
  it('answers 404 with the flag off (before auth) and 401 without a user when on', async () => {
    enabled = false;
    const off = await call('/api/agents/some-agent/profiles', {}, null);
    expect(off.status).toBe(404);
    enabled = true;
    const unauthenticated = await call('/api/agents/some-agent/profiles', {}, null);
    expect(unauthenticated.status).toBe(401);
  });

  it('runs the profile lifecycle: create, snapshot, rename, pin, soft-delete', async () => {
    const { agentId } = await createPublishedAgent();
    const created = await call(`/api/agents/${agentId}/profiles`, json('POST', { name: 'Booking flow', description: 'd' }));
    expect(created.status).toBe(201);
    const { profile } = await created.json() as { profile: { id: string; name: string; latestVersionId: string | null } };
    expect(profile).toMatchObject({ name: 'Booking flow', latestVersionId: null });

    const duplicate = await call(`/api/agents/${agentId}/profiles`, json('POST', { name: 'booking flow', description: '' }));
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { error: string }).error).toMatch(/already exists/i);

    const strayKey = await call(`/api/agents/${agentId}/profiles`, json('POST', { name: 'X', workspaceId: 'evil' }));
    expect(strayKey.status).toBe(400);

    const snap1 = await call(`/api/agents/${agentId}/profiles/${profile.id}/versions`, json('POST', {}));
    expect(snap1.status).toBe(201);
    const { profileVersion: v1 } = await snap1.json() as { profileVersion: Record<string, unknown> };
    expect(v1).toMatchObject({ version: 1, agentVersion: 1, workerType: 'in-process-simulation' });
    expect(v1.manifestDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(v1.configSha256).toMatch(/^[0-9a-f]{64}$/);

    const snap2 = await call(`/api/agents/${agentId}/profiles/${profile.id}/versions`, json('POST', {}));
    expect(snap2.status).toBe(201);
    const { profileVersion: v2 } = await snap2.json() as { profileVersion: { version: number } };
    expect(v2.version).toBe(2);

    const versions = await call(`/api/agents/${agentId}/profiles/${profile.id}/versions`);
    expect(versions.status).toBe(200);
    const versionList = (await versions.json() as { versions: { version: number }[] }).versions;
    expect(versionList.map((v) => v.version)).toEqual([1, 2]);

    const renamed = await call(`/api/agents/${agentId}/profiles/${profile.id}`, json('PUT', { name: 'Renamed flow', description: 'n' }));
    expect(renamed.status).toBe(200);
    expect((await renamed.json() as { profile: { name: string } }).profile.name).toBe('Renamed flow');

    const pin = await call(`/api/agents/${agentId}/profiles/${profile.id}/pins`, json('POST', { versionId: v1.id, purpose: 'release' }));
    expect(pin.status).toBe(201);
    const { pin: createdPin } = await pin.json() as { pin: { id: string } };
    const dupPin = await call(`/api/agents/${agentId}/profiles/${profile.id}/pins`, json('POST', { versionId: v1.id, purpose: 'release' }));
    expect(dupPin.status).toBe(409);
    const badPurpose = await call(`/api/agents/${agentId}/profiles/${profile.id}/pins`, json('POST', { versionId: v1.id, purpose: 'bogus' }));
    expect(badPurpose.status).toBe(400);

    const pins = await call(`/api/agents/${agentId}/profiles/${profile.id}/pins`);
    expect(((await pins.json() as { pins: unknown[] }).pins)).toHaveLength(1);

    const removedPin = await call(`/api/agents/${agentId}/profiles/${profile.id}/pins/${createdPin.id}`, { method: 'DELETE' });
    expect(removedPin.status).toBe(204);

    const removed = await call(`/api/agents/${agentId}/profiles/${profile.id}`, { method: 'DELETE' });
    expect(removed.status).toBe(204);
    const list = await call(`/api/agents/${agentId}/profiles`);
    expect((await list.json() as { profiles: unknown[] }).profiles).toEqual([]);
    // Versions stay readable for audit after soft-delete.
    const audit = await call(`/api/agents/${agentId}/profiles/${profile.id}/versions`);
    expect(audit.status).toBe(200);
  });

  it('refuses a snapshot before anything is published (422)', async () => {
    const created = await call('/api/agents', json('POST', { manifest: template('hotel-booking') }));
    const { agent } = await created.json() as { agent: { id: string } };
    const profileRes = await call(`/api/agents/${agent.id}/profiles`, json('POST', { name: 'P', description: '' }));
    const { profile } = await profileRes.json() as { profile: { id: string } };
    const snap = await call(`/api/agents/${agent.id}/profiles/${profile.id}/versions`, json('POST', {}));
    expect(snap.status).toBe(422);
  });

  it('hides another tenant’s profiles and cross-agent profile ids (404)', async () => {
    const { agentId } = await createPublishedAgent('owner1');
    const created = await call(`/api/agents/${agentId}/profiles`, json('POST', { name: 'P', description: '' }), 'owner1');
    const { profile } = await created.json() as { profile: { id: string } };
    expect((await call(`/api/agents/${agentId}/profiles`, {}, 'intruder')).status).toBe(404);
    expect((await call(`/api/agents/${agentId}/profiles/${profile.id}/versions`, {}, 'intruder')).status).toBe(404);
    const other = await createPublishedAgent('owner1');
    expect((await call(`/api/agents/${other.agentId}/profiles/${profile.id}/versions`)).status).toBe(404);
  });
});

describe('pinned runs', () => {
  async function profileWithVersion(agentId: string): Promise<{ profileId: string; versionId: string; manifestDigest: string }> {
    const created = await call(`/api/agents/${agentId}/profiles`, json('POST', { name: 'Run profile', description: '' }));
    const { profile } = await created.json() as { profile: { id: string } };
    const snap = await call(`/api/agents/${agentId}/profiles/${profile.id}/versions`, json('POST', {}));
    const { profileVersion } = await snap.json() as { profileVersion: { id: string; manifestDigest: string } };
    return { profileId: profile.id, versionId: profileVersion.id, manifestDigest: profileVersion.manifestDigest };
  }

  it('records the exact profile version and digest on a pinned run; unpinned starts auto-pin the latest version (D4)', async () => {
    const { agentId } = await createPublishedAgent();
    const { versionId, manifestDigest } = await profileWithVersion(agentId);

    const pinned = await call(`/api/agents/${agentId}/runs`, json('POST', { input: { question: 'hi' }, profileVersionId: versionId }));
    expect(pinned.status).toBe(201);
    const pinnedBody = await pinned.json() as { run: { id: string; profileVersionId: string | null; manifestDigest: string | null } };
    expect(pinnedBody.run).toMatchObject({ profileVersionId: versionId, manifestDigest });
    const detail = await call(`/api/agents/${agentId}/runs/${pinnedBody.run.id}`);
    const detailBody = await detail.json() as { run: { profileVersionId: string | null; manifestDigest: string | null } };
    expect(detailBody.run).toMatchObject({ profileVersionId: versionId, manifestDigest });

    const legacy = await call(`/api/agents/${agentId}/runs`, json('POST', { input: { question: 'hi' } }));
    expect(legacy.status).toBe(201);
    const legacyBody = await legacy.json() as { run: { profileVersionId: string | null; manifestDigest: string | null } };
    // D4: no unpinned runs anymore — the start auto-pins the agent's
    // latest profile version (the only one here).
    expect(legacyBody.run).toMatchObject({ profileVersionId: versionId, manifestDigest });
  });

  it('rejects unknown and other-agent profile versions with 404', async () => {
    const { agentId } = await createPublishedAgent();
    const other = await createPublishedAgent();
    const { versionId } = await profileWithVersion(other.agentId);
    const unknown = await call(`/api/agents/${agentId}/runs`, json('POST', { input: { question: 'hi' }, profileVersionId: 'pv-nope' }));
    expect(unknown.status).toBe(404);
    const foreign = await call(`/api/agents/${agentId}/runs`, json('POST', { input: { question: 'hi' }, profileVersionId: versionId }));
    expect(foreign.status).toBe(404);
  });
});
