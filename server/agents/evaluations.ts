import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { parseManifest, type AgentManifest } from '../../src/agents/manifest';
import type { AgentDb } from './db';
import type { Outcome, Role } from './repository';
import {
  advanceRun, decideApproval, startRun, type RuntimeDeps,
} from './runtime';
import { getApprovalForNode, getRunRecord, type RunRecord } from './runRepository';
import {
  agentProfileVersions, agentProfiles, agents, auditEvents, evaluationCases,
  evaluationCaseResults, evaluationComparisons, evaluationDatasets,
  evaluationRuns, memberships, runToolCalls,
  type EvaluationCaseStatus, type EvaluationRunStatus, type EvaluationVerdict,
} from '../db/agentSchema';

/**
 * Evaluation system — Plan 05 mock core (WS-10 + spec A3/§16.7).
 * Datasets of fixtures run against exact pinned profile versions through
 * the simulation runtime; assertions are deterministic predicates over
 * stored run records; every metric is computed from stored results
 * (never fabricated). See docs/architecture/knowledge-evaluation-decision.md.
 */

export const EVALUATION_CRITERIA_VERSION = 'plan05-v1';
export const MAX_CASES_PER_DATASET = 200;
const MAX_APPROVAL_ROUNDS = 25;

export interface EvaluationExpectations {
  statusIs?: string;
  outputContains?: string;
  outputEquals?: string;
  stateEquals?: Record<string, string>;
  toolCalled?: string;
}

export interface EvaluationDatasetSummary {
  id: string;
  workspaceId: string;
  agentId: string;
  name: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface EvaluationCaseSummary {
  id: string;
  datasetId: string;
  workspaceId: string;
  name: string;
  input: Record<string, string>;
  expectations: EvaluationExpectations;
  createdAt: Date;
}

export interface EvaluationRunSummary {
  id: string;
  workspaceId: string;
  agentId: string;
  datasetId: string;
  profileVersionId: string;
  criteriaVersion: string;
  status: EvaluationRunStatus;
  total: number;
  passed: number;
  passRate: number | null;
  mode: 'simulation';
  createdAt: Date;
  completedAt: Date | null;
}

export interface EvaluationCaseResultSummary {
  id: string;
  runId: string;
  caseId: string;
  executionRunId: string | null;
  status: EvaluationCaseStatus;
  detail: Record<string, unknown>;
  createdAt: Date;
}

export interface EvaluationMetrics {
  baselinePassRate: number | null;
  candidatePassRate: number | null;
  delta: number;
  total: number;
  improvedCaseIds: string[];
  regressedCaseIds: string[];
  unchangedCaseIds: string[];
  baselineRunId: string;
  candidateRunId: string;
}

export interface EvaluationComparisonSummary {
  id: string;
  workspaceId: string;
  datasetId: string;
  baselineProfileVersionId: string;
  candidateProfileVersionId: string;
  criteriaVersion: string;
  metrics: EvaluationMetrics;
  verdict: EvaluationVerdict;
  mode: 'simulation';
  createdAt: Date;
}

async function findWorkspaceRole(db: AgentDb, userId: string, workspaceId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function auditEvaluation(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  targetId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType: 'evaluation',
    targetId,
    detail,
  });
}

function toDatasetSummary(row: typeof evaluationDatasets.$inferSelect): EvaluationDatasetSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCaseSummary(row: typeof evaluationCases.$inferSelect): EvaluationCaseSummary {
  return {
    id: row.id,
    datasetId: row.datasetId,
    workspaceId: row.workspaceId,
    name: row.name,
    input: { ...row.input },
    expectations: row.expectations as EvaluationExpectations,
    createdAt: row.createdAt,
  };
}

function toRunSummary(row: typeof evaluationRuns.$inferSelect): EvaluationRunSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    datasetId: row.datasetId,
    profileVersionId: row.profileVersionId,
    criteriaVersion: row.criteriaVersion,
    status: row.status,
    total: row.total,
    passed: row.passed,
    passRate: row.passRate === null ? null : Number(row.passRate),
    mode: 'simulation',
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  };
}

function toResultSummary(row: typeof evaluationCaseResults.$inferSelect): EvaluationCaseResultSummary {
  return {
    id: row.id,
    runId: row.runId,
    caseId: row.caseId,
    executionRunId: row.executionRunId,
    status: row.status,
    detail: row.detail,
    createdAt: row.createdAt,
  };
}

