// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import type { Outcome } from '../../../server/agents/repository';
import { stubModel } from '../../../server/agents/models';
import { mockTools } from '../../../server/agents/tools';
import { createLexicalRetriever } from '../../../server/agents/knowledge';
import type { RuntimeDeps } from '../../../server/agents/runtime';
import { getRunRecord } from '../../../server/agents/runRepository';
import {
  compareProfileVersions, createCase, createDataset, createSuite, deleteDataset, deleteSuite,
  getDataset, getEvaluationRun, getSuite, listCaseResults, listCases, listDatasets, listSuites,
  reviewComparison, runEvaluation, updateSuite,
  MAX_CASES_PER_DATASET, type EvaluationRunSummary,
} from '../../../server/agents/evaluations';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let testDb: AgentTestDb;

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2')",
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-e-owner', 'ws-1', 'owner-1', 'owner'), ('mem-e-viewer', 'ws-1', 'viewer-1', 'viewer'),
     ('mem-e-owner2', 'ws-2', 'owner-2', 'owner')
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
  );
  await testDb.exec(
    "INSERT INTO agents (id, workspace_id, name, draft) VALUES ('agent-1', 'ws-1', 'Agent One', '{}'::jsonb), ('agent-2', 'ws-1', 'Agent Two', '{}'::jsonb)",
  );
});

afterAll(async () => {
  await testDb.close();
});

const exec = (query: string) => testDb.exec(query);

async function rows(db: AgentDb, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  return (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
}

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function runtimeDeps(overrides: Partial<RuntimeDeps> = {}): RuntimeDeps {
  return {
    db: testDb.db,
    model: stubModel,
    tools: mockTools,
    sleep: async () => {},
    retriever: createLexicalRetriever(testDb.db),
    ...overrides,
  };
}

function templateClone(): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  return structuredClone(base.manifest) as AgentManifest;
}

/** trigger → llm("Answer {{question}}") → output("<prefix>{{answer}}") */
function llmManifest(prefix: string): AgentManifest {
  const manifest = templateClone();
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      { id: 'draft', kind: 'llm', label: 'Draft', config: { prompt: 'Answer {{question}}', outputKey: 'answer' } },
      { id: 'done', kind: 'output', label: 'Done', config: { text: `${prefix}{{answer}}` } },
    ],
    edges: [
      { id: 'e1', from: 'start', fromPort: 'next', to: 'draft' },
      { id: 'e2', from: 'draft', fromPort: 'next', to: 'done' },
    ],
  };
  return manifest;
}

let versionCounter = 0;

