import { createHash, randomUUID } from 'node:crypto';
import type { AgentManifest, AgentNode } from '../../src/agents/manifest';
import { toolMeta } from '../../src/agents/toolCatalog';
import type { ModelProvider } from './models';
import { MissingValueError, renderTemplate } from './template';
import { RetryableToolError, type ToolRuntime } from './tools';
import type { AgentDb } from './db';
import { RETRIEVAL_HIT_LIMIT, type MemoryLoader, type Retriever } from './knowledge';
import {
  RUN_LEASE_MS, cancelRunRecord, claimRun, commitRunStep, createRunRecord,
  decideApprovalRecord, expirePendingApproval, getApprovalForNode,
  getRunRecord, insertToolCallStarted,
  type ApprovalRecord, type NewRunEvent, type RunCommit, type RunRecord,
} from './runRepository';
import type { RunErrorCode, RunStatus } from '../db/agentSchema';
import { resolveOrCreateRunPin, resolveProfileVersionForAgent } from './profiles';

export type { RunErrorCode, RunStatus } from '../db/agentSchema';
export type { RunEvent } from './runRepository';

export interface RuntimeDeps {
  db: AgentDb;
  model: ModelProvider;
  tools: ToolRuntime;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Knowledge retrieval for `retrieval` nodes; unwired ⇒ fail-closed. */
  retriever?: Retriever;
  /** Scoped-memory loader for `memory.mode: 'scoped'` preload at run start. */
  memoryLoader?: MemoryLoader;
}

const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TOOL_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [200, 400];

function defaultNow(): Date {
  return new Date();
}

async function defaultSleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** SHA-256 over a canonical (key-sorted) rendering of the approval input. */
function hashInput(input: Record<string, string>): string {
  const canonical = JSON.stringify(Object.fromEntries(
    Object.entries(input).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ));
  return createHash('sha256').update(canonical).digest('hex');
}

export async function startRun(
  deps: RuntimeDeps,
  input: {
    workspaceId: string;
    agentId: string;
    version: number | null;
    manifest: AgentManifest;
    startedBy: string;
    input: Record<string, string>;
    profileVersionId?: string | null;
    manifestDigest?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<string> {
  const trigger = input.manifest.workflow.nodes.find((node) => node.kind === 'trigger');
  if (!trigger) throw new Error('Manifest has no trigger node to start from.');
  const state: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.input)) {
    if (typeof value === 'string') state[key] = value;
  }
  // Scoped memory preload (Plan 05): non-expired entries surface at flat
  // keys `memory.<key>`; explicit run inputs always win.
  if (input.manifest.memory.mode === 'scoped' && deps.memoryLoader) {
    const entries = await deps.memoryLoader(
      { workspaceId: input.workspaceId, agentId: input.agentId },
      (deps.now ?? defaultNow)(),
    );
    for (const [key, value] of Object.entries(entries)) {
      const flatKey = `memory.${key}`;
      if (!Object.hasOwn(state, flatKey)) state[flatKey] = value;
    }
  }
  // Every run pins an immutable profile version (A3; D4 made the column
  // NOT NULL). Explicit pin wins; a missing digest is re-resolved from
  // the pinned version; otherwise the agent's latest version is pinned,
  // auto-creating a Default v1 from this manifest on first run.
  let pin: { id: string; manifestDigest: string };
  if (input.profileVersionId) {
    const resolved = await resolveProfileVersionForAgent(deps.db, input.agentId, input.profileVersionId);
    if (!resolved && !input.manifestDigest) {
      throw new Error('Profile version not found for this agent.');
    }
    pin = {
      id: input.profileVersionId,
      manifestDigest: input.manifestDigest ?? resolved?.manifestDigest ?? '',
    };
  } else {
    pin = await resolveOrCreateRunPin(deps.db, {
      userId: input.startedBy,
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      manifest: input.manifest,
      agentVersion: input.version,
    });
  }
  const runId = randomUUID();
  await createRunRecord(deps.db, {
    id: runId,
    workspaceId: input.workspaceId,
    agentId: input.agentId,
    version: input.version,
    manifest: input.manifest,
    currentNodeId: trigger.id,
    state,
    startedBy: input.startedBy,
    startedAt: (deps.now ?? defaultNow)(),
    profileVersionId: pin.id,
    manifestDigest: pin.manifestDigest,
    idempotencyKey: input.idempotencyKey ?? null,
  });
  return runId;
}