function toComparisonSummary(row: typeof evaluationComparisons.$inferSelect): EvaluationComparisonSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    datasetId: row.datasetId,
    baselineProfileVersionId: row.baselineProfileVersionId,
    candidateProfileVersionId: row.candidateProfileVersionId,
    criteriaVersion: row.criteriaVersion,
    metrics: row.metrics as unknown as EvaluationMetrics,
    verdict: row.verdict,
    mode: 'simulation',
    createdAt: row.createdAt,
  };
}

async function findDatasetRow(
  db: AgentDb, workspaceId: string, datasetId: string,
): Promise<typeof evaluationDatasets.$inferSelect | null> {
  const [row] = await db.select().from(evaluationDatasets)
    .where(and(
      eq(evaluationDatasets.id, datasetId),
      eq(evaluationDatasets.workspaceId, workspaceId),
      isNull(evaluationDatasets.deletedAt),
    ))
    .limit(1);
  return row ?? null;
}

async function agentExistsInWorkspace(db: AgentDb, workspaceId: string, agentId: string): Promise<boolean> {
  const [row] = await db.select({ id: agents.id }).from(agents)
    .where(and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)))
    .limit(1);
  return Boolean(row);
}

export async function createDataset(
  db: AgentDb, userId: string, workspaceId: string, agentId: string,
  input: { name: string; description?: string },
): Promise<Outcome<EvaluationDatasetSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  if (!(await agentExistsInWorkspace(db, workspaceId, agentId))) return { kind: 'missing' };
  const [row] = await db.insert(evaluationDatasets).values({
    id: randomUUID(),
    workspaceId,
    agentId,
    name: input.name,
    description: input.description ?? '',
    createdBy: userId,
  }).returning();
  await auditEvaluation(db, workspaceId, userId, 'evaluation.dataset.created', row.id, { agentId });
  return { kind: 'ok', value: toDatasetSummary(row) };
}

export async function listDatasets(
  db: AgentDb, userId: string, workspaceId: string, agentId: string,
): Promise<Outcome<EvaluationDatasetSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db.select().from(evaluationDatasets)
    .where(and(
      eq(evaluationDatasets.workspaceId, workspaceId),
      eq(evaluationDatasets.agentId, agentId),
      isNull(evaluationDatasets.deletedAt),
    ))
    .orderBy(desc(evaluationDatasets.createdAt));
  return { kind: 'ok', value: rows.map(toDatasetSummary) };
}

export async function getDataset(
  db: AgentDb, userId: string, workspaceId: string, datasetId: string,
): Promise<Outcome<EvaluationDatasetSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const row = await findDatasetRow(db, workspaceId, datasetId);
  if (!row) return { kind: 'missing' };
  return { kind: 'ok', value: toDatasetSummary(row) };
}

export async function deleteDataset(
  db: AgentDb, userId: string, workspaceId: string, datasetId: string,
): Promise<Outcome<EvaluationDatasetSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const existing = await findDatasetRow(db, workspaceId, datasetId);
  if (!existing) return { kind: 'missing' };
  const [row] = await db.update(evaluationDatasets)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(evaluationDatasets.id, datasetId))
    .returning();
  await auditEvaluation(db, workspaceId, userId, 'evaluation.dataset.deleted', row.id, { agentId: row.agentId });
  return { kind: 'ok', value: toDatasetSummary(row) };
}

export interface CreateCaseInput {
  name: string;
  input: Record<string, string>;
  expectations: EvaluationExpectations;
}

function normalizeExpectations(raw: EvaluationExpectations): EvaluationExpectations {
  const out: EvaluationExpectations = {};
  if (typeof raw.statusIs === 'string') out.statusIs = raw.statusIs;
  if (typeof raw.outputContains === 'string') out.outputContains = raw.outputContains;
  if (typeof raw.outputEquals === 'string') out.outputEquals = raw.outputEquals;
  if (typeof raw.toolCalled === 'string') out.toolCalled = raw.toolCalled;
  if (raw.stateEquals && typeof raw.stateEquals === 'object') {
    const stateEquals: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw.stateEquals)) {
      if (typeof value === 'string') stateEquals[key] = value;
    }
    out.stateEquals = stateEquals;
  }
  return out;
}