/** Seeds a profile + immutable profile version (raw SQL; snapshot path is covered by profiles suites). */
async function seedProfileVersion(id: string, manifest: AgentManifest, digest = `digest-${id}`): Promise<void> {
  await exec(
    `INSERT INTO agent_profiles (id, agent_id, workspace_id, name, description, created_by)
     VALUES ('profile-1', 'agent-1', 'ws-1', 'Eval profile', '', 'owner-1')
     ON CONFLICT (id) DO NOTHING`,
  );
  versionCounter += 1;
  const json = JSON.stringify(manifest).replace(/'/g, "''");
  await exec(
    `INSERT INTO agent_profile_versions (id, profile_id, workspace_id, version, worker_type, model_provider, model_id, agent_version, manifest, manifest_digest, grants, config, config_sha256, created_by)
     VALUES ('${id}', 'profile-1', 'ws-1', ${versionCounter}, 'in-process-simulation', 'deterministic', 'deterministic', 1, '${json}'::jsonb, '${digest}', '[]'::jsonb, '{}'::jsonb, 'cfg-${id}', 'owner-1')
     ON CONFLICT (id) DO NOTHING`,
  );
}

describe('evaluation datasets and cases (Plan 05 Task 5)', () => {
  it('dataset CRUD is tenant-scoped; viewer mutations forbidden', async () => {
    const { db } = testDb;
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Smoke' }));
    expect(dataset.name).toBe('Smoke');
    expect(await getDataset(db, 'owner-2', 'ws-2', dataset.id)).toEqual({ kind: 'missing' });
    expect(await createDataset(db, 'viewer-1', 'ws-1', 'agent-1', { name: 'Nope' })).toEqual({ kind: 'forbidden' });
    expect(await createDataset(db, 'owner-1', 'ws-1', 'no-agent', { name: 'Nope' })).toEqual({ kind: 'missing' });

    const kase = ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'basic', input: { question: 'hi' }, expectations: { statusIs: 'succeeded' },
    }));
    expect(kase.name).toBe('basic');
    const cases = ok(await listCases(db, 'owner-1', 'ws-1', dataset.id));
    expect(cases).toHaveLength(1);
    expect(await createCase(db, 'owner-2', 'ws-2', dataset.id, {
      name: 'foreign', input: {}, expectations: {},
    })).toEqual({ kind: 'missing' });
    expect(await createCase(db, 'viewer-1', 'ws-1', dataset.id, {
      name: 'view', input: {}, expectations: {},
    })).toEqual({ kind: 'forbidden' });

    expect((await deleteDataset(db, 'owner-1', 'ws-1', dataset.id)).kind).toBe('ok');
    expect(await getDataset(db, 'owner-1', 'ws-1', dataset.id)).toEqual({ kind: 'missing' });
    const listed = ok(await listDatasets(db, 'owner-1', 'ws-1', 'agent-1'));
    expect(listed.some((d) => d.id === dataset.id)).toBe(false);
  });

  it('case count cap refuses with limit', async () => {
    const { db } = testDb;
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Cap' }));
    const values = Array.from({ length: MAX_CASES_PER_DATASET - 1 }, (_, i) =>
      `('seed-${dataset.id.slice(0, 8)}-${i}', '${dataset.id}', 'ws-1', 'seed-${i}', '{}'::jsonb, '{}'::jsonb, 'owner-1')`,
    ).join(',');
    await exec(`INSERT INTO evaluation_cases (id, dataset_id, workspace_id, name, input, expectations, created_by) VALUES ${values}`);
    expect((await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'last-ok', input: {}, expectations: {},
    })).kind).toBe('ok');
    expect((await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'one-too-many', input: {}, expectations: {},
    })).kind).toBe('limit');
  });
});

