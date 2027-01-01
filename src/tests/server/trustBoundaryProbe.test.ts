// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { createAgent } from '../../../server/agents/repository';
import {
  evaluateAlerts, getRunTrace, listAlerts, type ObservabilityOutcome,
} from '../../../server/agents/observability';
import { OutboundUrlError, validateOutboundUrl } from '../../../server/agents/outboundUrl';
import {
  buildAgentCard, parseA2AMessageSend,
} from '../../../server/agents/a2aPilot';
import {
  executionRuns, runEvents, runToolCalls,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, seedRunProfilePin, type AgentTestDb } from '../helpers/agentDb';

/**
 * A7 formal probe (Plan 12): trust-boundary controls as executable
 * assertions — the SSRF-hardened outbound URL validator (scheme,
 * credentials, encoded-IP, IPv6, DNS-name shape), the derived OTLP
 * trace payload (stable ids, span tree, status mapping), and alert
 * rule firing/dedup on synthetic incidents. Live OTLP delivery and
 * alert routing stay external; what is probed here is the derivation
 * and evaluation core they would consume.
 */

function ok<T>(outcome: ObservabilityOutcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`no template ${id}`);
  return structuredClone(found.manifest);
}

const OWNER = 'supabase:owner-1';
const OTHER = 'supabase:owner-2';
const NOW = new Date('2026-12-31T12:00:00.000Z');
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const deps = { now: () => NOW };

let testDb: AgentTestDb;

beforeEach(async () => {
  testDb = await createAgentTestDb();
});

afterEach(async () => {
  await testDb.close();
});

async function createAgentRow() {
  const outcome = await createAgent(testDb.db, OWNER, template('support-triage'));
  if (outcome.kind !== 'ok') throw new Error('agent create failed');
  return outcome.value;
}

let runCounter = 0;
async function seedRun(
  agent: { id: string; workspaceId: string },
  overrides: Partial<typeof executionRuns.$inferInsert> = {},
) {
  runCounter += 1;
  const id = overrides.id ?? `run-${runCounter}`;
  const pin = await seedRunProfilePin(testDb.db, agent.id, agent.workspaceId);
  await testDb.db.insert(executionRuns).values({
    id,
    workspaceId: agent.workspaceId,
    agentId: agent.id,
    version: 1,
    manifest: template('support-triage'),
    mode: 'simulation',
    status: 'succeeded',
    tokensUsed: 10,
    steps: 1,
    startedBy: OWNER,
    startedAt: at(-30 * 60 * 1000),
    finishedAt: at(-30 * 60 * 1000 + 1000),
    profileVersionId: pin.profileVersionId,
    manifestDigest: pin.manifestDigest,
    ...overrides,
  });
  return id;
}