export async function createCase(
  db: AgentDb, userId: string, workspaceId: string, datasetId: string,
  input: CreateCaseInput,
): Promise<Outcome<EvaluationCaseSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const dataset = await findDatasetRow(db, workspaceId, datasetId);
  if (!dataset) return { kind: 'missing' };
  for (const value of Object.values(input.input)) {
    if (typeof value !== 'string') {
      throw new TypeError('Evaluation case input values must be strings.');
    }
  }
  const existing = await db.select({ id: evaluationCases.id }).from(evaluationCases)
    .where(eq(evaluationCases.datasetId, datasetId));
  if (existing.length >= MAX_CASES_PER_DATASET) return { kind: 'limit' };
  const [row] = await db.insert(evaluationCases).values({
    id: randomUUID(),
    datasetId,
    workspaceId,
    name: input.name,
    input: { ...input.input },
    expectations: normalizeExpectations(input.expectations) as Record<string, unknown>,
    createdBy: userId,
  }).returning();
  await auditEvaluation(db, workspaceId, userId, 'evaluation.case.created', row.id, { datasetId });
  return { kind: 'ok', value: toCaseSummary(row) };
}

export async function listCases(
  db: AgentDb, userId: string, workspaceId: string, datasetId: string,
): Promise<Outcome<EvaluationCaseSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const dataset = await findDatasetRow(db, workspaceId, datasetId);
  if (!dataset) return { kind: 'missing' };
  const rows = await db.select().from(evaluationCases)
    .where(eq(evaluationCases.datasetId, datasetId))
    .orderBy(evaluationCases.createdAt);
  return { kind: 'ok', value: rows.map(toCaseSummary) };
}

interface PinnedProfileVersion {
  id: string;
  agentId: string;
  agentVersion: number;
  manifest: AgentManifest;
  manifestDigest: string;
}

async function resolvePinnedProfileVersion(
  db: AgentDb, workspaceId: string, agentId: string, profileVersionId: string,
): Promise<PinnedProfileVersion | null> {
  const [row] = await db.select({ version: agentProfileVersions })
    .from(agentProfileVersions)
    .innerJoin(agentProfiles, eq(agentProfiles.id, agentProfileVersions.profileId))
    .where(and(
      eq(agentProfileVersions.id, profileVersionId),
      eq(agentProfileVersions.workspaceId, workspaceId),
      eq(agentProfiles.agentId, agentId),
    ))
    .limit(1);
  if (!row) return null;
  const parsed = parseManifest(row.version.manifest);
  if (!parsed.ok) return null;
  return {
    id: row.version.id,
    agentId,
    agentVersion: row.version.agentVersion,
    manifest: parsed.manifest,
    manifestDigest: row.version.manifestDigest,
  };
}

function roundPassRate(passed: number, total: number): number | null {
  if (total === 0) return null;
  return Math.round((passed / total) * 10000) / 10000;
}

interface AssertionOutcome {
  status: EvaluationCaseStatus;
  detail: Record<string, unknown>;
}

async function evaluateCase(
  db: AgentDb,
  record: RunRecord,
  expectations: EvaluationExpectations,
): Promise<AssertionOutcome> {
  const checks: Record<string, boolean> = {};
  if (expectations.statusIs !== undefined) {
    checks.statusIs = record.status === expectations.statusIs;
  }
  if (expectations.outputContains !== undefined) {
    checks.outputContains = (record.output ?? '').includes(expectations.outputContains);
  }
  if (expectations.outputEquals !== undefined) {
    checks.outputEquals = (record.output ?? '') === expectations.outputEquals;
  }
  if (expectations.stateEquals !== undefined) {
    checks.stateEquals = Object.entries(expectations.stateEquals)
      .every(([key, value]) => record.state[key] === value);
  }
  if (expectations.toolCalled !== undefined) {
    const calls = await db.select({ toolId: runToolCalls.toolId, status: runToolCalls.status })
      .from(runToolCalls)
      .where(eq(runToolCalls.runId, record.id));
    checks.toolCalled = calls.some(
      (call) => call.toolId === expectations.toolCalled && call.status === 'succeeded',
    );
  }
  const passed = Object.values(checks).every(Boolean);
  return {
    status: passed ? 'passed' : 'failed',
    detail: { checks },
  };
}