export async function decideApproval(
  deps: RuntimeDeps,
  input: { runId: string; approvalId: string; userId: string; decision: 'approved' | 'rejected' },
): Promise<'ok' | 'conflict'> {
  const result = await decideApprovalRecord(deps.db, {
    approvalId: input.approvalId,
    runId: input.runId,
    userId: input.userId,
    decision: input.decision,
    now: (deps.now ?? defaultNow)(),
  });
  return result === 'ok' ? 'ok' : 'conflict';
}

export async function cancelRun(deps: RuntimeDeps, runId: string): Promise<'ok' | 'conflict'> {
  const cancelled = await cancelRunRecord(deps.db, { runId, now: (deps.now ?? defaultNow)() });
  return cancelled ? 'ok' : 'conflict';
}

interface WorkerContext {
  deps: RuntimeDeps;
  runId: string;
  leaseToken: string;
  manifest: AgentManifest;
  nodes: Map<string, AgentNode>;
  edges: AgentManifest['workflow']['edges'];
}

type StepOutcome =
  | { kind: 'advanced'; record: RunRecord }
  | { kind: 'done'; status: RunStatus }
  | { kind: 'lost' };

function nowOf(ctx: WorkerContext): Date {
  return (ctx.deps.now ?? defaultNow)();
}

function resolveNext(ctx: WorkerContext, node: AgentNode, port: string): AgentNode | null {
  const edge = ctx.edges.find((e) => e.from === node.id && e.fromPort === port);
  if (!edge) return null;
  return ctx.nodes.get(edge.to) ?? null;
}

function startedEvent(nodeId: string): NewRunEvent {
  return { type: 'step_started', nodeId, detail: {} };
}

function finishedEvent(nodeId: string, detail: Record<string, unknown>): NewRunEvent {
  return { type: 'step_finished', nodeId, detail };
}

async function commit(
  ctx: WorkerContext,
  set: RunCommit['set'],
  events: NewRunEvent[],
  extra?: Pick<RunCommit, 'toolCall' | 'approval'>,
): Promise<boolean> {
  return commitRunStep(ctx.deps.db, {
    runId: ctx.runId,
    leaseToken: ctx.leaseToken,
    now: nowOf(ctx),
    set,
    events,
    ...extra,
  });
}

async function advanceRecord(
  ctx: WorkerContext,
  record: RunRecord,
  patch: { currentNodeId: string; state?: Record<string, string>; tokensUsed?: number },
  events: NewRunEvent[],
  extra?: Pick<RunCommit, 'toolCall'>,
): Promise<StepOutcome> {
  const steps = record.steps + 1;
  const committed = await commit(ctx, {
    currentNodeId: patch.currentNodeId,
    state: patch.state,
    tokensUsed: patch.tokensUsed,
    steps,
  }, events, extra);
  if (!committed) return { kind: 'lost' };
  return {
    kind: 'advanced',
    record: {
      ...record,
      currentNodeId: patch.currentNodeId,
      state: patch.state ?? record.state,
      steps,
      tokensUsed: patch.tokensUsed ?? record.tokensUsed,
      status: 'running',
    },
  };
}

async function failRun(
  ctx: WorkerContext,
  nodeId: string,
  errorCode: RunErrorCode,
  errorMessage: string,
  events: NewRunEvent[],
  detail: Record<string, unknown> = {},
  toolCall?: RunCommit['toolCall'],
): Promise<StepOutcome> {
  const committed = await commit(ctx, {
    status: 'failed',
    errorCode,
    errorMessage,
    finishedAt: nowOf(ctx),
    leaseToken: null,
    leaseUntil: null,
  }, [...events, { type: 'run_finished', nodeId, detail: { errorCode, ...detail } }], toolCall ? { toolCall } : undefined);
  if (!committed) return { kind: 'lost' };
  return { kind: 'done', status: 'failed' };
}

async function succeedRun(
  ctx: WorkerContext,
  record: RunRecord,
  node: AgentNode,
  output: string,
  events: NewRunEvent[],
): Promise<StepOutcome> {
  const committed = await commit(ctx, {
    status: 'succeeded',
    output,
    finishedAt: nowOf(ctx),
    leaseToken: null,
    leaseUntil: null,
    steps: record.steps + 1,
  }, [...events, { type: 'run_finished', nodeId: node.id, detail: { status: 'succeeded' } }]);
  if (!committed) return { kind: 'lost' };
  return { kind: 'done', status: 'succeeded' };
}