describe('evaluation runs (Plan 05 Task 5)', () => {
  it('runs cases against the pinned profile version with deterministic assertions', async () => {
    const { db } = testDb;
    await seedProfileVersion('pv-basic', llmManifest('A: '));
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Run suite' }));
    const passing = ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'passes',
      input: { question: 'UNIQUE-Q-MARKER-42' },
      expectations: { statusIs: 'succeeded', outputContains: 'A: [simulated] Answer' },
    }));
    const failing = ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'fails',
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'NEVER-PRESENT-XYZ' },
    }));

    const run: EvaluationRunSummary = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-basic',
    }));
    expect(run.status).toBe('completed');
    expect(run.mode).toBe('simulation');
    expect(run.total).toBe(2);
    expect(run.passed).toBe(1);
    expect(run.passRate).toBe(0.5);

    const results = ok(await listCaseResults(db, 'owner-1', 'ws-1', run.id));
    expect(results).toHaveLength(2);
    const byCase = new Map(results.map((r) => [r.caseId, r]));
    expect(byCase.get(passing.id)?.status).toBe('passed');
    expect(byCase.get(failing.id)?.status).toBe('failed');
    const failingDetail = byCase.get(failing.id)?.detail as { checks?: Record<string, boolean> };
    expect(failingDetail.checks?.statusIs).toBe(true);
    expect(failingDetail.checks?.outputContains).toBe(false);

    const audits = await rows(db, sql`SELECT detail::text AS d FROM audit_events WHERE workspace_id = 'ws-1' AND action = 'evaluation.run.completed'`);
    expect(audits.length).toBeGreaterThan(0);
    for (const row of audits) {
      expect(String(row.d)).not.toContain('UNIQUE-Q-MARKER-42');
      expect(String(row.d)).not.toContain('NEVER-PRESENT-XYZ');
    }
  });

  it('toolCalled and stateEquals assertions read real run records', async () => {
    const { db } = testDb;
    const manifest = templateClone();
    manifest.tools = [{ toolId: 'kb.search', scopes: [] }];
    manifest.workflow = {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: [] } },
        { id: 'search', kind: 'tool', label: 'Search', config: { toolId: 'kb.search', input: {}, outputKey: 'result' } },
        { id: 'done', kind: 'output', label: 'Done', config: { text: '{{result}}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromPort: 'next', to: 'search' },
        { id: 'e2', from: 'search', fromPort: 'next', to: 'done' },
      ],
    };
    await seedProfileVersion('pv-tool', manifest);
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Tool suite' }));
    ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'tool-case',
      input: {},
      expectations: {
        statusIs: 'succeeded',
        toolCalled: 'kb.search',
        stateEquals: { result: 'Password resets happen in account settings under Security.' },
      },
    }));
    const run = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-tool',
    }));
    expect(run.passed).toBe(1);
    expect(run.passRate).toBe(1);
    const results = ok(await listCaseResults(db, 'owner-1', 'ws-1', run.id));
    expect(results[0]?.status).toBe('passed');
    if (results[0]?.executionRunId) {
      const execRecord = await getRunRecord(db, results[0].executionRunId);
      expect(execRecord?.output).toContain('Password resets happen');
    }
  });

  it('approval nodes are auto-decided by the run starter', async () => {
    const { db } = testDb;
    const manifest = templateClone();
    manifest.workflow = {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: [] } },
        { id: 'gate', kind: 'approval', label: 'Gate', config: { message: 'Approve?' } },
        { id: 'done', kind: 'output', label: 'Done', config: { text: 'approved-path' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromPort: 'next', to: 'gate' },
        { id: 'e2', from: 'gate', fromPort: 'approved', to: 'done' },
        { id: 'e3', from: 'gate', fromPort: 'rejected', to: 'done' },
      ],
    };
    await seedProfileVersion('pv-approval', manifest);
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Approval suite' }));
    ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'approval-case', input: {}, expectations: { statusIs: 'succeeded', outputEquals: 'approved-path' },
    }));
    const run = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-approval',
    }));
    expect(run.passed).toBe(1);
    const results = ok(await listCaseResults(db, 'owner-1', 'ws-1', run.id));
    expect(results[0]?.status).toBe('passed');
  });

  it('empty dataset completes with null pass rate; mismatches are missing; viewer forbidden', async () => {
    const { db } = testDb;
    await seedProfileVersion('pv-basic', llmManifest('A: '));
    const empty = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Empty' }));
    const run = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: empty.id, profileVersionId: 'pv-basic',
    }));
    expect(run.status).toBe('completed');
    expect(run.total).toBe(0);
    expect(run.passRate).toBeNull();

    expect(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-2', datasetId: empty.id, profileVersionId: 'pv-basic',
    })).toEqual({ kind: 'missing' });
    expect(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: empty.id, profileVersionId: 'pv-missing',
    })).toEqual({ kind: 'missing' });
    expect(await runEvaluation(db, runtimeDeps(), 'viewer-1', 'ws-1', {
      agentId: 'agent-1', datasetId: empty.id, profileVersionId: 'pv-basic',
    })).toEqual({ kind: 'forbidden' });
    expect(await getEvaluationRun(db, 'owner-2', 'ws-2', run.id)).toEqual({ kind: 'missing' });
  });
});

