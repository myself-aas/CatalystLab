// Observability and governance service (WS-10 mock core): trace
// derivation, RED/USE metrics, threshold alerts, audit view, retention
// purge, agent export, and operational erasure — all computed from the
// ledgers Plans 01–08 already write. No telemetry pipeline, no
// collector; see docs/architecture/observability-decision.md and
// docs/operations/observability.md.

import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, isNull } from 'drizzle-orm';
import type { AgentDb } from './db';
import {
  agents, alertOccurrences, approvals, auditEvents,
  deploymentJobs, evaluationRuns, executionRuns, memberships, runEvents,
  runToolCalls,
  type AlertOccurrenceState, type AlertSeverity, type Role,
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

// ---------------------------------------------------------------------------
// Metrics computation: windowed RED + saturation proxies, computed on read
// from ledger rows. Nothing here estimates — empty windows report sampled 0.
// ---------------------------------------------------------------------------

const TERMINAL_RUN_STATUSES = ['succeeded', 'failed', 'cancelled'] as const;

export interface AgentMetrics {
  generatedAt: string;
  windowHours: number;
  runs: {
    started: number;
    sampled: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    errorRate: number;
    byStatus: Record<string, number>;
  };
  durationMs: {
    sampledFinished: number;
    p50: number | null;
    p95: number | null;
  };
  tools: {
    calls: number;
    failed: number;
    failureRate: number;
  };
  tokens: {
    total: number;
    perFinishedRun: number | null;
  };
  saturation: {
    queued: number;
    running: number;
    waitingApproval: number;
    stuck: number;
    queuedStale: number;
    oldestApprovalWaitMs: number | null;
  };
  deployments: {
    jobs: number;
    byState: Record<string, number>;
    failed: number;
    successRate: number | null;
  };
  evaluations: {
    runs: number;
    completed: number;
    latestPassRate: number | null;
  };
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index] ?? null;
}

function roundRate(value: number): number {
  return Math.round(value * 10000) / 10000;
}

interface MetricsInputs {
  windowRuns: Array<typeof executionRuns.$inferSelect>;
  allRuns: Array<typeof executionRuns.$inferSelect>;
  toolRows: Array<{ status: string }>;
  deploymentRows: Array<{ state: string }>;
  evaluationRows: Array<typeof evaluationRuns.$inferSelect>;
  now: Date;
}

function computeMetrics(inputs: MetricsInputs, windowHours: number): AgentMetrics {
  const { windowRuns, allRuns, toolRows, deploymentRows, evaluationRows, now } = inputs;
  const byStatus: Record<string, number> = {};
  let succeeded = 0;
  let failed = 0;
  let cancelled = 0;
  for (const run of windowRuns) {
    byStatus[run.status] = (byStatus[run.status] ?? 0) + 1;
    if (run.status === 'succeeded') succeeded += 1;
    else if (run.status === 'failed') failed += 1;
    else if (run.status === 'cancelled') cancelled += 1;
  }
  const sampled = windowRuns.filter((r) => (TERMINAL_RUN_STATUSES as readonly string[]).includes(r.status)).length;

  const durations = windowRuns
    .filter((r) => r.finishedAt !== null)
    .map((r) => r.finishedAt!.getTime() - r.startedAt.getTime())
    .filter((ms) => ms >= 0)
    .sort((a, b) => a - b);

  const toolFailed = toolRows.filter((t) => t.status === 'failed').length;

  const oneHourAgo = now.getTime() - HOUR_MS;
  let stuck = 0;
  let queuedStale = 0;
  let oldestApprovalWaitMs: number | null = null;
  for (const run of allRuns) {
    if (run.status === 'running' && run.leaseUntil !== null && run.leaseUntil.getTime() < now.getTime()) {
      stuck += 1;
    }
    if (run.status === 'queued' && run.startedAt.getTime() < oneHourAgo) queuedStale += 1;
    if (run.status === 'waiting_approval') {
      const wait = now.getTime() - run.startedAt.getTime();
      if (oldestApprovalWaitMs === null || wait > oldestApprovalWaitMs) oldestApprovalWaitMs = wait;
    }
  }

  const deploymentByState: Record<string, number> = {};
  let deploymentFailed = 0;
  let deploymentActive = 0;
  for (const job of deploymentRows) {
    deploymentByState[job.state] = (deploymentByState[job.state] ?? 0) + 1;
    if (job.state === 'failed') deploymentFailed += 1;
    if (job.state === 'active') deploymentActive += 1;
  }
  const deploymentTerminal = deploymentActive + deploymentFailed;

  const completedEvaluations = evaluationRows.filter((r) => r.status === 'completed');
  const latestEvaluation = [...completedEvaluations].sort(
    (a, b) => (b.completedAt?.getTime() ?? b.createdAt.getTime()) - (a.completedAt?.getTime() ?? a.createdAt.getTime()),
  )[0];

  const windowTokens = windowRuns.reduce((sum, r) => sum + r.tokensUsed, 0);

  return {
    generatedAt: now.toISOString(),
    windowHours,
    runs: {
      started: windowRuns.length,
      sampled,
      succeeded,
      failed,
      cancelled,
      errorRate: sampled > 0 ? roundRate((failed + cancelled) / sampled) : 0,
      byStatus,
    },
    durationMs: {
      sampledFinished: durations.length,
      p50: percentile(durations, 50),
      p95: percentile(durations, 95),
    },
    tools: {
      calls: toolRows.length,
      failed: toolFailed,
      failureRate: toolRows.length > 0 ? roundRate(toolFailed / toolRows.length) : 0,
    },
    tokens: {
      total: windowTokens,
      perFinishedRun: sampled > 0 ? Math.round(windowTokens / sampled) : null,
    },
    saturation: {
      queued: allRuns.filter((r) => r.status === 'queued').length,
      running: allRuns.filter((r) => r.status === 'running').length,
      waitingApproval: allRuns.filter((r) => r.status === 'waiting_approval').length,
      stuck,
      queuedStale,
      oldestApprovalWaitMs,
    },
    deployments: {
      jobs: deploymentRows.length,
      byState: deploymentByState,
      failed: deploymentFailed,
      successRate: deploymentTerminal > 0 ? roundRate(deploymentActive / deploymentTerminal) : null,
    },
    evaluations: {
      runs: evaluationRows.length,
      completed: completedEvaluations.length,
      latestPassRate: latestEvaluation ? Number(latestEvaluation.passRate) : null,
    },
  };
}