function structuralFailure(ctx: WorkerContext, node: AgentNode, events: NewRunEvent[]): Promise<StepOutcome> {
  return failRun(
    ctx, node.id, 'tool_failed',
    `The workflow has no next step from node "${node.id}".`,
    events,
  );
}

function missingValueFailure(
  ctx: WorkerContext,
  node: AgentNode,
  error: MissingValueError,
): Promise<StepOutcome> {
  return failRun(
    ctx, node.id, 'missing_value', error.message,
    [startedEvent(node.id)],
    { key: error.key },
  );
}

function renderOrFailure(
  ctx: WorkerContext,
  record: RunRecord,
  node: AgentNode,
  text: string,
): { rendered: string } | { failure: Promise<StepOutcome> } {
  try {
    return { rendered: renderTemplate(text, record.state) };
  } catch (error) {
    if (error instanceof MissingValueError) {
      return { failure: missingValueFailure(ctx, node, error) };
    }
    throw error;
  }
}

type ApprovalGate =
  | { kind: 'proceed'; approval: ApprovalRecord }
  | { kind: 'rejected'; approval: ApprovalRecord }
  | { kind: 'paused'; approval: ApprovalRecord }
  | { kind: 'failed'; outcome: StepOutcome };

/**
 * The consequential-tool / approval-node gate. A missing approval creates a
 * pending one and pauses; a pending approval pauses again (or expires the
 * run); an approved approval re-checks the input hash before anything runs.
 */
async function gateOnApproval(
  ctx: WorkerContext,
  _record: RunRecord,
  node: AgentNode,
  renderedInput: Record<string, string>,
  summary: string,
): Promise<ApprovalGate> {
  const existing = await getApprovalForNode(ctx.deps.db, ctx.runId, node.id);
  const now = nowOf(ctx);

  if (!existing) {
    const approval: RunCommit['approval'] = {
      id: randomUUID(),
      nodeId: node.id,
      inputHash: hashInput(renderedInput),
      summary,
      expiresAt: new Date(now.getTime() + APPROVAL_TTL_MS),
    };
    const committed = await commit(ctx, {
      status: 'waiting_approval',
      leaseToken: null,
      leaseUntil: null,
    }, [{
      type: 'approval_requested',
      nodeId: node.id,
      detail: { approvalId: approval.id, expiresAt: approval.expiresAt.toISOString() },
    }], { approval });
    if (!committed) return { kind: 'failed', outcome: { kind: 'lost' } };
    const created = (await getApprovalForNode(ctx.deps.db, ctx.runId, node.id))
      ?? ({ ...approval, runId: ctx.runId, status: 'pending', decidedBy: null, decidedAt: null, createdAt: now } as ApprovalRecord);
    return { kind: 'paused', approval: created };
  }

  if (existing.status === 'pending') {
    if (existing.expiresAt.getTime() <= now.getTime()) {
      await expirePendingApproval(ctx.deps.db, {
        runId: ctx.runId, approvalId: existing.id, nodeId: node.id, now,
      });
      const fresh = await getRunRecord(ctx.deps.db, ctx.runId);
      return { kind: 'failed', outcome: { kind: 'done', status: fresh?.status ?? 'failed' } };
    }
    // Claimed a running run that is somehow already paused on this approval:
    // settle back into waiting_approval without disturbing the pending row.
    const committed = await commit(ctx, {
      status: 'waiting_approval', leaseToken: null, leaseUntil: null,
    }, []);
    if (!committed) return { kind: 'failed', outcome: { kind: 'lost' } };
    return { kind: 'paused', approval: existing };
  }

  if (existing.status === 'expired' || existing.status === 'cancelled') {
    const outcome = await failRun(
      ctx, node.id, 'approval_expired',
      'The approval is no longer pending.',
      [startedEvent(node.id)],
      { approvalId: existing.id },
    );
    return { kind: 'failed', outcome };
  }

  if (existing.status === 'rejected') return { kind: 'rejected', approval: existing };

  // approved: the input must still be exactly what was approved.
  if (hashInput(renderedInput) !== existing.inputHash) {
    const outcome = await failRun(
      ctx, node.id, 'approval_mismatch',
      'The approved input changed before the step ran, so nothing was executed.',
      [startedEvent(node.id)],
      { approvalId: existing.id },
    );
    return { kind: 'failed', outcome };
  }
  return { kind: 'proceed', approval: existing };
}