describe('evaluation comparisons (Plan 05 Task 5)', () => {
  it('verdicts are computed from identical-fixture runs in both directions', async () => {
    const { db } = testDb;
    await seedProfileVersion('pv-cmp-a', llmManifest('A: '));
    await seedProfileVersion('pv-cmp-b', llmManifest('B: '));
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Compare suite' }));
    const kase = ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'prefix-a', input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'A: ' },
    }));

    const regressed = ok(await compareProfileVersions(db, runtimeDeps(), 'owner-1', 'ws-1', {
      datasetId: dataset.id, baselineProfileVersionId: 'pv-cmp-a', candidateProfileVersionId: 'pv-cmp-b',
    }));
    expect(regressed.verdict).toBe('regressed');
    expect(regressed.mode).toBe('simulation');
    const metrics = regressed.metrics as {
      baselinePassRate: number; candidatePassRate: number; delta: number;
      improvedCaseIds: string[]; regressedCaseIds: string[];
    };
    expect(metrics.baselinePassRate).toBe(1);
    expect(metrics.candidatePassRate).toBe(0);
    expect(metrics.delta).toBe(-1);
    expect(metrics.regressedCaseIds).toContain(kase.id);
    expect(metrics.improvedCaseIds).toEqual([]);

    const improved = ok(await compareProfileVersions(db, runtimeDeps(), 'owner-1', 'ws-1', {
      datasetId: dataset.id, baselineProfileVersionId: 'pv-cmp-b', candidateProfileVersionId: 'pv-cmp-a',
    }));
    expect(improved.verdict).toBe('improved');
    expect((improved.metrics as { delta: number }).delta).toBe(1);

    const unchanged = ok(await compareProfileVersions(db, runtimeDeps(), 'owner-1', 'ws-1', {
      datasetId: dataset.id, baselineProfileVersionId: 'pv-cmp-a', candidateProfileVersionId: 'pv-cmp-a',
    }));
    expect(unchanged.verdict).toBe('unchanged');
    expect((unchanged.metrics as { delta: number }).delta).toBe(0);
  });

  it('comparison refuses foreign datasets and viewers', async () => {
    const { db } = testDb;
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Cmp guard' }));
    expect(await compareProfileVersions(db, runtimeDeps(), 'owner-2', 'ws-2', {
      datasetId: dataset.id, baselineProfileVersionId: 'pv-cmp-a', candidateProfileVersionId: 'pv-cmp-b',
    })).toEqual({ kind: 'missing' });
    expect(await compareProfileVersions(db, runtimeDeps(), 'viewer-1', 'ws-1', {
      datasetId: dataset.id, baselineProfileVersionId: 'pv-cmp-a', candidateProfileVersionId: 'pv-cmp-b',
    })).toEqual({ kind: 'forbidden' });
  });
});

import { createAgent, publishAgent, saveDraft } from '../../../server/agents/repository';
import { createProfile, snapshotProfileVersion } from '../../../server/agents/profiles';