const HOUR_MS = 60 * 60 * 1000;

async function loadMetricsInputs(
  db: AgentDb, agentId: string, windowHours: number, now: Date,
): Promise<MetricsInputs> {
  const windowStart = new Date(now.getTime() - windowHours * HOUR_MS);
  const [windowRuns, allRuns, toolRows, deploymentRows, evaluationRows] = await Promise.all([
    db.select().from(executionRuns).where(
      and(eq(executionRuns.agentId, agentId), gte(executionRuns.startedAt, windowStart)),
    ),
    db.select().from(executionRuns).where(eq(executionRuns.agentId, agentId)),
    db.select({ status: runToolCalls.status }).from(runToolCalls)
      .innerJoin(executionRuns, eq(runToolCalls.runId, executionRuns.id))
      .where(and(eq(executionRuns.agentId, agentId), gte(runToolCalls.createdAt, windowStart))),
    db.select({ state: deploymentJobs.state }).from(deploymentJobs)
      .where(and(eq(deploymentJobs.agentId, agentId), gte(deploymentJobs.createdAt, windowStart))),
    db.select().from(evaluationRuns).where(eq(evaluationRuns.agentId, agentId)),
  ]);
  return { windowRuns, allRuns, toolRows, deploymentRows, evaluationRows, now };
}

export async function getAgentMetrics(
  db: AgentDb, userId: string, agentId: string,
  deps?: ObservabilityDeps & { windowHours?: number },
): Promise<ObservabilityOutcome<AgentMetrics>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const now = (deps?.now ?? (() => new Date()))();
  const windowHours = Math.min(720, Math.max(1, Math.trunc(deps?.windowHours ?? 24) || 24));
  const inputs = await loadMetricsInputs(db, agentId, windowHours, now);
  return { kind: 'ok', value: computeMetrics(inputs, windowHours) };
}

// ---------------------------------------------------------------------------
// Alerts: six threshold rules evaluated over the metrics inputs; firing
// rules persist an occurrence (migration 013) carrying the evidence values.
// ---------------------------------------------------------------------------

