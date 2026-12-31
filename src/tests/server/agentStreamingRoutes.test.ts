// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { stubModel } from '../../../server/agents/models';
import { mockTools } from '../../../server/agents/tools';
import {
  createSseParser,
  parseCompileStreamEvent,
  parseRunStreamEvent,
  type CompileStreamEvent,
  type RunStreamEvent,
} from '../../agents/streaming';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;
let nowMs = Date.now();

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'a'): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

function sampleInput(id: string): Record<string, string> {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`unknown template ${id}`);
  return { ...found.sampleInput };
}

async function createAgentHttp(user: string, templateId: string): Promise<{ id: string }> {
  const response = await call('/api/agents', json({ templateId }), user);
  expect(response.status).toBe(201);
  const body = await response.json() as { agent: { id: string } };
  return body.agent;
}

async function startRunHttp(user: string, agentId: string): Promise<{ id: string; status: string; approval: { id: string } | null }> {
  const response = await call(`/api/agents/${agentId}/runs`, json({ input: sampleInput('hotel-booking') }), user);
  expect(response.status).toBe(201);
  const body = await response.json() as { run: { id: string; status: string; approval: { id: string } | null } };
  return body.run;
}

/** Drive a waiting run to succeeded through the approval endpoint + lease-expiry advances. */
async function driveToSucceeded(user: string, agentId: string, runId: string): Promise<void> {
  const detail = async () => {
    const response = await call(`/api/agents/${agentId}/runs/${runId}`, {}, user);
    return (await response.json() as { run: { status: string; approval: { id: string } | null } }).run;
  };
  let run = await detail();
  if (run.status === 'waiting_approval' && run.approval) {
    const decided = await call(
      `/api/agents/${agentId}/runs/${runId}/approvals/${run.approval.id}`,
      json({ decision: 'approved' }),
      user,
    );
    expect(decided.status).toBe(200);
    run = (await decided.json() as { run: { status: string; approval: { id: string } | null } }).run;
  }
  for (let attempt = 0; attempt < 20 && run.status !== 'succeeded'; attempt++) {
    nowMs += 60_000; // expire the lease so the detail route advances the run
    run = await detail();
  }
  expect(run.status).toBe('succeeded');
}

function parseCompileFrames(text: string): CompileStreamEvent[] {
  const parser = createSseParser();
  const outcomes = [...parser.push(text), ...parser.flush()];
  return outcomes.map((outcome) => {
    if (outcome.kind !== 'value') throw new Error(`malformed frame: ${outcome.raw}`);
    const event = parseCompileStreamEvent(outcome.value);
    if (!event) throw new Error(`invalid compile event: ${JSON.stringify(outcome.value)}`);
    return event;
  });
}

function parseRunFrames(text: string): RunStreamEvent[] {
  const parser = createSseParser();
  const outcomes = [...parser.push(text), ...parser.flush()];
  return outcomes.map((outcome) => {
    if (outcome.kind !== 'value') throw new Error(`malformed frame: ${outcome.raw}`);
    const event = parseRunStreamEvent(outcome.value);
    if (!event) throw new Error(`invalid run event: ${JSON.stringify(outcome.value)}`);
    return event;
  });
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  const app = express();
  app.use('/api/agents', createAgentRouter({
    enabled: () => enabled,
    getDb: () => testDb.db,
    runtime: { model: stubModel, tools: mockTools, now: () => new Date(nowMs) },
    runStreamPollMs: 5,
    runStreamMaxMs: 30_000,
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

describe('POST /compile/stream', () => {
  const prompt = 'Create an agent that searches hotels for a city and books one for a guest';

  it('streams started → segments → result → completed with the one-shot result', async () => {
    const response = await call('/api/agents/compile/stream', json({ prompt }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = parseCompileFrames(await response.text());
    expect(events[0]).toEqual({ type: 'started', provider: 'deterministic' });
    expect(events.at(-1)).toEqual({ type: 'completed' });
    expect(events.some((e) => e.type === 'segment')).toBe(true);

    const oneShot = await call('/api/agents/compile', json({ prompt }));
    const oneShotBody = await oneShot.json() as { result: unknown };
    const resultEvent = events.find((e) => e.type === 'result');
    if (!resultEvent || resultEvent.type !== 'result') throw new Error('missing result event');
    expect(resultEvent.result).toEqual(oneShotBody.result);
  });

  it('answers 404 JSON with the flag off, before authentication', async () => {
    enabled = false;
    const response = await call('/api/agents/compile/stream', json({ prompt }), null);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    enabled = true;
  });

  it('refuses unauthenticated requests with JSON, not a stream', async () => {
    const response = await call('/api/agents/compile/stream', json({ prompt }), null);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('rejects invalid bodies as JSON 400 before any SSE headers', async () => {
    const stray = await call('/api/agents/compile/stream', json({ prompt, workspaceId: 'other' }));
    expect(stray.status).toBe(400);
    expect(stray.headers.get('content-type')).toContain('application/json');

    const badBase = await call('/api/agents/compile/stream', json({ prompt: 'add an approval step', base: { name: 'x' } }));
    expect(badBase.status).toBe(400);
  });
});

describe('GET /:id/runs/:runId/events/stream', () => {
  it('404s as JSON for unknown runs and other tenants', async () => {
    const user = 'stream-owner';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const run = await startRunHttp(user, agent.id);

    const unknown = await call(`/api/agents/${agent.id}/runs/nope/events/stream`, {}, user);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get('content-type')).toContain('application/json');

    const intruder = await call(`/api/agents/${agent.id}/runs/${run.id}/events/stream`, {}, 'stream-intruder');
    expect(intruder.status).toBe(404);
    expect(intruder.headers.get('content-type')).toContain('application/json');
  });

  it('tails a waiting run: event frames arrive, then client abort ends cleanly', async () => {
    const user = 'stream-waiter';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const run = await startRunHttp(user, agent.id);
    expect(run.status).toBe('waiting_approval');

    const controller = new AbortController();
    const response = await call(
      `/api/agents/${agent.id}/runs/${run.id}/events/stream`,
      { signal: controller.signal },
      user,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');

    const reader = response.body?.getReader();
    if (!reader) throw new Error('expected a readable body');
    const decoder = new TextDecoder();
    const parser = createSseParser();
    const seen: RunStreamEvent[] = [];
    const deadline = Date.now() + 10_000;
    while (seen.length === 0 && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const outcome of parser.push(decoder.decode(value, { stream: true }))) {
        if (outcome.kind === 'value') {
          const event = parseRunStreamEvent(outcome.value);
          if (event) seen.push(event);
        }
      }
    }
    controller.abort();
    await reader.cancel().catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]?.type).toBe('event');
  });

  it('replays a completed run then ends with complete', async () => {
    const user = 'stream-finisher';
    const agent = await createAgentHttp(user, 'hotel-booking');
    const run = await startRunHttp(user, agent.id);
    await driveToSucceeded(user, agent.id, run.id);

    const response = await call(`/api/agents/${agent.id}/runs/${run.id}/events/stream`, {}, user);
    expect(response.status).toBe(200);
    const frames = parseRunFrames(await response.text());
    expect(frames.at(-1)).toEqual({ type: 'complete', status: 'succeeded' });
    const eventFrames = frames.slice(0, -1);
    expect(eventFrames.length).toBeGreaterThan(0);
    const seqs = eventFrames.map((f) => (f.type === 'event' ? f.event.seq : -1));
    expect(seqs[0]).toBe(1);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });
});