describe('publish evaluation gate (Plan 05 Task 6)', () => {
  async function bootstrapAgent() {
    const { db } = testDb;
    const manifest = llmManifest('A: ');
    manifest.evaluation = { minPassRate: null };
    const agent = ok(await createAgent(db, 'owner-1', structuredClone(manifest)));
    const published = ok(await publishAgent(db, 'owner-1', agent.id, agent.revision));
    expect(published.version).toBe(1);
    const profile = ok(await createProfile(db, 'owner-1', agent.id, { name: 'Gate profile', description: '' }));
    const pv = ok(await snapshotProfileVersion(db, 'owner-1', agent.id, profile.id));
    return { agent, workspaceId: agent.workspaceId, profileVersionId: pv.id, manifest };
  }

  async function evaluateWith(db: typeof testDb.db, workspaceId: string, agentId: string, profileVersionId: string, name: string, cases: { pass: boolean }[]) {
    const dataset = ok(await createDataset(db, 'owner-1', workspaceId, agentId, { name }));
    for (const [index, c] of cases.entries()) {
      ok(await createCase(db, 'owner-1', workspaceId, dataset.id, {
        name: `${name}-case-${index}`,
        input: { question: 'hi' },
        expectations: { statusIs: 'succeeded', outputContains: c.pass ? 'A: ' : 'ZZZ-NEVER' },
      }));
    }
    return ok(await runEvaluation(db, runtimeDeps(), 'owner-1', workspaceId, {
      agentId, datasetId: dataset.id, profileVersionId,
    }));
  }

  it('refuses first publish with an armed threshold and no evaluation', async () => {
    const { db } = testDb;
    const manifest = llmManifest('A: ');
    manifest.evaluation = { minPassRate: 0.8 };
    const agent = ok(await createAgent(db, 'owner-1', structuredClone(manifest)));
    const outcome = await publishAgent(db, 'owner-1', agent.id, agent.revision);
    expect(outcome.kind).toBe('invalid');
    if (outcome.kind === 'invalid') {
      expect(outcome.issues.some((issue) => issue.code === 'evaluation_gate')).toBe(true);
    }
  });

  it('passes when the evaluated manifest (modulo evaluation block) meets the threshold', async () => {
    const { db } = testDb;
    const { agent, workspaceId, profileVersionId, manifest } = await bootstrapAgent();
    const run = await evaluateWith(db, workspaceId, agent.id, profileVersionId, 'Gate pass', [{ pass: true }, { pass: true }]);
    expect(run.passRate).toBe(1);

    const armed = structuredClone(manifest);
    armed.evaluation = { minPassRate: 0.8 };
    const saved = ok(await saveDraft(db, 'owner-1', agent.id, armed, agent.revision));
    const outcome = await publishAgent(db, 'owner-1', agent.id, saved.revision);
    expect(outcome.kind).toBe('ok');
  });

  it('refuses when the latest run is below threshold even if an earlier run passed', async () => {
    const { db } = testDb;
    const { agent, workspaceId, profileVersionId, manifest } = await bootstrapAgent();
    await evaluateWith(db, workspaceId, agent.id, profileVersionId, 'Gate early pass', [{ pass: true }]);
    const weak = await evaluateWith(db, workspaceId, agent.id, profileVersionId, 'Gate weak', [{ pass: true }, { pass: false }]);
    expect(weak.passRate).toBe(0.5);

    const armed = structuredClone(manifest);
    armed.evaluation = { minPassRate: 0.8 };
    const saved = ok(await saveDraft(db, 'owner-1', agent.id, armed, agent.revision));
    const outcome = await publishAgent(db, 'owner-1', agent.id, saved.revision);
    expect(outcome.kind).toBe('invalid');
  });

  it('refuses after a post-evaluation draft edit (no gate laundering)', async () => {
    const { db } = testDb;
    const { agent, workspaceId, profileVersionId, manifest } = await bootstrapAgent();
    await evaluateWith(db, workspaceId, agent.id, profileVersionId, 'Gate launder', [{ pass: true }]);

    const edited = structuredClone(manifest);
    edited.evaluation = { minPassRate: 0.8 };
    edited.instructions = 'Edited after evaluation.';
    const saved = ok(await saveDraft(db, 'owner-1', agent.id, edited, agent.revision));
    const outcome = await publishAgent(db, 'owner-1', agent.id, saved.revision);
    expect(outcome.kind).toBe('invalid');
    if (outcome.kind === 'invalid') {
      expect(outcome.issues.some((issue) => issue.code === 'evaluation_gate')).toBe(true);
    }
  });

  it('boundary: pass rate exactly at threshold publishes', async () => {
    const { db } = testDb;
    const { agent, workspaceId, profileVersionId, manifest } = await bootstrapAgent();
    const run = await evaluateWith(db, workspaceId, agent.id, profileVersionId, 'Gate boundary', [{ pass: true }, { pass: false }]);
    expect(run.passRate).toBe(0.5);

    const armed = structuredClone(manifest);
    armed.evaluation = { minPassRate: 0.5 };
    const saved = ok(await saveDraft(db, 'owner-1', agent.id, armed, agent.revision));
    const outcome = await publishAgent(db, 'owner-1', agent.id, saved.revision);
    expect(outcome.kind).toBe('ok');
  });
});

