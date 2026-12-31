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

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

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

describe('agents compile route', () => {
  it('answers 404 with the flag off, before authentication', async () => {
    enabled = false;
    const response = await call('/api/agents/compile', json({ prompt: 'searches hotels' }), null);
    expect(response.status).toBe(404);
    enabled = true;
  });

  it('refuses unauthenticated compile requests', async () => {
    const response = await call('/api/agents/compile', json({ prompt: 'searches hotels' }), null);
    expect(response.status).toBe(401);
  });

  it('advertises the deterministic compiler in capabilities', async () => {
    const response = await call('/api/agents/capabilities');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      mode: 'simulation',
      compiler: 'deterministic',
    });
  });

  it('compiles a creation prompt into a validated candidate', async () => {
    const response = await call('/api/agents/compile', json({
      prompt: 'Create an agent that searches hotels for a city and books one for a guest',
    }));
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; result: Record<string, unknown> };
    expect(body.ok).toBe(true);
    expect(body.result).toMatchObject({
      mode: 'create',
      provider: 'deterministic',
      templateId: 'hotel-booking',
      issues: [],
    });
    expect((body.result.manifest as AgentManifest).name).toBe('Hotel booking');
  });

  it('compiles an edit prompt against a base manifest into ops', async () => {
    const response = await call('/api/agents/compile', json({
      prompt: 'add an approval step before Book hotel',
      base: template('hotel-booking'),
    }));
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; result: { mode: string; ops: Record<string, unknown>[] } };
    expect(body.result.mode).toBe('edit');
    expect(body.result.ops).toHaveLength(1);
    expect(body.result.ops[0]).toMatchObject({ type: 'addNode' });
  });

  it('passes clarifications through unchanged', async () => {
    const response = await call('/api/agents/compile', json({ prompt: 'make an agent' }));
    expect(response.status).toBe(200);
    const body = await response.json() as { result: { mode: string } };
    expect(body.result.mode).toBe('clarify');
  });

  it('rejects prompts over the length cap and malformed bodies', async () => {
    const tooLong = await call('/api/agents/compile', json({ prompt: 'x'.repeat(2001) }));
    expect(tooLong.status).toBe(400);
    const strayKey = await call('/api/agents/compile', json({ prompt: 'searches hotels', workspaceId: 'other' }));
    expect(strayKey.status).toBe(400);
    const empty = await call('/api/agents/compile', json({ prompt: '' }));
    expect(empty.status).toBe(400);
  });

  it('rejects an unparseable base manifest', async () => {
    const response = await call('/api/agents/compile', json({
      prompt: 'add an approval step',
      base: { name: 'not a manifest' },
    }));
    expect(response.status).toBe(400);
  });

  it('writes nothing: the agent list is unchanged by compiling', async () => {
    const created = await call('/api/agents', json({ templateId: 'hotel-booking' }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { agent: { id: string } };

    await call('/api/agents/compile', json({ prompt: 'searches hotels and books a hotel' }));
    await call('/api/agents/compile', json({
      prompt: 'add an approval step before Book hotel',
      base: template('hotel-booking'),
    }));

    const list = await call('/api/agents');
    const listBody = await list.json() as { agents: { id: string }[] };
    expect(listBody.agents.map((agent) => agent.id)).toEqual([createdBody.agent.id]);
  });
});