function toolSummary(title: string, toolId: string, input: Record<string, string>): string {
  const parts = Object.entries(input).map(([key, value]) => `${key}=${value}`);
  return parts.length > 0 ? `${title} (${toolId}): ${parts.join(', ')}` : `${title} (${toolId})`;
}

async function executeToolNode(
  ctx: WorkerContext,
  record: RunRecord,
  node: AgentNode & { kind: 'tool' },
  nodeStartedAt: Date,
): Promise<StepOutcome> {
  const meta = toolMeta(node.config.toolId);
  if (!meta) {
    return failRun(ctx, node.id, 'tool_failed', `Unknown tool "${node.config.toolId}".`, [startedEvent(node.id)]);
  }
  const next = resolveNext(ctx, node, 'next');
  if (!next) return structuralFailure(ctx, node, [startedEvent(node.id)]);

  const renderedInput: Record<string, string> = {};
  try {
    for (const [key, template] of Object.entries(node.config.input)) {
      renderedInput[key] = renderTemplate(template, record.state);
    }
  } catch (error) {
    if (error instanceof MissingValueError) return missingValueFailure(ctx, node, error);
    throw error;
  }

  if (meta.consequential) {
    const gate = await gateOnApproval(
      ctx, record, node, renderedInput,
      toolSummary(meta.title, meta.id, renderedInput),
    );
    if (gate.kind === 'paused') return { kind: 'done', status: 'waiting_approval' };
    if (gate.kind === 'failed') return gate.outcome;
    if (gate.kind === 'rejected') {
      return succeedRun(ctx, record, node, 'Rejected. Nothing was changed.', [
        startedEvent(node.id),
        finishedEvent(node.id, { durationMs: nowOf(ctx).getTime() - nodeStartedAt.getTime(), outcome: 'rejected' }),
      ]);
    }
  }

  const key = `${ctx.runId}:${node.id}`;
  const { call, inserted } = await insertToolCallStarted(ctx.deps.db, {
    key,
    runId: ctx.runId,
    nodeId: node.id,
    toolId: node.config.toolId,
    inputHash: hashInput(renderedInput),
  });

  if (call.status === 'succeeded') {
    const state = { ...record.state, [node.config.outputKey]: call.result ?? '' };
    return advanceRecord(ctx, record, { currentNodeId: next.id, state }, [
      startedEvent(node.id),
      finishedEvent(node.id, { durationMs: nowOf(ctx).getTime() - nodeStartedAt.getTime(), reused: true }),
    ]);
  }
  if (call.status === 'failed') {
    return failRun(ctx, node.id, 'tool_failed', `Tool "${node.config.toolId}" failed.`, [startedEvent(node.id)]);
  }
  if (!inserted && meta.consequential) {
    return failRun(
      ctx, node.id, 'outcome_unknown',
      'A previous attempt at this step may have completed before the run stopped. Check the outcome by hand; it was not repeated.',
      [startedEvent(node.id)],
    );
  }

  const retryEvents: NewRunEvent[] = [];
  let attempt = 0;
  let result: string | undefined;
  for (;;) {
    attempt += 1;
    try {
      result = await ctx.deps.tools.call(node.config.toolId, renderedInput, { idempotencyKey: key });
      break;
    } catch (error) {
      if (error instanceof RetryableToolError && attempt < MAX_TOOL_ATTEMPTS) {
        retryEvents.push({
          type: 'tool_retry',
          nodeId: node.id,
          detail: { toolId: node.config.toolId, attempt },
        });
        await (ctx.deps.sleep ?? defaultSleep)(RETRY_DELAYS_MS[attempt - 1]);
        continue;
      }
      return failRun(
        ctx, node.id, 'tool_failed',
        `Tool "${node.config.toolId}" failed.`,
        [startedEvent(node.id), ...retryEvents],
        {},
        { key, status: 'failed' },
      );
    }
  }

  const state = { ...record.state, [node.config.outputKey]: result };
  return advanceRecord(ctx, record, { currentNodeId: next.id, state }, [
    startedEvent(node.id),
    ...retryEvents,
    finishedEvent(node.id, { durationMs: nowOf(ctx).getTime() - nodeStartedAt.getTime(), toolId: node.config.toolId }),
  ], { toolCall: { key, status: 'succeeded', result } });
}

