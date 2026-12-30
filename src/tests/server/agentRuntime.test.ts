// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import { createAgent } from '../../../server/agents/repository';
import { stubModel, type ModelProvider } from '../../../server/agents/models';
import { mockTools, RetryableToolError, type ToolRuntime } from '../../../server/agents/tools';
import { MissingValueError, renderTemplate } from '../../../server/agents/template';
import {
  advanceRun, cancelRun, decideApproval, startRun,
  type RunStatus, type RuntimeDeps,
} from '../../../server/agents/runtime';
import { getApprovalForNode, listRunEvents, getRunRecord } from '../../../server/agents/runRepository';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let testDb: AgentTestDb;
let db: AgentDb;
let userCounter = 0;

interface RecordedCall {
  toolId: string;
  input: Record<string, string>;
  key: string;
}

function countingTools(calls: RecordedCall[], inner: ToolRuntime = mockTools): ToolRuntime {
  return {
    call: async (toolId, input, ctx) => {
      calls.push({ toolId, input: { ...input }, key: ctx.idempotencyKey });
      return inner.call(toolId, input, ctx);
    },
  };
}

function baseDeps(overrides: Partial<RuntimeDeps> = {}): RuntimeDeps {
  return {
    db,
    model: stubModel,
    tools: mockTools,
    sleep: async () => {},
    ...overrides,
  };
}

function templateManifest(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`unknown template ${id}`);
  return structuredClone(found.manifest);
}

function sampleInput(id: string): Record<string, string> {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`unknown template ${id}`);
  return { ...found.sampleInput };
}

async function startTestRun(
  manifest: AgentManifest,
  input: Record<string, string>,
  deps: RuntimeDeps = baseDeps(),
  version: number | null = null,
): Promise<{ runId: string; userId: string }> {
  const userId = `runtime-user-${++userCounter}`;
  const outcome = await createAgent(db, userId, structuredClone(manifest));
  if (outcome.kind !== 'ok') throw new Error(`createAgent failed: ${outcome.kind}`);
  const runId = await startRun(deps, {
    workspaceId: outcome.value.workspaceId,
    agentId: outcome.value.id,
    version,
    manifest: structuredClone(manifest),
    startedBy: userId,
    input: { ...input },
  });
  return { runId, userId };
}

async function decideCurrent(
  runId: string,
  decision: 'approved' | 'rejected',
  deps: RuntimeDeps = baseDeps(),
  userId = 'approver-1',
): Promise<'ok' | 'conflict'> {
  const run = await getRunRecord(db, runId);
  if (!run) throw new Error(`run ${runId} missing`);
  const approval = await getApprovalForNode(db, runId, run.currentNodeId ?? '');
  if (!approval) throw new Error(`no approval for run ${runId} at ${run.currentNodeId}`);
  return decideApproval(deps, { runId, approvalId: approval.id, userId, decision });
}

async function expireLease(runId: string): Promise<void> {
  await testDb.exec(`UPDATE execution_runs SET lease_until = now() - interval '1 minute' WHERE id = '${runId}'`);
}

/** DB facade whose writes fail once `state.crashed` flips: a dead process that cannot persist anything else. */
function crashableDb(real: AgentDb, state: { crashed: boolean }): AgentDb {
  const writes = new Set(['transaction', 'insert', 'update', 'delete']);
  return new Proxy(real, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (state.crashed && writes.has(String(prop))) {
          throw new Error('simulated crash: database writes unavailable');
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as AgentDb;
}

function minimalManifest(prompt: string): AgentManifest {
  const manifest = templateManifest('device-telemetry');
  const nodes: AgentManifest['workflow']['nodes'] = [
    { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: [] } },
    { id: 'draft', kind: 'llm', label: 'Draft', config: { prompt, outputKey: 'draft' } },
    { id: 'done', kind: 'output', label: 'Done', config: { text: '{{draft}}' } },
  ];
  manifest.workflow = {
    nodes,
    edges: [
      { id: 'e-start-draft', from: 'start', fromPort: 'next', to: 'draft' },
      { id: 'e-draft-done', from: 'draft', fromPort: 'next', to: 'done' },
    ],
  };
  return manifest;
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  db = testDb.db;
}, 60_000);

