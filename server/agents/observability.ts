// Observability and governance service (WS-10 mock core): trace
// derivation, RED/USE metrics, threshold alerts, audit view, retention
// purge, agent export, and operational erasure — all computed from the
// ledgers Plans 01–08 already write. No telemetry pipeline, no
// collector; see docs/architecture/observability-decision.md and
// docs/operations/observability.md.

import { createHash } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { AgentDb } from './db';
import {
  agents, approvals, executionRuns, memberships, runEvents, runToolCalls,
  type Role,
} from '../db/agentSchema';

export type ObservabilityOutcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'missing' }
  | { kind: 'forbidden' }
  | { kind: 'conflict'; reason: string }
  | { kind: 'invalid'; issues: string[] };

export interface ObservabilityDeps {
  now?: () => Date;
}

type Tx = Parameters<Parameters<AgentDb['transaction']>[0]>[0];

interface ObservabilityAccess {
  workspaceId: string;
  role: Role;
}

/** Agent access through membership, mirroring sibling services (private there). */
async function findAccess(
  db: AgentDb | Tx, userId: string, agentId: string,
): Promise<ObservabilityAccess | null> {
  const [row] = await db
    .select({
      workspaceId: agents.workspaceId,
      role: memberships.role,
    })
    .from(agents)
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, agents.workspaceId), eq(memberships.userId, userId)),
    )
    .where(and(eq(agents.id, agentId), isNull(agents.archivedAt)))
    .limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Redaction (PRIVACY gate): trace/export payloads never carry secrets.
// ---------------------------------------------------------------------------

const SECRET_KEY_PATTERN = /secret|token|password|passwd|api[_-]?key|authorization|cookie|credential/i;
const SECRET_VALUE_PATTERN = /^(sk-|sb_|eyJ|Bearer\s|ghp_|github_pat_|xox[baprs]-)/;

function redactValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    return SECRET_VALUE_PATTERN.test(value) ? '[redacted]' : value;
  }
  if (Array.isArray(value)) {
    if (depth >= 3) return '[redacted]';
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    if (depth >= 3) return '[redacted]';
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY_PATTERN.test(key) ? '[redacted]' : redactValue(entry, depth + 1);
    }
    return out;
  }
  return value;
}

/** Deep-redacted copy of a detail payload; safe to serialize anywhere. */
export function redactDetail(detail: Record<string, unknown>): Record<string, unknown> {
  return redactValue(detail, 0) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Trace derivation: run ledger → OTLP/JSON-shaped payload.
// ---------------------------------------------------------------------------

export interface OtlpAttributeValue {
  stringValue?: string;
  intValue?: string;
  boolValue?: boolean;
}

export interface OtlpAttribute {
  key: string;
  value: OtlpAttributeValue;
}

export interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: OtlpAttribute[];
  status: { code: number; message?: string };
}

export interface OtlpTracePayload {
  resourceSpans: Array<{
    resource: { attributes: OtlpAttribute[] };
    scopeSpans: Array<{
      scope: { name: string; version: string };
      spans: OtlpSpan[];
    }>;
  }>;
  run: {
    id: string;
    agentId: string;
    status: string;
    mode: string;
    startedAt: string;
    finishedAt: string | null;
  };
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function traceIdFor(runId: string): string {
  return sha256Hex(`trace:${runId}`).slice(0, 32);
}

function spanIdFor(seed: string): string {
  return sha256Hex(`span:${seed}`).slice(0, 16);
}

function toNano(date: Date): string {
  return (BigInt(date.getTime()) * 1_000_000n).toString();
}

function stringAttr(key: string, value: string): OtlpAttribute {
  return { key, value: { stringValue: value } };
}

function intAttr(key: string, value: number): OtlpAttribute {
  return { key, value: { intValue: String(Math.trunc(value)) } };
}

function scalarAttrs(prefix: string, record: Record<string, unknown>): OtlpAttribute[] {
  const attributes: OtlpAttribute[] = [];
  for (const [key, value] of Object.entries(record)) {
    const attributeKey = `${prefix}.${key}`;
    if (typeof value === 'string') attributes.push(stringAttr(attributeKey, value.slice(0, 512)));
    else if (typeof value === 'number' && Number.isFinite(value)) attributes.push(intAttr(attributeKey, value));
    else if (typeof value === 'boolean') attributes.push({ key: attributeKey, value: { boolValue: value } });
    else if (value !== null && value !== undefined) {
      attributes.push(stringAttr(attributeKey, JSON.stringify(value).slice(0, 512)));
    }
  }
  return attributes;
}

export async function getRunTrace(
  db: AgentDb, userId: string, agentId: string, runId: string,
): Promise<ObservabilityOutcome<OtlpTracePayload>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const [run] = await db.select().from(executionRuns)
    .where(and(eq(executionRuns.id, runId), eq(executionRuns.agentId, agentId)))
    .limit(1);
  if (!run) return { kind: 'missing' };