async function executeNode(ctx: WorkerContext, record: RunRecord): Promise<StepOutcome> {
  const node = record.currentNodeId ? ctx.nodes.get(record.currentNodeId) : undefined;
  if (!node) {
    return failRun(ctx, record.currentNodeId ?? '', 'tool_failed', 'The run has no current step.', []);
  }
  if (record.steps >= ctx.manifest.limits.maxSteps) {
    return failRun(
      ctx, node.id, 'step_limit',
      `Step limit of ${ctx.manifest.limits.maxSteps} reached.`,
      [],
    );
  }

  const nodeStartedAt = nowOf(ctx);
  const durationMs = () => nowOf(ctx).getTime() - nodeStartedAt.getTime();

  switch (node.kind) {
    case 'trigger': {
      const next = resolveNext(ctx, node, 'next');
      if (!next) return structuralFailure(ctx, node, [startedEvent(node.id)]);
      return advanceRecord(ctx, record, { currentNodeId: next.id }, [
        startedEvent(node.id),
        finishedEvent(node.id, { durationMs: durationMs() }),
      ]);
    }
    case 'llm': {
      const rendered = renderOrFailure(ctx, record, node, node.config.prompt);
      if ('failure' in rendered) return rendered.failure;
      if (record.tokensUsed >= ctx.manifest.limits.maxTokens) {
        return failRun(ctx, node.id, 'token_limit', `Token limit of ${ctx.manifest.limits.maxTokens} reached.`, []);
      }
      const next = resolveNext(ctx, node, 'next');
      if (!next) return structuralFailure(ctx, node, [startedEvent(node.id)]);
      let completion: Awaited<ReturnType<ModelProvider['complete']>>;
      try {
        completion = await ctx.deps.model.complete({
          system: ctx.manifest.instructions,
          prompt: rendered.rendered,
          maxOutputTokens: ctx.manifest.model.maxOutputTokens,
        });
      } catch {
        return failRun(ctx, node.id, 'model_failed', 'The model provider failed.', [startedEvent(node.id)]);
      }
      const used = completion.tokensIn + completion.tokensOut;
      if (record.tokensUsed + used > ctx.manifest.limits.maxTokens) {
        return failRun(
          ctx, node.id, 'token_limit',
          `Token limit of ${ctx.manifest.limits.maxTokens} would be exceeded.`,
          [startedEvent(node.id)],
        );
      }
      const state = { ...record.state, [node.config.outputKey]: completion.text };
      return advanceRecord(ctx, record, {
        currentNodeId: next.id,
        state,
        tokensUsed: record.tokensUsed + used,
      }, [
        startedEvent(node.id),
        finishedEvent(node.id, { durationMs: durationMs(), tokensIn: completion.tokensIn, tokensOut: completion.tokensOut }),
      ]);
    }
    case 'retrieval': {
      const rendered = renderOrFailure(ctx, record, node, node.config.query);
      if ('failure' in rendered) return rendered.failure;
      const next = resolveNext(ctx, node, 'next');
      if (!next) return structuralFailure(ctx, node, [startedEvent(node.id)]);
      if (!ctx.deps.retriever) {
        return failRun(ctx, node.id, 'tool_failed', 'Retrieval is not wired for this runtime.', [startedEvent(node.id)], {
          kind: 'retrieval', reason: 'retriever_unwired',
        });
      }
      let hits: Awaited<ReturnType<Retriever['retrieve']>>;
      try {
        hits = await ctx.deps.retriever.retrieve({
          workspaceId: record.workspaceId,
          sourceId: node.config.sourceId,
          query: rendered.rendered,
          limit: RETRIEVAL_HIT_LIMIT,
        });
      } catch {
        return failRun(ctx, node.id, 'tool_failed', 'Retrieval failed.', [startedEvent(node.id)], {
          kind: 'retrieval', reason: 'retriever_error',
        });
      }
      if (hits === null) {
        return failRun(
          ctx, node.id, 'tool_failed',
          `Retrieval source "${node.config.sourceId}" is not available.`,
          [startedEvent(node.id)],
          { kind: 'retrieval', reason: 'source_missing', sourceId: node.config.sourceId },
        );
      }
      const text = hits.map((hit) => `[${hit.sourceId}:${hit.chunkIndex}] ${hit.text}`).join('\n\n');
      const state = { ...record.state, [node.config.outputKey]: text };
      return advanceRecord(ctx, record, { currentNodeId: next.id, state }, [
        startedEvent(node.id),
        finishedEvent(node.id, {
          durationMs: durationMs(),
          sourceId: node.config.sourceId,
          hitCount: hits.length,
          chunkIndexes: hits.map((hit) => hit.chunkIndex),
        }),
      ]);
    }
    case 'tool':
      return executeToolNode(ctx, record, node, nodeStartedAt);
    case 'condition': {
      const { left, op, right } = node.config;
      const has = Object.hasOwn(record.state, left);
      const value = has ? record.state[left] : undefined;
      const outcome = op === 'equals'
        ? value === right
        : op === 'contains'
          ? value !== undefined && value.includes(right)
          : has;
      const next = resolveNext(ctx, node, outcome ? 'true' : 'false');
      if (!next) return structuralFailure(ctx, node, [startedEvent(node.id)]);
      return advanceRecord(ctx, record, { currentNodeId: next.id }, [
        startedEvent(node.id),
        finishedEvent(node.id, { durationMs: durationMs(), outcome }),
      ]);
    }
    case 'approval': {
      const rendered = renderOrFailure(ctx, record, node, node.config.message);
      if ('failure' in rendered) return rendered.failure;
      const gate = await gateOnApproval(ctx, record, node, { message: rendered.rendered }, rendered.rendered);
      if (gate.kind === 'paused') return { kind: 'done', status: 'waiting_approval' };
      if (gate.kind === 'failed') return gate.outcome;
      const decision = gate.kind === 'rejected' ? 'rejected' : 'approved';
      const next = resolveNext(ctx, node, decision);
      if (!next) return structuralFailure(ctx, node, [startedEvent(node.id)]);
      return advanceRecord(ctx, record, { currentNodeId: next.id }, [
        startedEvent(node.id),
        finishedEvent(node.id, { durationMs: durationMs(), decision }),
      ]);
    }
    case 'output': {
      const rendered = renderOrFailure(ctx, record, node, node.config.text);
      if ('failure' in rendered) return rendered.failure;
      return succeedRun(ctx, record, node, rendered.rendered, [
        startedEvent(node.id),
        finishedEvent(node.id, { durationMs: durationMs() }),
      ]);
    }
    default:
      return failRun(
        ctx, node.id, 'tool_failed',
        `Node kind "${node.kind}" cannot run in simulation yet.`,
        [startedEvent(node.id)],
      );
  }
}