async function executeCaseRun(
  db: AgentDb,
  runtime: RuntimeDeps,
  starterId: string,
  pinned: PinnedProfileVersion,
  workspaceId: string,
  caseRow: typeof evaluationCases.$inferSelect,
): Promise<{ executionRunId: string | null; outcome: AssertionOutcome }> {
  const executionRunId = await startRun(runtime, {
    workspaceId,
    agentId: pinned.agentId,
    version: pinned.agentVersion,
    manifest: pinned.manifest,
    startedBy: starterId,
    input: { ...caseRow.input },
    profileVersionId: pinned.id,
    manifestDigest: pinned.manifestDigest,
  });
  let status = await advanceRun(runtime, executionRunId);
  let rounds = 0;
  while (status === 'waiting_approval' && rounds < MAX_APPROVAL_ROUNDS) {
    rounds += 1;
    const current = await getRunRecord(db, executionRunId);
    if (!current?.currentNodeId) break;
    const approval = await getApprovalForNode(db, executionRunId, current.currentNodeId);
    if (!approval || approval.status !== 'pending') break;
    await decideApproval(runtime, {
      runId: executionRunId, approvalId: approval.id, userId: starterId, decision: 'approved',
    });
    status = await advanceRun(runtime, executionRunId);
  }
  const record = await getRunRecord(db, executionRunId);
  if (!record) {
    return {
      executionRunId,
      outcome: { status: 'error', detail: { error: 'run_record_missing' } },
    };
  }
  if (status === 'waiting_approval') {
    return {
      executionRunId,
      outcome: { status: 'error', detail: { error: 'approval_rounds_exhausted', runStatus: record.status } },
    };
  }
  const expectations = caseRow.expectations as EvaluationExpectations;
  const outcome = await evaluateCase(db, record, expectations);
  return { executionRunId, outcome };
}

export interface RunEvaluationInput {
  agentId: string;
  datasetId: string;
  profileVersionId: string;
}

export async function runEvaluation(
  db: AgentDb, runtime: RuntimeDeps, userId: string, workspaceId: string,
  input: RunEvaluationInput,
): Promise<Outcome<EvaluationRunSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const dataset = await findDatasetRow(db, workspaceId, input.datasetId);
  if (!dataset || dataset.agentId !== input.agentId) return { kind: 'missing' };
  const pinned = await resolvePinnedProfileVersion(db, workspaceId, input.agentId, input.profileVersionId);
  if (!pinned) return { kind: 'missing' };

  const cases = await db.select().from(evaluationCases)
    .where(eq(evaluationCases.datasetId, dataset.id))
    .orderBy(evaluationCases.createdAt);

  const runId = randomUUID();
  await db.insert(evaluationRuns).values({
    id: runId,
    workspaceId,
    agentId: input.agentId,
    datasetId: dataset.id,
    profileVersionId: pinned.id,
    criteriaVersion: EVALUATION_CRITERIA_VERSION,
    startedBy: userId,
  });

  let passed = 0;
  for (const caseRow of cases) {
    let outcome: AssertionOutcome;
    let executionRunId: string | null = null;
    try {
      const executed = await executeCaseRun(db, runtime, userId, pinned, workspaceId, caseRow);
      outcome = executed.outcome;
      executionRunId = executed.executionRunId;
    } catch {
      outcome = { status: 'error', detail: { error: 'case_execution_failed' } };
    }
    if (outcome.status === 'passed') passed += 1;
    await db.insert(evaluationCaseResults).values({
      id: randomUUID(),
      runId,
      caseId: caseRow.id,
      workspaceId,
      executionRunId,
      status: outcome.status,
      detail: outcome.detail,
    });
  }

  const passRate = roundPassRate(passed, cases.length);
  const [row] = await db.update(evaluationRuns).set({
    status: 'completed',
    total: cases.length,
    passed,
    passRate: passRate === null ? null : String(passRate),
    completedAt: (runtime.now ?? (() => new Date()))(),
  }).where(eq(evaluationRuns.id, runId)).returning();

  await auditEvaluation(db, workspaceId, userId, 'evaluation.run.completed', runId, {
    agentId: input.agentId,
    datasetId: dataset.id,
    profileVersionId: pinned.id,
    total: cases.length,
    passed,
    passRate,
  });
  return { kind: 'ok', value: toRunSummary(row) };
}