  const [events, toolCalls, approvalRows] = await Promise.all([
    db.select().from(runEvents).where(eq(runEvents.runId, runId)).orderBy(asc(runEvents.seq)),
    db.select().from(runToolCalls).where(eq(runToolCalls.runId, runId)).orderBy(asc(runToolCalls.createdAt)),
    db.select().from(approvals).where(eq(approvals.runId, runId)).orderBy(asc(approvals.createdAt)),
  ]);

  const rootEnd = run.finishedAt
    ?? events.at(-1)?.at
    ?? run.startedAt;
  const traceId = traceIdFor(runId);
  const rootSpanId = spanIdFor(`${runId}:root`);

  const rootStatus = run.status === 'succeeded'
    ? { code: 1 }
    : run.status === 'failed' || run.status === 'cancelled'
      ? { code: 2, message: run.errorCode ?? run.status }
      : { code: 0 };

  const spans: OtlpSpan[] = [];
  spans.push({
    traceId,
    spanId: rootSpanId,
    name: 'agent.run',
    startTimeUnixNano: toNano(run.startedAt),
    endTimeUnixNano: toNano(rootEnd.getTime() < run.startedAt.getTime() ? run.startedAt : rootEnd),
    attributes: [
      stringAttr('agent.id', run.agentId),
      stringAttr('run.id', run.id),
      stringAttr('run.status', run.status),
      stringAttr('run.mode', run.mode),
      ...(run.version !== null ? [intAttr('agent.version', run.version)] : []),
      intAttr('run.tokens_used', run.tokensUsed),
      intAttr('run.steps', run.steps),
      ...(run.errorCode ? [stringAttr('run.error_code', run.errorCode)] : []),
      ...(run.profileVersionId ? [stringAttr('run.profile_version_id', run.profileVersionId)] : []),
      ...(run.manifestDigest ? [stringAttr('run.manifest_digest', run.manifestDigest)] : []),
    ],
    status: rootStatus,
  });

  events.forEach((event, index) => {
    const nextAt = events[index + 1]?.at ?? rootEnd;
    const end = nextAt.getTime() < event.at.getTime() ? event.at : nextAt;
    const detail = redactDetail(event.detail);
    const failedFinish = event.type === 'run_finished' && detail['status'] === 'failed';
    spans.push({
      traceId,
      spanId: spanIdFor(`${runId}:event:${event.seq}`),
      parentSpanId: rootSpanId,
      name: `event.${event.type}`,
      startTimeUnixNano: toNano(event.at),
      endTimeUnixNano: toNano(end),
      attributes: [
        intAttr('event.seq', event.seq),
        stringAttr('event.type', event.type),
        ...(event.nodeId ? [stringAttr('event.node_id', event.nodeId)] : []),
        ...scalarAttrs('event.detail', detail),
      ],
      status: failedFinish ? { code: 2 } : { code: 0 },
    });
  });

  for (const tool of toolCalls) {
    const end = tool.updatedAt.getTime() < tool.createdAt.getTime() ? tool.createdAt : tool.updatedAt;
    spans.push({
      traceId,
      spanId: spanIdFor(`${runId}:tool:${tool.idempotencyKey}`),
      parentSpanId: rootSpanId,
      name: `tool.${tool.toolId}`,
      startTimeUnixNano: toNano(tool.createdAt),
      endTimeUnixNano: toNano(end),
      attributes: [
        stringAttr('tool.id', tool.toolId),
        stringAttr('tool.node_id', tool.nodeId),
        stringAttr('tool.status', tool.status),
        stringAttr('tool.input_hash', tool.inputHash),
      ],
      status: tool.status === 'failed' ? { code: 2 } : tool.status === 'succeeded' ? { code: 1 } : { code: 0 },
    });
  }

  for (const approval of approvalRows) {
    const end = approval.decidedAt ?? rootEnd;
    spans.push({
      traceId,
      spanId: spanIdFor(`${runId}:approval:${approval.id}`),
      parentSpanId: rootSpanId,
      name: 'agent.approval',
      startTimeUnixNano: toNano(approval.createdAt),
      endTimeUnixNano: toNano(end.getTime() < approval.createdAt.getTime() ? approval.createdAt : end),
      attributes: [
        stringAttr('approval.id', approval.id),
        stringAttr('approval.node_id', approval.nodeId),
        stringAttr('approval.status', approval.status),
      ],
      status: approval.status === 'approved'
        ? { code: 1 }
        : approval.status === 'pending'
          ? { code: 0 }
          : { code: 2 },
    });
  }

  spans.sort((a, b) => (a.startTimeUnixNano < b.startTimeUnixNano ? -1 : a.startTimeUnixNano > b.startTimeUnixNano ? 1 : 0));

  return {
    kind: 'ok',
    value: {
      resourceSpans: [{
        resource: {
          attributes: [
            stringAttr('service.name', 'catalystlab-agents'),
            stringAttr('agent.id', run.agentId),
            stringAttr('deployment.environment', 'simulation'),
          ],
        },
        scopeSpans: [{
          scope: { name: 'catalystlab.observability', version: '1' },
          spans,
        }],
      }],
      run: {
        id: run.id,
        agentId: run.agentId,
        status: run.status,
        mode: run.mode,
        startedAt: run.startedAt.toISOString(),
        finishedAt: run.finishedAt?.toISOString() ?? null,
      },
    },
  };
}