afterAll(async () => {
  await testDb.close();
});

describe('renderTemplate', () => {
  it('replaces placeholders once and never rescans inserted text', () => {
    expect(renderTemplate('Hi {{name}}', { name: '{{secret}}', secret: 'x' })).toBe('Hi {{secret}}');
    expect(renderTemplate('{{a}}-{{b}}-{{a}}', { a: '1', b: '2' })).toBe('1-2-1');
    expect(renderTemplate('<b>{{x}}</b>', { x: '<script>' })).toBe('<b><script></b>');
  });

  it('throws MissingValueError naming the key, including __proto__', () => {
    for (const [text, key] of [['Hi {{city}}', 'city'], ['{{__proto__}}', '__proto__']] as const) {
      let caught: unknown;
      try {
        renderTemplate(text, {});
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(MissingValueError);
      expect((caught as MissingValueError).key).toBe(key);
    }
  });
});

describe('template runs', () => {
  it('support-triage: approval then ticket, golden output, private event details', async () => {
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'), deps);

    expect(await advanceRun(deps, runId)).toBe('waiting_approval');
    expect(await decideCurrent(runId, 'approved', deps)).toBe('ok');
    expect(await advanceRun(deps, runId)).toBe('succeeded');

    const run = await getRunRecord(db, runId);
    expect(run?.output).toBe('Ticket created: TICKET-1001');
    const ticket = calls.find((c) => c.toolId === 'ticket.create');
    expect(ticket?.input.subject).toBe('How do I reset my password?');
    expect(ticket?.input.body).toContain('[simulated]');
    expect(ticket?.key).toBe(`${runId}:ticket`);

    const events = await listRunEvents(db, runId);
    const details = JSON.stringify(events.map((e) => e.detail));
    expect(details).not.toContain('How do I reset');
    expect(details).not.toContain('TICKET-1001');
    expect(events.map((e) => e.type)).toContain('approval_requested');
    expect(events.map((e) => e.type)).toContain('approval_decided');
  });

  it('support-triage: rejection follows the rejected branch and creates no ticket', async () => {
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'), deps);

    expect(await advanceRun(deps, runId)).toBe('waiting_approval');
    expect(await decideCurrent(runId, 'rejected', deps)).toBe('ok');
    expect(await advanceRun(deps, runId)).toBe('succeeded');

    const run = await getRunRecord(db, runId);
    expect(run?.output).toBe('No ticket was created.');
    expect(calls.filter((c) => c.toolId === 'ticket.create')).toHaveLength(0);
  });

  it('hotel-booking: pauses at the consequential tool although the graph has no approval node', async () => {
    const manifest = templateManifest('hotel-booking');
    expect(manifest.workflow.nodes.some((n) => n.kind === 'approval')).toBe(false);
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(manifest, sampleInput('hotel-booking'), deps, 2);

    const stored = await getRunRecord(db, runId);
    expect(stored).toMatchObject({ status: 'queued', mode: 'simulation', version: 2 });

    expect(await advanceRun(deps, runId)).toBe('waiting_approval');
    const pending = await getApprovalForNode(db, runId, 'book');
    expect(pending).toMatchObject({ status: 'pending', nodeId: 'book' });
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(0);

    expect(await decideCurrent(runId, 'approved', deps, 'approver-7')).toBe('ok');
    expect(await advanceRun(deps, runId)).toBe('succeeded');

    const run = await getRunRecord(db, runId);
    expect(run?.output).toBe('Booked: BOOKING-1001');
    const bookCalls = calls.filter((c) => c.toolId === 'hotel.book');
    expect(bookCalls).toHaveLength(1);
    expect(bookCalls[0].key).toBe(`${runId}:book`);
    expect(bookCalls[0].input).toEqual({ hotelId: 'hotel-001', guest: 'Ashif Ahmed' });

    const decided = await getApprovalForNode(db, runId, 'book');
    expect(decided).toMatchObject({ status: 'approved', decidedBy: 'approver-7' });
  });

  it('hotel-booking: rejection books nothing and succeeds with the fixed message', async () => {
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), deps);

    expect(await advanceRun(deps, runId)).toBe('waiting_approval');
    expect(await decideCurrent(runId, 'rejected', deps)).toBe('ok');
    expect(await advanceRun(deps, runId)).toBe('succeeded');

    const run = await getRunRecord(db, runId);
    expect(run?.output).toBe('Rejected. Nothing was changed.');
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(0);
  });

  it('device-telemetry: normal and alert branches produce golden outputs', async () => {
    const deps = baseDeps();
    const okRun = await startTestRun(templateManifest('device-telemetry'), sampleInput('device-telemetry'), deps);
    expect(await advanceRun(deps, okRun.runId)).toBe('succeeded');
    expect((await getRunRecord(db, okRun.runId))?.output).toBe('Device is operating normally: ok');

    const alertRun = await startTestRun(templateManifest('device-telemetry'), { deviceId: 'pump-001-alert' }, deps);
    expect(await advanceRun(deps, alertRun.runId)).toBe('succeeded');
    expect((await getRunRecord(db, alertRun.runId))?.output)
      .toBe('Alert advice: [simulated] Give short maintenance advice for this device status: alert');
  });
});

