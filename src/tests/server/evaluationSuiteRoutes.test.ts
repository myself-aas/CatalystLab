// @vitest-environment node
import express from 'express';
import { sql } from 'drizzle-orm';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentRouter } from '../../../server/agents/routes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentManifest } from '../../agents/manifest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D10/D11 HTTP surface: evaluation suites CRUD, suite-bound runs, and the
 * comparison review workflow. Execution semantics are covered at service
 * level in agentEvaluations.test.ts; these tests pin the wire contract.
 */

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;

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

/** trigger → llm("Answer {{question}}") → output("A: {{answer}}") — deterministic under the stub model. */
function llmManifest(): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  const manifest = structuredClone(base.manifest) as AgentManifest;
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      { id: 'draft', kind: 'llm', label: 'Draft', config: { prompt: 'Answer {{question}}', outputKey: 'answer' } },
      { id: 'done', kind: 'output', label: 'Done', config: { text: 'A: {{answer}}' } },
    ],
    edges: [
      { id: 'e1', from: 'start', fromPort: 'next', to: 'draft' },
      { id: 'e2', from: 'draft', fromPort: 'next', to: 'done' },
    ],
  };
  return manifest;
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  const app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentRouter({
    enabled: () => true,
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
  await testDb.close();
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function publishedAgentWithProfile(): Promise<{ agentId: string; profileVersionId: string }> {
  const created = await call('/api/agents', json('POST', { manifest: llmManifest() }));
  expect(created.status).toBe(201);
  const { agent } = await created.json() as { agent: { id: string } };
  const published = await call(`/api/agents/${agent.id}/publish`, json('POST', { revision: 1 }));
  expect(published.status).toBe(201);
  const profileRes = await call(`/api/agents/${agent.id}/profiles`, json('POST', { name: 'Eval', description: '' }));
  expect(profileRes.status).toBe(201);
  const { profile } = await profileRes.json() as { profile: { id: string } };
  const snapRes = await call(`/api/agents/${agent.id}/profiles/${profile.id}/versions`, json('POST', {}));
  expect(snapRes.status).toBe(201);
  const { profileVersion } = await snapRes.json() as { profileVersion: { id: string } };
  return { agentId: agent.id, profileVersionId: profileVersion.id };
}

async function datasetWithCases(agentId: string): Promise<string> {
  const created = await call(`/api/agents/${agentId}/evaluation-datasets`, json('POST', { name: 'Half passing' }));
  expect(created.status).toBe(201);
  const { dataset } = await created.json() as { dataset: { id: string } };
  for (const [name, needle] of [['passes', 'A: [simulated] Answer'], ['fails', 'NEVER-PRESENT-XYZ']] as const) {
    const kase = await call(`/api/agents/${agentId}/evaluation-datasets/${dataset.id}/cases`, json('POST', {
      name,
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: needle },
    }));
    expect(kase.status).toBe(201);
  }
  return dataset.id;
}

describe('evaluation suite routes (D10)', () => {
  it('creates, lists, updates and deletes a suite; runs snapshot its threshold', async () => {
    const { agentId, profileVersionId } = await publishedAgentWithProfile();
    const datasetId = await datasetWithCases(agentId);

    const created = await call(`/api/agents/${agentId}/evaluation-suites`, json('POST', {
      name: 'Release gate', passThreshold: 0.5, datasetIds: [datasetId],
    }));
    expect(created.status).toBe(201);
    const { suite } = await created.json() as { suite: { id: string; passThreshold: number; datasetIds: string[] } };
    expect(suite.passThreshold).toBe(0.5);
    expect(suite.datasetIds).toEqual([datasetId]);

    const listed = await call(`/api/agents/${agentId}/evaluation-suites`);
    expect(listed.status).toBe(200);
    const listedBody = await listed.json() as { suites: { id: string }[] };
    expect(listedBody.suites.some((row) => row.id === suite.id)).toBe(true);

    const runRes = await call(`/api/agents/${agentId}/evaluation-runs`, json('POST', {
      datasetId, profileVersionId, suiteId: suite.id,
    }));
    expect(runRes.status).toBe(201);
    const { run } = await runRes.json() as { run: { suiteId: string | null; threshold: number | null; thresholdMet: boolean | null; passRate: number | null } };
    expect(run).toMatchObject({ suiteId: suite.id, threshold: 0.5, thresholdMet: true, passRate: 0.5 });

    const updated = await call(`/api/agents/${agentId}/evaluation-suites/${suite.id}`, json('PUT', { passThreshold: 0.75 }));
    expect(updated.status).toBe(200);
    const updatedBody = await updated.json() as { suite: { passThreshold: number } };
    expect(updatedBody.suite.passThreshold).toBe(0.75);

    const removed = await call(`/api/agents/${agentId}/evaluation-suites/${suite.id}`, json('DELETE', {}));
    expect(removed.status).toBe(200);
    const gone = await call(`/api/agents/${agentId}/evaluation-suites/${suite.id}`);
    expect(gone.status).toBe(404);
  });

  it('refuses suite runs for unbound datasets and validates bodies', async () => {
    const { agentId, profileVersionId } = await publishedAgentWithProfile();
    const bound = await datasetWithCases(agentId);
    const other = await datasetWithCases(agentId);

    const created = await call(`/api/agents/${agentId}/evaluation-suites`, json('POST', {
      name: 'Bound one', passThreshold: 0.5, datasetIds: [bound],
    }));
    const { suite } = await created.json() as { suite: { id: string } };

    const unboundRun = await call(`/api/agents/${agentId}/evaluation-runs`, json('POST', {
      datasetId: other, profileVersionId, suiteId: suite.id,
    }));
    expect(unboundRun.status).toBe(404);

    const badBody = await call(`/api/agents/${agentId}/evaluation-suites`, json('POST', {
      name: 'Bad', passThreshold: 1.5, datasetIds: [bound],
    }));
    expect(badBody.status).toBe(400);

    const unauthenticated = await call(`/api/agents/${agentId}/evaluation-suites`, json('POST', {
      name: 'Nope', passThreshold: 0.5, datasetIds: [bound],
    }), null);
    expect(unauthenticated.status).toBe(401);
  });
});

describe('comparison review route (D11)', () => {
  it('records a human decision beside the machine verdict', async () => {
    const { db } = testDb;
    const { agentId, profileVersionId: baselineId } = await publishedAgentWithProfile();
    const datasetId = await datasetWithCases(agentId);
    // Seed a comparison row directly: comparison creation (execution)
    // is covered at service level; this test pins the review wire shape.
    // The second (candidate) profile version is created here rather than
    // borrowed from another test's workspace rows: with
    // --sequence.shuffle this test may run first, when no earlier
    // version exists to borrow.
    const candidateProfileRes = await call(`/api/agents/${agentId}/profiles`, json('POST', { name: 'Candidate', description: '' }));
    expect(candidateProfileRes.status).toBe(201);
    const { profile: candidateProfile } = await candidateProfileRes.json() as { profile: { id: string } };
    const candidateSnapRes = await call(`/api/agents/${agentId}/profiles/${candidateProfile.id}/versions`, json('POST', {}));
    expect(candidateSnapRes.status).toBe(201);
    const { profileVersion: candidateVersion } = await candidateSnapRes.json() as { profileVersion: { id: string } };
    const candidateId = candidateVersion.id;

    const agents = await (db.execute(sql`SELECT workspace_id FROM agents WHERE id = ${agentId}`) as Promise<{ rows?: Record<string, unknown>[] }>);
    const workspaceId = String((agents.rows ?? [])[0]?.workspace_id ?? '');
    expect(workspaceId).toBeTruthy();

    await db.execute(sql`INSERT INTO evaluation_comparisons (id, workspace_id, dataset_id, baseline_profile_version_id, candidate_profile_version_id, criteria_version, metrics, verdict, created_by)
      VALUES ('cmp-review-1', ${workspaceId}, ${datasetId}, ${baselineId}, ${candidateId}, 'plan05-v1', '{}'::jsonb, 'improved', 'supabase:a')`);

    const reviewRes = await call(`/api/agents/${agentId}/evaluation-comparisons/cmp-review-1/review`, json('POST', {
      decision: 'accepted', note: 'Looks good.',
    }));
    expect(reviewRes.status).toBe(200);
    const body = await reviewRes.json() as {
      comparison: { verdict: string; reviewerId: string | null; reviewDecision: string | null; reviewNote: string; reviewedAt: string | null };
    };
    expect(body.comparison.verdict).toBe('improved');
    expect(body.comparison.reviewerId).toBe('supabase:a');
    expect(body.comparison.reviewDecision).toBe('accepted');
    expect(body.comparison.reviewNote).toBe('Looks good.');
    expect(body.comparison.reviewedAt).toBeTruthy();

    const badDecision = await call(`/api/agents/${agentId}/evaluation-comparisons/cmp-review-1/review`, json('POST', {
      decision: 'shrug',
    }));
    expect(badDecision.status).toBe(400);
  });
});