export async function getEvaluationRun(
  db: AgentDb, userId: string, workspaceId: string, runId: string,
): Promise<Outcome<EvaluationRunSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const [row] = await db.select().from(evaluationRuns)
    .where(and(eq(evaluationRuns.id, runId), eq(evaluationRuns.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return { kind: 'missing' };
  return { kind: 'ok', value: toRunSummary(row) };
}

export async function listCaseResults(
  db: AgentDb, userId: string, workspaceId: string, runId: string,
): Promise<Outcome<EvaluationCaseResultSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const [run] = await db.select({ id: evaluationRuns.id }).from(evaluationRuns)
    .where(and(eq(evaluationRuns.id, runId), eq(evaluationRuns.workspaceId, workspaceId)))
    .limit(1);
  if (!run) return { kind: 'missing' };
  const rows = await db.select().from(evaluationCaseResults)
    .where(eq(evaluationCaseResults.runId, runId))
    .orderBy(evaluationCaseResults.createdAt);
  return { kind: 'ok', value: rows.map(toResultSummary) };
}

export interface CompareInput {
  datasetId: string;
  baselineProfileVersionId: string;
  candidateProfileVersionId: string;
}

export async function compareProfileVersions(
  db: AgentDb, runtime: RuntimeDeps, userId: string, workspaceId: string,
  input: CompareInput,
): Promise<Outcome<EvaluationComparisonSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const dataset = await findDatasetRow(db, workspaceId, input.datasetId);
  if (!dataset) return { kind: 'missing' };

  const baselineRun = await runEvaluation(db, runtime, userId, workspaceId, {
    agentId: dataset.agentId,
    datasetId: dataset.id,
    profileVersionId: input.baselineProfileVersionId,
  });
  if (baselineRun.kind !== 'ok') return baselineRun as Outcome<EvaluationComparisonSummary>;
  const candidateRun = await runEvaluation(db, runtime, userId, workspaceId, {
    agentId: dataset.agentId,
    datasetId: dataset.id,
    profileVersionId: input.candidateProfileVersionId,
  });
  if (candidateRun.kind !== 'ok') return candidateRun as Outcome<EvaluationComparisonSummary>;

  const baselineResults = await db.select().from(evaluationCaseResults)
    .where(eq(evaluationCaseResults.runId, baselineRun.value.id));
  const candidateResults = await db.select().from(evaluationCaseResults)
    .where(eq(evaluationCaseResults.runId, candidateRun.value.id));
  const candidateByCase = new Map(candidateResults.map((r) => [r.caseId, r.status]));

  const improvedCaseIds: string[] = [];
  const regressedCaseIds: string[] = [];
  const unchangedCaseIds: string[] = [];
  for (const result of baselineResults) {
    const before = result.status === 'passed';
    const after = candidateByCase.get(result.caseId) === 'passed';
    if (!before && after) improvedCaseIds.push(result.caseId);
    else if (before && !after) regressedCaseIds.push(result.caseId);
    else unchangedCaseIds.push(result.caseId);
  }

  const baselinePassRate = baselineRun.value.passRate;
  const candidatePassRate = candidateRun.value.passRate;
  const delta = (candidatePassRate ?? 0) - (baselinePassRate ?? 0);
  const verdict: EvaluationVerdict = delta > 0 ? 'improved' : delta < 0 ? 'regressed' : 'unchanged';
  const metrics: EvaluationMetrics = {
    baselinePassRate,
    candidatePassRate,
    delta,
    total: baselineRun.value.total,
    improvedCaseIds,
    regressedCaseIds,
    unchangedCaseIds,
    baselineRunId: baselineRun.value.id,
    candidateRunId: candidateRun.value.id,
  };

  const [row] = await db.insert(evaluationComparisons).values({
    id: randomUUID(),
    workspaceId,
    datasetId: dataset.id,
    baselineProfileVersionId: input.baselineProfileVersionId,
    candidateProfileVersionId: input.candidateProfileVersionId,
    criteriaVersion: EVALUATION_CRITERIA_VERSION,
    metrics: metrics as unknown as Record<string, unknown>,
    verdict,
    createdBy: userId,
  }).returning();

  await auditEvaluation(db, workspaceId, userId, 'evaluation.comparison.created', row.id, {
    datasetId: dataset.id,
    verdict,
    delta,
    baselinePassRate,
    candidatePassRate,
  });
  return { kind: 'ok', value: toComparisonSummary(row) };
}