export async function advanceRun(deps: RuntimeDeps, runId: string): Promise<RunStatus> {
  const token = randomUUID();
  const claimed = await claimRun(deps.db, runId, token, (deps.now ?? defaultNow)());
  if (!claimed) {
    let record = await getRunRecord(deps.db, runId);
    if (!record) throw new Error(`Run ${runId} not found.`);
    if (record.status === 'waiting_approval' && record.currentNodeId) {
      const approval = await getApprovalForNode(deps.db, runId, record.currentNodeId);
      const now = (deps.now ?? defaultNow)();
      if (approval?.status === 'pending' && approval.expiresAt.getTime() <= now.getTime()) {
        await expirePendingApproval(deps.db, {
          runId, approvalId: approval.id, nodeId: approval.nodeId, now,
        });
        record = (await getRunRecord(deps.db, runId)) ?? record;
      }
    }
    return record.status;
  }

  const ctx: WorkerContext = {
    deps,
    runId,
    leaseToken: token,
    manifest: claimed.manifest,
    nodes: new Map(claimed.manifest.workflow.nodes.map((node) => [node.id, node])),
    edges: claimed.manifest.workflow.edges,
  };

  let record = claimed;
  for (;;) {
    const outcome = await executeNode(ctx, record);
    if (outcome.kind === 'advanced') {
      record = outcome.record;
      continue;
    }
    if (outcome.kind === 'done') return outcome.status;
    const fresh = await getRunRecord(deps.db, runId);
    return fresh?.status ?? 'cancelled';
  }
}

export { RUN_LEASE_MS };