export const OBSERVABILITY_RULES = [
  {
    id: 'run_error_rate_high',
    severity: 'critical' as AlertSeverity,
    description: 'Error rate above 25% with at least 4 sampled terminal runs in the window.',
    threshold: 0.25,
    fires: (m: AgentMetrics) => m.runs.sampled >= 4 && m.runs.errorRate > 0.25,
    value: (m: AgentMetrics) => m.runs.errorRate,
    evidence: (m: AgentMetrics) => ({ errorRate: m.runs.errorRate, sampled: m.runs.sampled }),
  },
  {
    id: 'run_duration_p95_high',
    severity: 'warning' as AlertSeverity,
    description: 'p95 finished-run duration above 30s with at least 3 finished runs.',
    threshold: 30000,
    fires: (m: AgentMetrics) => m.durationMs.sampledFinished >= 3 && (m.durationMs.p95 ?? 0) > 30000,
    value: (m: AgentMetrics) => m.durationMs.p95 ?? 0,
    evidence: (m: AgentMetrics) => ({ p95Ms: m.durationMs.p95, sampledFinished: m.durationMs.sampledFinished }),
  },
  {
    id: 'runs_stuck',
    severity: 'critical' as AlertSeverity,
    description: 'Any running run past its lease, or any queued run older than 1h.',
    threshold: 0,
    fires: (m: AgentMetrics) => m.saturation.stuck > 0 || m.saturation.queuedStale > 0,
    value: (m: AgentMetrics) => m.saturation.stuck + m.saturation.queuedStale,
    evidence: (m: AgentMetrics) => ({ stuck: m.saturation.stuck, queuedStale: m.saturation.queuedStale }),
  },
  {
    id: 'approvals_stale',
    severity: 'warning' as AlertSeverity,
    description: 'Any run waiting on approval for more than 1h.',
    threshold: HOUR_MS,
    fires: (m: AgentMetrics) => (m.saturation.oldestApprovalWaitMs ?? 0) > HOUR_MS,
    value: (m: AgentMetrics) => m.saturation.oldestApprovalWaitMs ?? 0,
    evidence: (m: AgentMetrics) => ({ oldestApprovalWaitMs: m.saturation.oldestApprovalWaitMs }),
  },
  {
    id: 'tool_failure_rate_high',
    severity: 'warning' as AlertSeverity,
    description: 'Tool failure rate above 30% with at least 5 tool calls in the window.',
    threshold: 0.3,
    fires: (m: AgentMetrics) => m.tools.calls >= 5 && m.tools.failureRate > 0.3,
    value: (m: AgentMetrics) => m.tools.failureRate,
    evidence: (m: AgentMetrics) => ({ failureRate: m.tools.failureRate, calls: m.tools.calls }),
  },
  {
    id: 'deployment_failures',
    severity: 'critical' as AlertSeverity,
    description: 'At least 2 failed deployment jobs in the window.',
    threshold: 2,
    fires: (m: AgentMetrics) => m.deployments.failed >= 2,
    value: (m: AgentMetrics) => m.deployments.failed,
    evidence: (m: AgentMetrics) => ({ failed: m.deployments.failed, jobs: m.deployments.jobs }),
  },
] as const;

export type ObservabilityRuleId = (typeof OBSERVABILITY_RULES)[number]['id'];

export interface AlertOccurrenceView {
  id: string;
  ruleId: string;
  severity: AlertSeverity;
  state: AlertOccurrenceState;
  value: number;
  threshold: number;
  evidence: Record<string, unknown>;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toOccurrenceView(row: typeof alertOccurrences.$inferSelect): AlertOccurrenceView {
  return {
    id: row.id,
    ruleId: row.ruleId,
    severity: row.severity,
    state: row.state,
    value: Number(row.value),
    threshold: Number(row.threshold),
    evidence: row.evidence,
    acknowledgedBy: row.acknowledgedBy,
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface AlertEvaluation {
  evaluatedAt: string;
  rules: Array<{ ruleId: string; severity: AlertSeverity; firing: boolean; value: number; threshold: number }>;
  created: AlertOccurrenceView[];
  resolved: AlertOccurrenceView[];
}

async function writeAudit(
  tx: Tx, workspaceId: string, actorId: string, actorRole: Role,
  action: string, targetType: string, targetId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType,
    targetId,
    detail: { ...detail, actorRole },
  });
}

export async function evaluateAlerts(
  db: AgentDb, userId: string, agentId: string,
  deps?: ObservabilityDeps & { windowHours?: number },
): Promise<ObservabilityOutcome<AlertEvaluation>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  const nowFn = deps?.now ?? (() => new Date());
  const now = nowFn();
  const windowHours = Math.min(720, Math.max(1, Math.trunc(deps?.windowHours ?? 24) || 24));
  const inputs = await loadMetricsInputs(db, agentId, windowHours, now);
  const metrics = computeMetrics(inputs, windowHours);