describe('evaluation suites (D10)', () => {
  async function datasetWithHalfPassing(name: string) {
    const { db } = testDb;
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name }));
    ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'passes',
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'A: [simulated] Answer' },
    }));
    ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'fails',
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'NEVER-PRESENT-XYZ' },
    }));
    return dataset;
  }

  it('suite CRUD binds datasets under a threshold; soft delete hides it', async () => {
    const { db } = testDb;
    const a = await datasetWithHalfPassing('Suite A');
    const b = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Suite B' }));
    const suite = ok(await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'Release gate', passThreshold: 0.5, datasetIds: [a.id, b.id],
    }));
    expect(suite.passThreshold).toBe(0.5);
    expect(new Set(suite.datasetIds)).toEqual(new Set([a.id, b.id]));

    const listed = ok(await listSuites(db, 'owner-1', 'ws-1', 'agent-1'));
    expect(listed.some((row) => row.id === suite.id)).toBe(true);

    const updated = ok(await updateSuite(db, 'owner-1', 'ws-1', suite.id, {
      passThreshold: 0.75, datasetIds: [a.id],
    }));
    expect(updated.passThreshold).toBe(0.75);
    expect(updated.datasetIds).toEqual([a.id]);

    ok(await deleteSuite(db, 'owner-1', 'ws-1', suite.id));
    expect((await getSuite(db, 'owner-1', 'ws-1', suite.id)).kind).toBe('missing');
    const afterDelete = ok(await listSuites(db, 'owner-1', 'ws-1', 'agent-1'));
    expect(afterDelete.some((row) => row.id === suite.id)).toBe(false);
  });

  it('enforces roles and tenancy: viewer forbidden, cross-workspace/agent bindings missing', async () => {
    const { db } = testDb;
    const mine = await datasetWithHalfPassing('Owned');
    const otherAgentDataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-2', { name: 'Other agent' }));

    expect((await createSuite(db, 'viewer-1', 'ws-1', 'agent-1', {
      name: 'Nope', passThreshold: 0.5, datasetIds: [mine.id],
    })).kind).toBe('forbidden');
    expect((await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'Wrong agent dataset', passThreshold: 0.5, datasetIds: [otherAgentDataset.id],
    })).kind).toBe('missing');
    expect((await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'Empty', passThreshold: 0.5, datasetIds: [],
    })).kind).toBe('missing');

    const suite = ok(await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'Scoped', passThreshold: 0.5, datasetIds: [mine.id],
    }));
    expect((await getSuite(db, 'owner-2', 'ws-2', suite.id)).kind).toBe('missing');
    expect((await updateSuite(db, 'viewer-1', 'ws-1', suite.id, { passThreshold: 0.9 })).kind).toBe('forbidden');
    expect((await deleteSuite(db, 'viewer-1', 'ws-1', suite.id)).kind).toBe('forbidden');
  });

  it('runs snapshot the suite threshold and whether it was met', async () => {
    const { db } = testDb;
    await seedProfileVersion('pv-suite-a', llmManifest('A: '));
    const dataset = await datasetWithHalfPassing('Threshold run');
    const unbound = await datasetWithHalfPassing('Unbound');
    const met = ok(await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'At fifty', passThreshold: 0.5, datasetIds: [dataset.id],
    }));
    const strict = ok(await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'At seventy-five', passThreshold: 0.75, datasetIds: [dataset.id],
    }));

    const metRun = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-suite-a', suiteId: met.id,
    }));
    expect(metRun).toMatchObject({ suiteId: met.id, threshold: 0.5, thresholdMet: true, passRate: 0.5 });

    const strictRun = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-suite-a', suiteId: strict.id,
    }));
    expect(strictRun.thresholdMet).toBe(false);

    const plain = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-suite-a',
    }));
    expect(plain).toMatchObject({ suiteId: null, threshold: null, thresholdMet: null });

    // Dataset not bound to the suite → missing, no run recorded.
    expect((await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: unbound.id, profileVersionId: 'pv-suite-a', suiteId: met.id,
    })).kind).toBe('missing');
  });

  it('later suite edits do not rewrite a recorded run verdict', async () => {
    const { db } = testDb;
    await seedProfileVersion('pv-suite-b', llmManifest('A: '));
    const dataset = await datasetWithHalfPassing('Snapshot');
    const suite = ok(await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'Snapshot suite', passThreshold: 0.5, datasetIds: [dataset.id],
    }));
    const run = ok(await runEvaluation(db, runtimeDeps(), 'owner-1', 'ws-1', {
      agentId: 'agent-1', datasetId: dataset.id, profileVersionId: 'pv-suite-b', suiteId: suite.id,
    }));
    expect(run.thresholdMet).toBe(true);

    ok(await updateSuite(db, 'owner-1', 'ws-1', suite.id, { passThreshold: 0.99 }));
    const reread = ok(await getEvaluationRun(db, 'owner-1', 'ws-1', run.id));
    expect(reread).toMatchObject({ threshold: 0.5, thresholdMet: true });
  });

  it('comparisons under a suite record threshold outcome in metrics', async () => {
    const { db } = testDb;
    await seedProfileVersion('pv-suite-base', llmManifest('B: '));
    await seedProfileVersion('pv-suite-cand', llmManifest('A: '));
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Compare suite' }));
    ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'both-expect-a',
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'A: [simulated] Answer' },
    }));
    const suite = ok(await createSuite(db, 'owner-1', 'ws-1', 'agent-1', {
      name: 'Compare gate', passThreshold: 0.5, datasetIds: [dataset.id],
    }));

    const comparison = ok(await compareProfileVersions(db, runtimeDeps(), 'owner-1', 'ws-1', {
      datasetId: dataset.id,
      baselineProfileVersionId: 'pv-suite-base',
      candidateProfileVersionId: 'pv-suite-cand',
      suiteId: suite.id,
    }));
    expect(comparison.suiteId).toBe(suite.id);
    expect(comparison.verdict).toBe('improved');
    expect(comparison.metrics).toMatchObject({
      suiteId: suite.id, threshold: 0.5, candidateMeetsThreshold: true,
    });
  });
});