describe('outbound URL validator (SSRF boundary)', () => {
  const blocked: Array<[string, string, string]> = [
    ['http scheme', 'http://api.example.com/', 'scheme'],
    ['embedded credentials', 'https://user:pass@api.example.com/', 'credentials'],
    ['fragment', 'https://api.example.com/#section', 'fragment'],
    ['mock TLD without allowance', 'https://provider.invalid/', 'host'],
    ['trailing-dot hostname', 'https://api.example.com./', 'host'],
    ['localhost', 'https://localhost/admin', 'host'],
    ['localhost subdomain', 'https://app.localhost/', 'host'],
    ['single-label intranet name', 'https://intranet/', 'host'],
    // Node's URL parser itself rejects zone IDs, so this surfaces as
    // invalid-url before the validator's own '%' host check (defense in
    // depth for parsers that accept them).
    ['zone identifier', 'https://[fe80::1%25eth0]/', 'invalid-url'],
    ['decimal-encoded loopback', 'https://2130706433/', 'ip'],
    ['octal loopback', 'https://0177.0.0.1/', 'ip'],
    ['hex loopback', 'https://0x7f000001/', 'ip'],
    ['RFC1918 10/8', 'https://10.1.2.3/', 'ip'],
    ['RFC1918 172.16/12', 'https://172.16.0.5/', 'ip'],
    ['RFC1918 192.168/16', 'https://192.168.1.1/', 'ip'],
    ['link-local metadata address', 'https://169.254.169.254/latest/meta-data/', 'ip'],
    ['unspecified 0.0.0.0', 'https://0.0.0.0/', 'ip'],
    ['IPv6 loopback', 'https://[::1]/', 'ip'],
    ['IPv6 link-local', 'https://[fe80::1]/', 'ip'],
    ['IPv4-mapped IPv6 loopback', 'https://[::ffff:127.0.0.1]/', 'ip'],
    ['IPv4-mapped hex loopback', 'https://[::ffff:7f00:1]/', 'ip'],
  ];

  it.each(blocked)('rejects %s with the right code', (_label, url, code) => {
    let caught: unknown = null;
    try {
      validateOutboundUrl(url);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(OutboundUrlError);
    expect((caught as OutboundUrlError).code).toBe(code);
  });

  it('accepts ordinary public https endpoints', () => {
    expect(validateOutboundUrl('https://api.example.com/v1/chat').hostname).toBe('api.example.com');
    expect(validateOutboundUrl('https://8.8.8.8/dns').hostname).toBe('8.8.8.8');
    expect(validateOutboundUrl('https://[2606:4700:4700::1111]/').hostname).toBe('[2606:4700:4700::1111]');
  });

  it('admits the mock TLD only under the explicit test allowance', () => {
    expect(() => validateOutboundUrl('https://provider.invalid/')).toThrow(OutboundUrlError);
    const url = validateOutboundUrl('https://provider.invalid/', {
      allowMockHost: (candidate) => candidate.hostname.endsWith('.invalid'),
    });
    expect(url.hostname).toBe('provider.invalid');
  });

  it('rejects unparseable input as invalid-url', () => {
    expect(() => validateOutboundUrl('not a url')).toThrow(
      expect.objectContaining({ code: 'invalid-url' }),
    );
  });
});

describe('OTLP trace derivation', () => {
  it('derives a stable span tree with run status mapping', async () => {
    const agent = await createAgentRow();
    const runId = await seedRun(agent, { id: 'run-trace-1', status: 'succeeded' });
    await testDb.db.insert(runEvents).values({
      runId,
      seq: 1,
      type: 'step_started',
      nodeId: 'triage',
      detail: {},
      at: at(-30 * 60 * 1000 + 100),
    });
    await testDb.db.insert(runToolCalls).values({
      idempotencyKey: 'run-trace-1:tool-1',
      runId,
      nodeId: 'triage',
      toolId: 'web_search',
      status: 'succeeded',
      inputHash: 'h'.repeat(64),
      createdAt: at(-30 * 60 * 1000 + 200),
    });

    const payload = ok(await getRunTrace(testDb.db, OWNER, agent.id, runId));
    expect(payload.run).toMatchObject({ id: runId, agentId: agent.id, status: 'succeeded' });
    const spans = payload.resourceSpans.flatMap((entry) =>
      entry.scopeSpans.flatMap((scope) => scope.spans));
    const root = spans.find((span) => span.name === 'agent.run');
    expect(root).toBeDefined();
    expect(root?.status.code).toBe(1);
    expect(spans.some((span) => span.name.includes('web_search'))).toBe(true);
    // Trace ids are derived deterministically from the run id.
    const again = ok(await getRunTrace(testDb.db, OWNER, agent.id, runId));
    expect(again.resourceSpans[0].scopeSpans[0].spans[0].traceId)
      .toBe(payload.resourceSpans[0].scopeSpans[0].spans[0].traceId);
    expect(root?.traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('maps failed runs to error status with the run error code', async () => {
    const agent = await createAgentRow();
    const runId = await seedRun(agent, { id: 'run-trace-fail', status: 'failed', errorCode: 'tool_failed' });
    const payload = ok(await getRunTrace(testDb.db, OWNER, agent.id, runId));
    const root = payload.resourceSpans.flatMap((s) => s.scopeSpans.flatMap((x) => x.spans))
      .find((span) => span.name === 'agent.run');
    expect(root?.status).toMatchObject({ code: 2, message: 'tool_failed' });
  });

  it('answers missing for cross-tenant and unknown runs', async () => {
    const agent = await createAgentRow();
    const runId = await seedRun(agent, { id: 'run-trace-x' });
    expect((await getRunTrace(testDb.db, OTHER, agent.id, runId)).kind).toBe('missing');
    expect((await getRunTrace(testDb.db, OWNER, agent.id, 'no-such-run')).kind).toBe('missing');
  });
});

describe('alert evaluation core', () => {
  it('fires once on a failure-heavy window and dedups re-evaluation', async () => {
    const agent = await createAgentRow();
    for (let i = 0; i < 4; i++) await seedRun(agent, { status: 'failed' });
    await seedRun(agent, { status: 'succeeded' });
    const evaluated = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    expect(evaluated.rules.find((r) => r.ruleId === 'run_error_rate_high')?.firing).toBe(true);
    expect(evaluated.created).toHaveLength(1);
    const again = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    expect(again.created).toHaveLength(0);
    expect(ok(await listAlerts(testDb.db, OWNER, agent.id))).toHaveLength(1);
  });

  it('stays silent on a healthy window', async () => {
    const agent = await createAgentRow();
    await seedRun(agent, { status: 'succeeded' });
    await seedRun(agent, { status: 'succeeded' });
    const evaluated = ok(await evaluateAlerts(testDb.db, OWNER, agent.id, deps));
    expect(evaluated.created).toHaveLength(0);
    expect(ok(await listAlerts(testDb.db, OWNER, agent.id))).toHaveLength(0);
  });

  it('answers missing for a cross-tenant evaluation', async () => {
    const agent = await createAgentRow();
    expect((await evaluateAlerts(testDb.db, OTHER, agent.id, deps)).kind).toBe('missing');
  });
});

describe('A2A pilot boundary (D16)', () => {
  it('agent card carries no draft, config, grant, or secret-shaped fields', () => {
    const card = buildAgentCard({
      agentId: 'agent-1', name: 'Support triage', latestVersion: 3,
      manifest: template('support-triage'),
    });
    const serialized = JSON.stringify(card);
    expect(serialized).not.toMatch(/secret|token|password|credential|sealed|api[_-]?key/i);
    expect(Object.keys(card).sort()).toEqual([
      'capabilities', 'defaultInputModes', 'defaultOutputModes', 'description',
      'name', 'protocolVersion', 'skills', 'supportsAuthenticatedExtendedCard', 'url', 'version',
    ]);
    for (const skill of card.skills) {
      expect(Object.keys(skill).sort()).toEqual(['description', 'id', 'name']);
    }
  });

  it('message parsing caps parts, sizes, and rejects non-text payloads', () => {
    const send = (parts: unknown[], metadata?: Record<string, unknown>) => parseA2AMessageSend({
      jsonrpc: '2.0', id: 1, method: 'message/send',
      params: { message: { parts }, ...(metadata ? { metadata } : {}) },
    });
    expect(send(Array.from({ length: 9 }, () => ({ kind: 'text', text: 'hi' }))).kind).toBe('invalid');
    expect(send([{ kind: 'text', text: 'a'.repeat(4001) }]).kind).toBe('invalid');
    expect(send([{ kind: 'text', text: 'ok' }, { kind: 'data', data: { secret: 'x' } }]).kind).toBe('invalid');
    expect(send([{ kind: 'text', text: '   ' }]).kind).toBe('invalid');
    expect(send([{ kind: 'text', text: 'ok' }], { traceparent: 'not a trace id!' }).kind).toBe('invalid');
    const good = send(
      [{ kind: 'text', text: 'hello' }, { kind: 'text', text: 'world' }],
      { traceparent: '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01' },
    );
    expect(good.kind).toBe('ok');
    if (good.kind === 'ok') {
      expect(good.value.text).toBe('hello\nworld');
      expect(good.value.traceparent).toBe('00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01');
    }
  });
});