  return db.transaction(async (tx) => {
    const fireAccess = await findAccess(tx, userId, agentId);
    if (!fireAccess || fireAccess.role === 'viewer') {
      return { kind: 'missing' as const };
    }
    const open = await tx.select().from(alertOccurrences)
      .where(and(eq(alertOccurrences.agentId, agentId), eq(alertOccurrences.state, 'firing')));
    const acknowledged = await tx.select().from(alertOccurrences)
      .where(and(eq(alertOccurrences.agentId, agentId), eq(alertOccurrences.state, 'acknowledged')));
    const openByRule = new Map<string, typeof alertOccurrences.$inferSelect>();
    for (const row of [...open, ...acknowledged]) openByRule.set(row.ruleId, row);

    const created: AlertOccurrenceView[] = [];
    const resolved: AlertOccurrenceView[] = [];
    const ruleResults: AlertEvaluation['rules'] = [];

    for (const rule of OBSERVABILITY_RULES) {
      const firing = rule.fires(metrics);
      const value = rule.value(metrics);
      ruleResults.push({ ruleId: rule.id, severity: rule.severity, firing, value, threshold: rule.threshold });
      const existing = openByRule.get(rule.id);
      if (firing && !existing) {
        const [row] = await tx.insert(alertOccurrences).values({
          id: randomUUID(),
          workspaceId: access.workspaceId,
          agentId,
          ruleId: rule.id,
          severity: rule.severity,
          state: 'firing',
          evidence: rule.evidence(metrics),
          value: String(value),
          threshold: String(rule.threshold),
        }).returning();
        if (row) created.push(toOccurrenceView(row));
      } else if (!firing && existing) {
        const [row] = await tx.update(alertOccurrences)
          .set({ state: 'resolved', resolvedAt: now, updatedAt: now })
          .where(eq(alertOccurrences.id, existing.id))
          .returning();
        if (row) resolved.push(toOccurrenceView(row));
      }
    }

    if (created.length > 0 || resolved.length > 0) {
      await writeAudit(tx, access.workspaceId, userId, access.role, 'observability.alerts_evaluated', 'agent', agentId, {
        created: created.map((c) => c.ruleId),
        resolved: resolved.map((r) => r.ruleId),
      });
    }
    return {
      kind: 'ok' as const,
      value: { evaluatedAt: now.toISOString(), rules: ruleResults, created, resolved },
    };
  });
}

export async function listAlerts(
  db: AgentDb, userId: string, agentId: string,
): Promise<ObservabilityOutcome<AlertOccurrenceView[]>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const rows = await db.select().from(alertOccurrences)
    .where(eq(alertOccurrences.agentId, agentId))
    .orderBy(desc(alertOccurrences.createdAt))
    .limit(100);
  return { kind: 'ok', value: rows.map(toOccurrenceView) };
}

export async function acknowledgeAlert(
  db: AgentDb, userId: string, agentId: string, occurrenceId: string,
  deps?: ObservabilityDeps,
): Promise<ObservabilityOutcome<AlertOccurrenceView>> {
  const access = await findAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  if (access.role === 'viewer') return { kind: 'forbidden' };
  const now = (deps?.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    const txAccess = await findAccess(tx, userId, agentId);
    if (!txAccess) return { kind: 'missing' as const };
    const [row] = await tx.select().from(alertOccurrences)
      .where(and(eq(alertOccurrences.id, occurrenceId), eq(alertOccurrences.agentId, agentId)))
      .limit(1);
    if (!row) return { kind: 'missing' as const };
    if (row.state === 'resolved') return { kind: 'conflict' as const, reason: 'alert_resolved' };
    if (row.state === 'acknowledged') return { kind: 'ok' as const, value: toOccurrenceView(row) };
    const [updated] = await tx.update(alertOccurrences)
      .set({ state: 'acknowledged', acknowledgedBy: userId, acknowledgedAt: now, updatedAt: now })
      .where(eq(alertOccurrences.id, row.id))
      .returning();
    if (!updated) return { kind: 'missing' as const };
    await writeAudit(tx, access.workspaceId, userId, access.role, 'observability.alert_acknowledged', 'alert_occurrence', row.id, {
      agentId,
      ruleId: row.ruleId,
    });
    return { kind: 'ok' as const, value: toOccurrenceView(updated) };
  });
}
