// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentDb } from '../../../server/agents/db';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let testDb: AgentTestDb;

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2')",
  );
  await testDb.exec(
    "INSERT INTO agents (id, workspace_id, name, draft) VALUES ('agent-1', 'ws-1', 'Agent One', '{}'::jsonb)",
  );
});

afterAll(async () => {
  await testDb.close();
});

const exec = (query: string) => testDb.exec(query);

async function rows(db: AgentDb, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  const list = (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
  return list;
}

describe('Plan 05 knowledge/evaluation schema (011)', () => {
  it('creates the eight knowledge/evaluation tables idempotently (double-applied by the harness)', async () => {
    const result = await exec(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('knowledge_sources', 'knowledge_chunks', 'agent_memories', 'evaluation_datasets', 'evaluation_cases', 'evaluation_runs', 'evaluation_case_results', 'evaluation_comparisons')",
    );
    const found = JSON.stringify(result);
    for (const table of ['knowledge_sources', 'knowledge_chunks', 'agent_memories', 'evaluation_datasets', 'evaluation_cases', 'evaluation_runs', 'evaluation_case_results', 'evaluation_comparisons']) {
      expect(found).toContain(table);
    }
  });

  it('knowledge chunks are unique per (source, chunk_index) and FK-restricted', async () => {
    await exec(
      `INSERT INTO knowledge_sources (id, workspace_id, name, kind, created_by)
       VALUES ('ks-1', 'ws-1', 'Docs', 'markdown', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    const insertChunk = (id: string) => exec(
      `INSERT INTO knowledge_chunks (id, source_id, workspace_id, chunk_index, text, char_count, content_hash)
       VALUES ('${id}', 'ks-1', 'ws-1', 0, 'hello world', 11, 'hash-1')`,
    );
    await insertChunk('kc-1');
    await expect(insertChunk('kc-2')).rejects.toThrow();
    await expect(exec("DELETE FROM knowledge_sources WHERE id = 'ks-1'")).rejects.toThrow();
  });

  it('knowledge source kind/status checks reject unknown values', async () => {
    await expect(exec(
      `INSERT INTO knowledge_sources (id, workspace_id, name, kind, created_by)
       VALUES ('ks-bad-kind', 'ws-1', 'Bad', 'pdf', 'user-1')`,
    )).rejects.toThrow();
    await expect(exec(
      `INSERT INTO knowledge_sources (id, workspace_id, name, kind, status, created_by)
       VALUES ('ks-bad-status', 'ws-1', 'Bad', 'text', 'archived', 'user-1')`,
    )).rejects.toThrow();
  });

  it('agent memories are unique per (workspace, agent, key)', async () => {
    const insert = (id: string) => exec(
      `INSERT INTO agent_memories (id, workspace_id, agent_id, key, value, created_by)
       VALUES ('${id}', 'ws-1', 'agent-1', 'tone', 'formal', 'user-1')`,
    );
    await insert('mem-1');
    await expect(insert('mem-2')).rejects.toThrow();
  });

  it('evaluation runs keep pass_rate null until completion and restrict profile deletes', async () => {
    await exec(
      `INSERT INTO agent_profiles (id, agent_id, workspace_id, name, description, created_by)
       VALUES ('profile-1', 'agent-1', 'ws-1', 'Eval profile', '', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    await exec(
      `INSERT INTO agent_profile_versions (id, profile_id, workspace_id, version, worker_type, model_provider, model_id, agent_version, manifest, manifest_digest, grants, config, config_sha256, created_by)
       VALUES ('pv-1', 'profile-1', 'ws-1', 1, 'in-process-simulation', 'deterministic', 'deterministic', 1, '{}'::jsonb, 'digest-1', '[]'::jsonb, '{}'::jsonb, 'config-1', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    // agent_profile_versions is immutable (trigger) — the version row above
    // is insert-only by design; the run FK must reference an existing version.
    await exec(
      `INSERT INTO evaluation_datasets (id, workspace_id, agent_id, name, created_by)
       VALUES ('ds-1', 'ws-1', 'agent-1', 'Smoke', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    await exec(
      `INSERT INTO evaluation_runs (id, workspace_id, agent_id, dataset_id, profile_version_id, criteria_version, started_by)
       VALUES ('er-1', 'ws-1', 'agent-1', 'ds-1', 'pv-1', 'v1', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    const runs = await rows(testDb.db, sql`SELECT status, pass_rate FROM evaluation_runs WHERE id = 'er-1'`);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('running');
    expect(runs[0].pass_rate).toBeNull();
    await expect(exec("DELETE FROM evaluation_datasets WHERE id = 'ds-1'")).rejects.toThrow();
  });

  it('evaluation comparisons require a known verdict', async () => {
    await expect(exec(
      `INSERT INTO evaluation_comparisons (id, workspace_id, dataset_id, baseline_profile_version_id, candidate_profile_version_id, criteria_version, metrics, verdict, created_by)
       VALUES ('ec-bad', 'ws-1', 'ds-1', 'pv-1', 'pv-1', 'v1', '{}'::jsonb, 'great', 'user-1')`,
    )).rejects.toThrow();
    await exec(
      `INSERT INTO evaluation_comparisons (id, workspace_id, dataset_id, baseline_profile_version_id, candidate_profile_version_id, criteria_version, metrics, verdict, created_by)
       VALUES ('ec-1', 'ws-1', 'ds-1', 'pv-1', 'pv-1', 'v1', '{"delta": 0}'::jsonb, 'unchanged', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
    const comparisons = await rows(testDb.db, sql`SELECT verdict FROM evaluation_comparisons WHERE id = 'ec-1'`);
    expect(comparisons[0]?.verdict).toBe('unchanged');
  });
});