describe('comparison review workflow (D11)', () => {
  async function seededComparison() {
    const { db } = testDb;
    await seedProfileVersion('pv-review-base', llmManifest('B: '));
    await seedProfileVersion('pv-review-cand', llmManifest('A: '));
    const dataset = ok(await createDataset(db, 'owner-1', 'ws-1', 'agent-1', { name: 'Review dataset' }));
    ok(await createCase(db, 'owner-1', 'ws-1', dataset.id, {
      name: 'expects-a',
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'A: [simulated] Answer' },
    }));
    return ok(await compareProfileVersions(db, runtimeDeps(), 'owner-1', 'ws-1', {
      datasetId: dataset.id,
      baselineProfileVersionId: 'pv-review-base',
      candidateProfileVersionId: 'pv-review-cand',
    }));
  }

  it('records reviewer, decision, note and timestamp without rewriting the machine verdict', async () => {
    const { db } = testDb;
    const comparison = await seededComparison();
    expect(comparison.verdict).toBe('improved');
    expect(comparison.reviewerId).toBeNull();
    expect(comparison.reviewDecision).toBeNull();

    const reviewed = ok(await reviewComparison(db, 'owner-1', 'ws-1', comparison.id, {
      decision: 'accepted',
      note: 'Spot-checked the improved cases.',
    }));
    expect(reviewed.verdict).toBe('improved');
    expect(reviewed.reviewerId).toBe('owner-1');
    expect(reviewed.reviewDecision).toBe('accepted');
    expect(reviewed.reviewNote).toBe('Spot-checked the improved cases.');
    expect(reviewed.reviewedAt).toBeInstanceOf(Date);

    const audits = await rows(db, sql`SELECT action, detail FROM audit_events WHERE target_id = ${comparison.id} AND action = 'evaluation.comparison.reviewed'`);
    expect(audits).toHaveLength(1);
  });

  it('re-review overwrites with audit trail; viewers and unknown ids are refused', async () => {
    const { db } = testDb;
    const comparison = await seededComparison();
    ok(await reviewComparison(db, 'owner-1', 'ws-1', comparison.id, { decision: 'accepted' }));

    expect((await reviewComparison(db, 'viewer-1', 'ws-1', comparison.id, {
      decision: 'rejected',
    })).kind).toBe('forbidden');
    expect((await reviewComparison(db, 'owner-1', 'ws-1', 'no-such-comparison', {
      decision: 'accepted',
    })).kind).toBe('missing');

    const again = ok(await reviewComparison(db, 'owner-1', 'ws-1', comparison.id, {
      decision: 'changes_requested',
      note: 'Needs a bigger sample.',
    }));
    expect(again.reviewDecision).toBe('changes_requested');

    const audits = await rows(db, sql`SELECT detail FROM audit_events WHERE target_id = ${comparison.id} AND action = 'evaluation.comparison.reviewed' ORDER BY created_at`);
    expect(audits).toHaveLength(2);
    expect((audits[1].detail as { previousDecision?: string }).previousDecision).toBe('accepted');
  });
});