describe('durability', () => {
  it('does not repeat a booking whose outcome is unknown', async () => {
    const booked: string[] = [];
    const state = { crashed: false };
    const crashingTools: ToolRuntime = {
      call: async (id, input, ctx) => {
        if (id !== 'hotel.book') return mockTools.call(id, input, ctx);
        booked.push(ctx.idempotencyKey);
        state.crashed = true;
        throw new Error('process died');
      },
    };
    const crashDeps = baseDeps({ tools: crashingTools, db: crashableDb(db, state) });

    const { runId } = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'));
    expect(await advanceRun(baseDeps(), runId)).toBe('waiting_approval');
    expect(await decideCurrent(runId, 'approved')).toBe('ok');

    await expect(advanceRun(crashDeps, runId)).rejects.toThrow('simulated crash');
    expect(booked).toHaveLength(1);

    await expireLease(runId);
    const healthyCalls: RecordedCall[] = [];
    const healthyDeps = baseDeps({ tools: countingTools(healthyCalls) });
    expect(await advanceRun(healthyDeps, runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('outcome_unknown');
    expect(booked).toHaveLength(1);
    expect(healthyCalls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(0);
  });

  it('re-calls a non-consequential tool whose started row survived a crash', async () => {
    const state = { crashed: false };
    let kbAttempts = 0;
    const crashingTools: ToolRuntime = {
      call: async (id, input, ctx) => {
        if (id === 'kb.search') {
          kbAttempts += 1;
          if (kbAttempts === 1) {
            state.crashed = true;
            throw new Error('process died');
          }
        }
        return mockTools.call(id, input, ctx);
      },
    };
    const crashDeps = baseDeps({ tools: crashingTools, db: crashableDb(db, state) });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'));

    await expect(advanceRun(crashDeps, runId)).rejects.toThrow('simulated crash');
    expect(kbAttempts).toBe(1);

    await expireLease(runId);
    const healthyDeps = baseDeps({
      tools: {
        call: async (id, input, ctx) => {
          if (id === 'kb.search') kbAttempts += 1;
          return mockTools.call(id, input, ctx);
        },
      },
    });
    expect(await advanceRun(healthyDeps, runId)).toBe('waiting_approval');
    expect(kbAttempts).toBe(2);
  });

  it('fails the hash check when state was edited between approval and resume', async () => {
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), deps);

    expect(await advanceRun(deps, runId)).toBe('waiting_approval');
    expect(await decideCurrent(runId, 'approved', deps)).toBe('ok');
    await testDb.exec(`UPDATE execution_runs SET state = state || '{"guest":"Mallory"}'::jsonb WHERE id = '${runId}'`);

    expect(await advanceRun(deps, runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('approval_mismatch');
    expect(calls.filter((c) => c.toolId === 'hotel.book')).toHaveLength(0);
  });

  it('two concurrent advances make one tool call per node', async () => {
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'), deps);

    const results = await Promise.all([advanceRun(deps, runId), advanceRun(deps, runId)]);
    expect(results).toContain('waiting_approval');
    expect(calls.filter((c) => c.toolId === 'kb.search')).toHaveLength(1);

    expect(await decideCurrent(runId, 'approved', deps)).toBe('ok');
    expect(await advanceRun(deps, runId)).toBe('succeeded');
    expect(calls.filter((c) => c.toolId === 'ticket.create')).toHaveLength(1);
  });

  it('cancelling during a step stops the next one', async () => {
    let runIdRef = '';
    let cancelOutcome: string | undefined;
    const calls: RecordedCall[] = [];
    const cancellingTools: ToolRuntime = {
      call: async (id, input, ctx) => {
        calls.push({ toolId: id, input: { ...input }, key: ctx.idempotencyKey });
        if (id === 'kb.search') {
          cancelOutcome = await cancelRun(baseDeps(), runIdRef);
          return 'knowledge';
        }
        return mockTools.call(id, input, ctx);
      },
    };
    const deps = baseDeps({ tools: cancellingTools });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'), deps);
    runIdRef = runId;

    expect(await advanceRun(deps, runId)).toBe('cancelled');
    expect(cancelOutcome).toBe('ok');
    const run = await getRunRecord(db, runId);
    expect(run?.status).toBe('cancelled');
    expect(run?.steps).toBe(1);
    expect(calls.filter((c) => c.toolId === 'ticket.create')).toHaveLength(0);
    const events = await listRunEvents(db, runId);
    expect(events.some((e) => e.type === 'step_finished' && e.nodeId === 'search')).toBe(false);
  });
});

describe('failures and limits', () => {
  it('names a missing value and calls no tool', async () => {
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(minimalManifest('Fly to {{city}} tonight'), {}, deps);

    expect(await advanceRun(deps, runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run).toMatchObject({ status: 'failed', errorCode: 'missing_value' });
    const events = await listRunEvents(db, runId);
    expect(events.at(-1)?.detail).toMatchObject({ key: 'city' });
    expect(calls).toEqual([]);
  });

  it('treats {{__proto__}} as a missing value', async () => {
    const { runId } = await startTestRun(minimalManifest('Value: {{__proto__}}'), {});
    expect(await advanceRun(baseDeps(), runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('missing_value');
    const events = await listRunEvents(db, runId);
    expect(events.at(-1)?.detail).toMatchObject({ key: '__proto__' });
  });

  it('retries a retryable tool error twice then succeeds, with two tool_retry events', async () => {
    let attempts = 0;
    const delays: number[] = [];
    const flaky: ToolRuntime = {
      call: async (id, input, ctx) => {
        if (id === 'kb.search') {
          attempts += 1;
          if (attempts <= 2) throw new RetryableToolError('temporary');
        }
        return mockTools.call(id, input, ctx);
      },
    };
    const deps = baseDeps({ tools: flaky, sleep: async (ms) => { delays.push(ms); } });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'), deps);

    expect(await advanceRun(deps, runId)).toBe('waiting_approval');
    expect(attempts).toBe(3);
    expect(delays).toEqual([200, 400]);
    const events = await listRunEvents(db, runId);
    expect(events.filter((e) => e.type === 'tool_retry' && e.nodeId === 'search')).toHaveLength(2);

    expect(await decideCurrent(runId, 'approved', deps)).toBe('ok');
    expect(await advanceRun(deps, runId)).toBe('succeeded');
  });

  it('fails with tool_failed after three retryable failures', async () => {
    let attempts = 0;
    const delays: number[] = [];
    const alwaysFailing: ToolRuntime = {
      call: async (id, input, ctx) => {
        if (id === 'kb.search') {
          attempts += 1;
          throw new RetryableToolError('still down');
        }
        return mockTools.call(id, input, ctx);
      },
    };
    const deps = baseDeps({ tools: alwaysFailing, sleep: async (ms) => { delays.push(ms); } });
    const { runId } = await startTestRun(templateManifest('support-triage'), sampleInput('support-triage'), deps);

    expect(await advanceRun(deps, runId)).toBe('failed');
    expect(attempts).toBe(3);
    expect(delays).toEqual([200, 400]);
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('tool_failed');
  });

  it('fails with step_limit before the step that would exceed it', async () => {
    const manifest = templateManifest('support-triage');
    manifest.limits.maxSteps = 2;
    const calls: RecordedCall[] = [];
    const deps = baseDeps({ tools: countingTools(calls) });
    const { runId } = await startTestRun(manifest, sampleInput('support-triage'), deps);

    expect(await advanceRun(deps, runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('step_limit');
    expect(run?.steps).toBe(2);
    expect(calls.filter((c) => c.toolId === 'ticket.create')).toHaveLength(0);
  });

  it('fails with token_limit when the next model call would exceed the budget', async () => {
    const manifest = templateManifest('device-telemetry');
    manifest.limits.maxTokens = 1;
    const { runId } = await startTestRun(manifest, { deviceId: 'pump-001-alert' });

    expect(await advanceRun(baseDeps(), runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('token_limit');
  });

  it('fails with model_failed when the provider throws', async () => {
    const broken: ModelProvider = {
      id: 'broken-stub',
      complete: async () => {
        throw new Error('provider down');
      },
    };
    const deps = baseDeps({ model: broken });
    const { runId } = await startTestRun(minimalManifest('static prompt, no placeholders'), {}, deps);

    expect(await advanceRun(deps, runId)).toBe('failed');
    const run = await getRunRecord(db, runId);
    expect(run?.errorCode).toBe('model_failed');
  });
});

describe('approvals and cancellation', () => {
  it('decides once: the second decision and a mismatched run are conflicts', async () => {
    const deps = baseDeps();
    const first = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), deps);
    const second = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), deps);
    expect(await advanceRun(deps, first.runId)).toBe('waiting_approval');
    expect(await advanceRun(deps, second.runId)).toBe('waiting_approval');

    const approval = await getApprovalForNode(db, first.runId, 'book');
    if (!approval) throw new Error('approval missing');
    expect(await decideApproval(deps, { runId: first.runId, approvalId: approval.id, userId: 'u1', decision: 'approved' })).toBe('ok');
    expect(await decideApproval(deps, { runId: first.runId, approvalId: approval.id, userId: 'u1', decision: 'approved' })).toBe('conflict');
    expect(await decideApproval(deps, { runId: second.runId, approvalId: approval.id, userId: 'u1', decision: 'approved' })).toBe('conflict');
  });

  it('cannot decide after the run was cancelled; cancelling marks the pending approval cancelled', async () => {
    const deps = baseDeps();
    const { runId } = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), deps);
    expect(await advanceRun(deps, runId)).toBe('waiting_approval');

    expect(await cancelRun(deps, runId)).toBe('ok');
    const approval = await getApprovalForNode(db, runId, 'book');
    expect(approval?.status).toBe('cancelled');
    expect(await decideCurrent(runId, 'approved', deps)).toBe('conflict');
    expect(await cancelRun(deps, runId)).toBe('conflict');
  });

  it('expires an undecided approval: deciding late conflicts and fails the run; advancing also fails it', async () => {
    let nowMs = Date.now();
    const timed = baseDeps({ now: () => new Date(nowMs) });

    const first = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), timed);
    expect(await advanceRun(timed, first.runId)).toBe('waiting_approval');
    nowMs += 25 * 60 * 60 * 1000;
    expect(await decideCurrent(first.runId, 'approved', timed)).toBe('conflict');
    const firstRun = await getRunRecord(db, first.runId);
    expect(firstRun).toMatchObject({ status: 'failed', errorCode: 'approval_expired' });
    expect((await getApprovalForNode(db, first.runId, 'book'))?.status).toBe('expired');

    nowMs = Date.now();
    const second = await startTestRun(templateManifest('hotel-booking'), sampleInput('hotel-booking'), timed);
    expect(await advanceRun(timed, second.runId)).toBe('waiting_approval');
    nowMs += 25 * 60 * 60 * 1000;
    expect(await advanceRun(timed, second.runId)).toBe('failed');
    const secondRun = await getRunRecord(db, second.runId);
    expect(secondRun).toMatchObject({ status: 'failed', errorCode: 'approval_expired' });

    const settled: RunStatus[] = ['succeeded', 'failed', 'cancelled'];
    expect(settled).toContain(await advanceRun(timed, first.runId));
  });
});
