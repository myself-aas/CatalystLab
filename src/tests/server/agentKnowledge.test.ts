// @vitest-environment node
import { sql } from 'drizzle-orm';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentDb } from '../../../server/agents/db';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let testDb: AgentTestDb;

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2'), ('ws-3', 'org-1', 'Workspace 3')",
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-k-owner', 'ws-1', 'owner-1', 'owner'), ('mem-k-viewer', 'ws-1', 'viewer-1', 'viewer'),
     ('mem-k-owner2', 'ws-2', 'owner-2', 'owner'), ('mem-k-owner3', 'ws-3', 'owner-3', 'owner')
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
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
       VALUES ('ks-bad-kind', 'ws-1', 'Bad', 'epub', 'user-1')`,
    )).rejects.toThrow();
    await expect(exec(
      `INSERT INTO knowledge_sources (id, workspace_id, name, kind, status, created_by)
       VALUES ('ks-bad-status', 'ws-1', 'Bad', 'text', 'archived', 'user-1')`,
    )).rejects.toThrow();
  });

  it('agent memories are unique per (workspace, agent, key)', async () => {
    const insert = (id: string) => exec(
      `INSERT INTO agent_memories (id, workspace_id, agent_id, key, value, created_by)
       VALUES ('${id}', 'ws-1', 'agent-1', 'schema-tone', 'formal', 'user-1')`,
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
    // Self-sufficient seeds (the suite shuffles test order): profile,
    // profile version, and dataset rows the comparison references.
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
    await exec(
      `INSERT INTO evaluation_datasets (id, workspace_id, agent_id, name, created_by)
       VALUES ('ds-1', 'ws-1', 'agent-1', 'Smoke', 'user-1')
       ON CONFLICT (id) DO NOTHING`,
    );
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

import {
  chunkText, createKnowledgeSource, deleteKnowledgeSource, getKnowledgeSource, ingestSource,
  KnowledgeExtractionError, listKnowledgeSources, UnsupportedKnowledgeKindError, type KnowledgeQuotas,
} from '../../../server/agents/knowledge';
import type { Outcome } from '../../../server/agents/repository';

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

const SMALL_QUOTAS: KnowledgeQuotas = {
  maxSourceBytes: 200,
  maxChunksPerSource: 5,
  maxSourcesPerWorkspace: 3,
  maxWorkspaceBytes: 500,
};

describe('knowledge ingestion (Plan 05 Task 2)', () => {

  it('chunking is deterministic and respects the hard cap', () => {
    const text = `${'alpha '.repeat(160)}\n\n${'beta '.repeat(160)}`;
    expect(text.length).toBeGreaterThan(900);
    const first = chunkText(text);
    const second = chunkText(text);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(1);
    for (const chunk of first) expect(chunk.length).toBeLessThanOrEqual(900);
    expect(chunkText('')).toEqual([]);
    expect(chunkText('  \n\n  ')).toEqual([]);
    expect(chunkText('short')).toEqual(['short']);
  });

  it('create → ingest → ready with provenance; re-ingest replaces chunks', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Help docs', kind: 'markdown' }));
    expect(source.status).toBe('pending');
    const document = `# Password resets\n\n${'Passwords reset in account settings. '.repeat(16)}\n\n${'Second paragraph about billing cycles. '.repeat(16)}`;
    const bigQuotas: KnowledgeQuotas = { ...SMALL_QUOTAS, maxSourceBytes: 5000, maxWorkspaceBytes: 100000 };
    const ingested = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'markdown', text: document }, bigQuotas));
    expect(ingested.status).toBe('ready');
    expect(ingested.chunkCount).toBeGreaterThanOrEqual(2);
    expect(ingested.byteSize).toBe(Buffer.byteLength(document, 'utf8'));

    const chunks = await rows(db, sql`SELECT chunk_index, content_hash FROM knowledge_chunks WHERE source_id = ${source.id} ORDER BY chunk_index`);
    expect(chunks).toHaveLength(ingested.chunkCount);
    expect(chunks[0].content_hash).toMatch(/^[0-9a-f]{64}$/);

    const again = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'text', text: 'Only paragraph.' }, bigQuotas));
    expect(again.chunkCount).toBe(1);
    const after = await rows(db, sql`SELECT chunk_index FROM knowledge_chunks WHERE source_id = ${source.id}`);
    expect(after).toHaveLength(1);
  });

  it('HTML ingestion strips tags and script content', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Web page', kind: 'html' }));
    ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, {
      kind: 'html',
      text: '<html><head><style>.x{}</style></head><body><h1>Title</h1><script>evil()</script><p>Hello &amp; goodbye</p></body></html>',
    }, { ...SMALL_QUOTAS, maxWorkspaceBytes: 10_000_000 }));
    const chunks = await rows(db, sql`SELECT text FROM knowledge_chunks WHERE source_id = ${source.id}`);
    const joined = chunks.map((c) => String(c.text)).join('\n');
    expect(joined).toContain('Title');
    expect(joined).toContain('Hello & goodbye');
    expect(joined).not.toContain('evil');
    expect(joined).not.toContain('<p>');
  });

  it('unsupported kinds (epub) are refused with a typed error', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Binary', kind: 'text' }));
    await expect(ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'epub' as never, text: 'x' }, SMALL_QUOTAS))
      .rejects.toBeInstanceOf(UnsupportedKnowledgeKindError);
  });

  it('quotas: per-source bytes and chunk count refuse with limit and store nothing', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Quota', kind: 'text' }));
    const tooBig = await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'text', text: 'a'.repeat(201) }, SMALL_QUOTAS);
    expect(tooBig.kind).toBe('limit');
    const afterBytes = await rows(db, sql`SELECT status, chunk_count FROM knowledge_sources WHERE id = ${source.id}`);
    expect(afterBytes[0]).toMatchObject({ status: 'pending', chunk_count: 0 });

    const manyParagraphs = Array.from({ length: 9 }, (_, i) => `para-${i} ${'x'.repeat(593)}`).join('\n\n');
    const chunkQuotas: KnowledgeQuotas = { ...SMALL_QUOTAS, maxSourceBytes: 100000, maxWorkspaceBytes: 10_000_000 };
    const tooManyChunks = await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'text', text: manyParagraphs }, chunkQuotas);
    expect(tooManyChunks.kind).toBe('limit');
    const afterChunks = await rows(db, sql`SELECT chunk_count FROM knowledge_sources WHERE id = ${source.id}`);
    expect(afterChunks[0].chunk_count).toBe(0);
  });

  it('quotas: workspace source count and total bytes', async () => {
    const { db } = testDb;
    // Isolated workspace (ws-3): other tests also create ws-2 sources, and
    // the suite shuffles test order — counts must start from zero here.
    const first = ok(await createKnowledgeSource(db, 'owner-3', 'ws-3', { name: 'One', kind: 'text' }));
    ok(await createKnowledgeSource(db, 'owner-3', 'ws-3', { name: 'Two', kind: 'text' }));
    ok(await createKnowledgeSource(db, 'owner-3', 'ws-3', { name: 'Three', kind: 'text' }));
    const fourth = await createKnowledgeSource(db, 'owner-3', 'ws-3', { name: 'Four', kind: 'text' }, SMALL_QUOTAS);
    expect(fourth.kind).toBe('limit');

    // Workspace bytes (SMALL_QUOTAS maxWorkspaceBytes=500, per-source 200):
    // two 190-byte ingests fit (380); a third would make 570 > 500 → limit.
    ok(await ingestSource(db, 'owner-3', 'ws-3', first.id, { kind: 'text', text: 'a'.repeat(190) }, SMALL_QUOTAS));
    const listed = ok(await listKnowledgeSources(db, 'owner-3', 'ws-3'));
    const second = listed.find((s) => s.name === 'Two');
    const third = listed.find((s) => s.name === 'Three');
    if (!second || !third) throw new Error('seed sources missing');
    ok(await ingestSource(db, 'owner-3', 'ws-3', second.id, { kind: 'text', text: 'b'.repeat(190) }, SMALL_QUOTAS));
    const over = await ingestSource(db, 'owner-3', 'ws-3', third.id, { kind: 'text', text: 'c'.repeat(190) }, SMALL_QUOTAS);
    expect(over.kind).toBe('limit');
  });

  it('tenant scoping: foreign ids are missing; viewer cannot mutate; delete hides the source', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Scoped', kind: 'text' }));
    expect(await getKnowledgeSource(db, 'owner-2', 'ws-2', source.id)).toEqual({ kind: 'missing' });
    expect(await ingestSource(db, 'owner-2', 'ws-2', source.id, { kind: 'text', text: 'x' }, SMALL_QUOTAS)).toEqual({ kind: 'missing' });
    expect(await createKnowledgeSource(db, 'viewer-1', 'ws-1', { name: 'Nope', kind: 'text' })).toEqual({ kind: 'forbidden' });
    expect(await ingestSource(db, 'viewer-1', 'ws-1', source.id, { kind: 'text', text: 'x' }, SMALL_QUOTAS)).toEqual({ kind: 'forbidden' });
    expect((await deleteKnowledgeSource(db, 'owner-1', 'ws-1', source.id)).kind).toBe('ok');
    expect(await getKnowledgeSource(db, 'owner-1', 'ws-1', source.id)).toEqual({ kind: 'missing' });
    const listed = ok(await listKnowledgeSources(db, 'owner-1', 'ws-1'));
    expect(listed.some((s) => s.id === source.id)).toBe(false);
  });

  it('audit rows never contain document text', async () => {
    const { db } = testDb;
    const marker = 'UNIQUE-MARKER-XYZZY-98765';
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Audited', kind: 'text' }));
    ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'text', text: `marker ${marker} here` }, { ...SMALL_QUOTAS, maxWorkspaceBytes: 10_000_000 }));
    const audits = await rows(db, sql`SELECT detail::text AS d FROM audit_events WHERE workspace_id = 'ws-1' AND action LIKE 'knowledge.%'`);
    expect(audits.length).toBeGreaterThan(0);
    for (const row of audits) expect(String(row.d)).not.toContain(marker);
  });
});

import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentManifest } from '../../agents/manifest';
import { stubModel } from '../../../server/agents/models';
import { mockTools } from '../../../server/agents/tools';
import { advanceRun, startRun, type RuntimeDeps } from '../../../server/agents/runtime';
import { getRunRecord } from '../../../server/agents/runRepository';
import { createLexicalRetriever, RETRIEVAL_HIT_LIMIT } from '../../../server/agents/knowledge';

const RETRIEVAL_QUOTAS: KnowledgeQuotas = {
  maxSourceBytes: 100000,
  maxChunksPerSource: 50,
  maxSourcesPerWorkspace: 50,
  maxWorkspaceBytes: 1000000,
};

function retrievalManifest(sourceId: string): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  const manifest = structuredClone(base.manifest) as AgentManifest;
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      { id: 'lookup', kind: 'retrieval', label: 'Lookup', config: { sourceId, query: '{{question}}', outputKey: 'hits' } },
      { id: 'done', kind: 'output', label: 'Done', config: { text: 'HITS:{{hits}}' } },
    ],
    edges: [
      { id: 'e1', from: 'start', fromPort: 'next', to: 'lookup' },
      { id: 'e2', from: 'lookup', fromPort: 'next', to: 'done' },
    ],
  };
  manifest.knowledge = { sourceIds: [] };
  return manifest;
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

async function runRetrieval(
  manifest: AgentManifest, input: Record<string, string>, deps: RuntimeDeps,
  workspaceId = 'ws-1', agentId = 'agent-1',
) {
  const runId = await startRun(deps, {
    workspaceId, agentId, version: null, manifest, startedBy: 'owner-1', input,
  });
  const status = await advanceRun(deps, runId);
  const record = await getRunRecord(testDb.db, runId);
  if (!record) throw new Error('run missing');
  return { runId, status, record };
}

describe('lexical retrieval + runtime node (Plan 05 Task 3)', () => {
  it('ranks by capped term frequency with chunk-index tie-break', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Ranking', kind: 'text' }));
    const filler = 'filler '.repeat(80);
    const document = [
      `password password password reset ${filler}`, // score 4 for "password reset"
      `password reset reset ${filler}`, // score 3
      `billing invoices payments ${filler}`, // score 0 — excluded
    ].join('\n\n');
    const ingested = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'text', text: document }, RETRIEVAL_QUOTAS));
    expect(ingested.chunkCount).toBe(3);

    const retriever = createLexicalRetriever(db);
    const hits = await retriever.retrieve({ workspaceId: 'ws-1', sourceId: source.id, query: 'Password RESET', limit: RETRIEVAL_HIT_LIMIT });
    if (!hits) throw new Error('expected hits');
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ chunkIndex: 0, score: 4 });
    expect(hits[1]).toMatchObject({ chunkIndex: 1, score: 3 });

    const none = await retriever.retrieve({ workspaceId: 'ws-1', sourceId: source.id, query: 'zzzqqq', limit: RETRIEVAL_HIT_LIMIT });
    expect(none).toEqual([]);
    const limited = await retriever.retrieve({ workspaceId: 'ws-1', sourceId: source.id, query: 'password', limit: 1 });
    expect(limited).toHaveLength(1);
  });

  it('retrieval node writes citations into state and the run succeeds', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Runtime docs', kind: 'text' }));
    ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, {
      kind: 'text',
      text: 'Passwords reset in account settings under security.',
    }, RETRIEVAL_QUOTAS));
    const { status, record } = await runRetrieval(
      retrievalManifest(source.id), { question: 'password reset' }, runtimeDeps(),
    );
    expect(status).toBe('succeeded');
    expect(record.state.hits).toContain(`[${source.id}:0]`);
    expect(record.state.hits).toContain('Passwords reset in account settings');
    expect(record.output).toContain(`[${source.id}:0]`);
  });

  it('retrieval node fails closed: foreign source, deleted source, unwired retriever', async () => {
    const { db } = testDb;
    // Foreign: source lives in ws-2, run executes in ws-1.
    const foreign = ok(await createKnowledgeSource(db, 'owner-2', 'ws-2', { name: 'Foreign', kind: 'text' }));
    ok(await ingestSource(db, 'owner-2', 'ws-2', foreign.id, { kind: 'text', text: 'password reset foreign' }, RETRIEVAL_QUOTAS));
    const foreignRun = await runRetrieval(
      retrievalManifest(foreign.id), { question: 'password reset' }, runtimeDeps(),
    );
    expect(foreignRun.status).toBe('failed');
    expect(foreignRun.record.errorMessage).toContain('Retrieval');

    // Deleted source.
    const doomed = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Doomed', kind: 'text' }));
    ok(await ingestSource(db, 'owner-1', 'ws-1', doomed.id, { kind: 'text', text: 'password reset doomed' }, RETRIEVAL_QUOTAS));
    ok(await deleteKnowledgeSource(db, 'owner-1', 'ws-1', doomed.id));
    const deletedRun = await runRetrieval(
      retrievalManifest(doomed.id), { question: 'password reset' }, runtimeDeps(),
    );
    expect(deletedRun.status).toBe('failed');

    // Unwired retriever — never a silent empty success.
    const ok1 = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Wired target', kind: 'text' }));
    ok(await ingestSource(db, 'owner-1', 'ws-1', ok1.id, { kind: 'text', text: 'password reset wired' }, RETRIEVAL_QUOTAS));
    const unwired = runtimeDeps({ retriever: undefined });
    const unwiredRun = await runRetrieval(
      retrievalManifest(ok1.id), { question: 'password reset' }, unwired,
    );
    expect(unwiredRun.status).toBe('failed');
    expect(unwiredRun.record.errorMessage).toContain('Retrieval');
  });

  it('no matching terms yields an empty result and the run still succeeds', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Empty hits', kind: 'text' }));
    ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'text', text: 'completely different content' }, RETRIEVAL_QUOTAS));
    const { status, record } = await runRetrieval(
      retrievalManifest(source.id), { question: 'zzzqqq nomatch' }, runtimeDeps(),
    );
    expect(status).toBe('succeeded');
    expect(record.state.hits).toBe('');
    expect(record.output).toBe('HITS:');
  });
});

import {
  createDbMemoryLoader, deleteMemory, getMemory, listMemories, putMemory,
} from '../../../server/agents/knowledge';

describe('scoped agent memory (Plan 05 Task 4)', () => {
  const t0 = new Date('2026-12-31T00:00:00.000Z');
  const at = (offsetSeconds: number) => () => new Date(t0.getTime() + offsetSeconds * 1000);

  it('put/get/list/delete round-trips and upserts on key', async () => {
    const { db } = testDb;
    const put = ok(await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'tone', value: 'formal' }, at(0)));
    expect(put.key).toBe('tone');
    expect(put.value).toBe('formal');
    expect(put.expiresAt).not.toBeNull();

    ok(await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'tone', value: 'casual' }, at(1)));
    const got = ok(await getMemory(db, 'owner-1', 'ws-1', 'agent-1', 'tone', at(2)));
    expect(got.value).toBe('casual');
    const listed = ok(await listMemories(db, 'owner-1', 'ws-1', 'agent-1', at(2)));
    expect(listed.filter((m) => m.key === 'tone')).toHaveLength(1);

    expect((await deleteMemory(db, 'owner-1', 'ws-1', 'agent-1', 'tone')).kind).toBe('ok');
    expect(await getMemory(db, 'owner-1', 'ws-1', 'agent-1', 'tone', at(3))).toEqual({ kind: 'missing' });
  });

  it('expired entries read as missing and are purged lazily', async () => {
    const { db } = testDb;
    ok(await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'session-note', value: 'short-lived', ttlSeconds: 60 }, at(0)));
    expect((await getMemory(db, 'owner-1', 'ws-1', 'agent-1', 'session-note', at(30))).kind).toBe('ok');
    expect(await getMemory(db, 'owner-1', 'ws-1', 'agent-1', 'session-note', at(61))).toEqual({ kind: 'missing' });
    const remaining = await rows(db, sql`SELECT id FROM agent_memories WHERE workspace_id = 'ws-1' AND agent_id = 'agent-1' AND key = 'session-note'`);
    expect(remaining).toHaveLength(0);
  });

  it('viewer cannot mutate; foreign workspace/agent and unknown agent are missing', async () => {
    const { db } = testDb;
    expect(await putMemory(db, 'viewer-1', 'ws-1', 'agent-1', { key: 'x', value: 'y' }, at(0))).toEqual({ kind: 'forbidden' });
    expect(await deleteMemory(db, 'viewer-1', 'ws-1', 'agent-1', 'x')).toEqual({ kind: 'forbidden' });
    ok(await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'scoped-key', value: 'v' }, at(0)));
    expect(await getMemory(db, 'owner-2', 'ws-2', 'agent-1', 'scoped-key', at(1))).toEqual({ kind: 'missing' });
    expect(await putMemory(db, 'owner-1', 'ws-1', 'no-such-agent', { key: 'x', value: 'y' }, at(0))).toEqual({ kind: 'missing' });
    expect(await getMemory(db, 'viewer-1', 'ws-1', 'agent-1', 'scoped-key', at(1))).toMatchObject({ kind: 'ok' });
  });

  it('invalid keys and oversized values are refused', async () => {
    const { db } = testDb;
    expect((await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'bad key!', value: 'y' }, at(0))).kind).toBe('invalid');
    expect((await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'ok-key', value: 'a'.repeat(10001) }, at(0))).kind).toBe('limit');
  });

  it('scoped-mode runs preload memory.<key> without clobbering explicit input', async () => {
    const { db } = testDb;
    ok(await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'tone', value: 'formal' }, at(0)));
    const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
    if (!base) throw new Error('template missing');
    const manifest = structuredClone(base.manifest) as AgentManifest;
    manifest.memory = { mode: 'scoped' };
    manifest.workflow = {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: [] } },
        { id: 'done', kind: 'output', label: 'Tone', config: { text: 'tone={{memory.tone}}' } },
      ],
      edges: [{ id: 'e1', from: 'start', fromPort: 'next', to: 'done' }],
    };
    const deps: RuntimeDeps = runtimeDeps({
      now: at(10),
      memoryLoader: createDbMemoryLoader(db),
    });
    const preloaded = await runRetrieval(manifest, {}, deps);
    expect(preloaded.status).toBe('succeeded');
    expect(preloaded.record.output).toBe('tone=formal');

    const explicit = await runRetrieval(manifest, { 'memory.tone': 'explicit' }, deps);
    expect(explicit.status).toBe('succeeded');
    expect(explicit.record.output).toBe('tone=explicit');
  });

  it('non-scoped runs do not preload, and expired entries never preload', async () => {
    const { db } = testDb;
    ok(await putMemory(db, 'owner-1', 'ws-1', 'agent-1', { key: 'ephemeral', value: 'gone', ttlSeconds: 60 }, at(0)));
    const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
    if (!base) throw new Error('template missing');

    const scoped = structuredClone(base.manifest) as AgentManifest;
    scoped.memory = { mode: 'scoped' };
    scoped.workflow = {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: [] } },
        { id: 'done', kind: 'output', label: 'Eph', config: { text: 'eph={{memory.ephemeral}}' } },
      ],
      edges: [{ id: 'e1', from: 'start', fromPort: 'next', to: 'done' }],
    };
    const lateDeps: RuntimeDeps = runtimeDeps({ now: at(120), memoryLoader: createDbMemoryLoader(db) });
    const expired = await runRetrieval(scoped, {}, lateDeps);
    expect(expired.status).toBe('failed'); // missing_value: expired entry not preloaded

    const noneMode = structuredClone(scoped);
    noneMode.memory = { mode: 'none' };
    const earlyDeps: RuntimeDeps = runtimeDeps({ now: at(10), memoryLoader: createDbMemoryLoader(db) });
    const notPreloaded = await runRetrieval(noneMode, {}, earlyDeps);
    expect(notPreloaded.status).toBe('failed');
  });
});

// Minimal hand-built fixtures (Slice A): a one-page PDF and a two-paragraph
// DOCX, built once and pinned as base64 so the tests stay self-contained.
const PDF_B64 = 'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCA2NiA+PgpzdHJlYW0KQlQgL0YxIDI0IFRmIDcyIDczMCBUZCAoUXVhcnRlcmx5IHN1cHBvcnQgc3VtbWFyeSBmcm9tIFBERi4pIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKNSAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAwMDAwMDI0MSAwMDAwMCBuIAowMDAwMDAwMzU3IDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNDI3CiUlRU9GCg==';
const DOCX_B64 = 'UEsDBBQAAAAIAGmCn115bjPX6AAAAK0BAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbH1QyU7DMBD9FWuuKHHggBCK0wPLETiUDxjZk8SqN3nc0v49Tlt6QIXjzFv1+tXeO7GjzDYGBbdtB4KCjsaGScHn+rV5AMEFg0EXAyk4EMNq6NeHRCyqNrCCuZT0KCXrmTxyGxOFiowxeyz1zJNMqDc4kbzrunupYygUSlMWDxj6Zxpx64p42df3qUcmxyCeTsQlSwGm5KzGUnG5C+ZXSnNOaKvyyOHZJr6pBJBXExbk74Cz7r0Ok60h8YG5vKGvLPkVs5Em6q2vyvZ/mys94zhaTRf94pZy1MRcF/euvSAebfjpL49zD99QSwMEFAAAAAgAaYKfXZv9N+qtAAAAKQEAAAsAAABfcmVscy8ucmVsc43POw7CMAwG4KtE3mlaBoRQ0y4IqSsqB7ASN61oHkrCo7cnAwNFDIy2f3+W6/ZpZnanECdnBVRFCYysdGqyWsClP232wGJCq3B2lgQsFKFt6jPNmPJKHCcfWTZsFDCm5A+cRzmSwVg4TzZPBhcMplwGzT3KK2ri27Lc8fBpwNpknRIQOlUB6xdP/9huGCZJRydvhmz6ceIrkWUMmpKAhwuKq3e7yCzwpuarF5sXUEsDBBQAAAAIAGmCn112bQ/80AAAADQBAAARAAAAd29yZC9kb2N1bWVudC54bWxtj8FKxEAMhl8lzN1O9SBS2u5B8SqigtfsTHZb7EyGTLq1b++MIIJ4+X5Cwkf+/vAZFriQ5JnjYK6b1gBFx36O58G8vT5e3RnIitHjwpEGs1M2h7HfOs9uDRQViiDmbhvMpJo6a7ObKGBuOFEsuxNLQC2jnO3G4pOwo5yLPyz2pm1vbcA5mqo8st9rpgqp0PF5RVGSZYe8psSiJUNA2eEkHODh6f696W29rJRvpr+SF3IcPSQUPAumCfDIq4LO7oMULryUJvk/jf15yv4WHr8AUEsBAhQDFAAAAAgAaYKfXXluM9foAAAArQEAABMAAAAAAAAAAAAAAIABAAAAAFtDb250ZW50X1R5cGVzXS54bWxQSwECFAMUAAAACABpgp9dm/036q0AAAApAQAACwAAAAAAAAAAAAAAgAEZAQAAX3JlbHMvLnJlbHNQSwECFAMUAAAACABpgp9ddm0P/NAAAAA0AQAAEQAAAAAAAAAAAAAAgAHvAQAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAMAAwC5AAAA7gIAAAAA';

// Image-only ("scanned") PDF fixture: one page whose only content is a
// raster image of the given lines (drawn with @napi-rs/canvas, embedded
// as a FlateDecode DeviceRGB XObject). No embedded text — ingestion can
// only succeed via the OCR fallback.
async function buildScannedPdfB64(lines: string[]): Promise<string> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const W = 900;
  const H = 220;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgb(255, 255, 255)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgb(17, 17, 17)';
  ctx.font = '42px sans-serif';
  lines.forEach((line, index) => {
    ctx.fillText(line, 30, 90 + index * 70);
  });
  const rgba = ctx.getImageData(0, 0, W, H).data;
  const rgb = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i += 1) {
    rgb[i * 3] = rgba[i * 4] ?? 255;
    rgb[i * 3 + 1] = rgba[i * 4 + 1] ?? 255;
    rgb[i * 3 + 2] = rgba[i * 4 + 2] ?? 255;
  }
  const flate = deflateSync(rgb);
  const content = 'q\n' + `${W} 0 0 ${H} 0 0 cm\n/Im1 Do\nQ\n`;
  const bodies = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 'latin1'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>`, 'latin1'),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), Buffer.from(content, 'latin1'), Buffer.from('endstream', 'latin1')]),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${flate.length} >>\nstream\n`, 'latin1'),
      flate,
      Buffer.from('\nendstream', 'latin1'),
    ]),
  ];
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [];
  bodies.forEach((body, index) => {
    offsets.push(chunks.reduce((n, c) => n + c.length, 0));
    chunks.push(Buffer.from(`${index + 1} 0 obj\n`, 'latin1'));
    chunks.push(body);
    chunks.push(Buffer.from('\nendobj\n', 'latin1'));
  });
  const xrefStart = chunks.reduce((n, c) => n + c.length, 0);
  let xref = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((off) => { xref += `${String(off).padStart(10, '0')} 00000 n \n`; });
  xref += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks).toString('base64');
}

describe('binary knowledge ingestion (Slice A: PDF/DOCX)', () => {
  const binaryQuotas: KnowledgeQuotas = {
    maxSourceBytes: 100_000, maxChunksPerSource: 50, maxSourcesPerWorkspace: 1000, maxWorkspaceBytes: 10_000_000,
  };

  it('PDF: extracts text into chunks; byteSize is the decoded length', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Report PDF', kind: 'pdf' }, binaryQuotas));
    const ingested = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'pdf', contentBase64: PDF_B64 }, binaryQuotas));
    expect(ingested.status).toBe('ready');
    expect(ingested.kind).toBe('pdf');
    expect(ingested.byteSize).toBe(Buffer.from(PDF_B64, 'base64').length);
    expect(ingested.chunkCount).toBeGreaterThanOrEqual(1);
    const chunks = await rows(db, sql`SELECT text FROM knowledge_chunks WHERE source_id = ${source.id}`);
    expect(chunks.map((c) => String(c.text)).join('\n')).toContain('Quarterly support summary from PDF');
  });

  it('DOCX: extracts both paragraphs', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Report DOCX', kind: 'docx' }, binaryQuotas));
    const ingested = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'docx', contentBase64: DOCX_B64 }, binaryQuotas));
    expect(ingested.status).toBe('ready');
    expect(ingested.byteSize).toBe(Buffer.from(DOCX_B64, 'base64').length);
    const chunks = await rows(db, sql`SELECT text FROM knowledge_chunks WHERE source_id = ${source.id}`);
    const joined = chunks.map((c) => String(c.text)).join('\n');
    expect(joined).toContain('Quarterly support summary from DOCX');
    expect(joined).toContain('Second paragraph about ticket volumes');
  });

  it('scanned PDF: image-only page is OCRed into chunks', async () => {
    const { db } = testDb;
    const scannedB64 = await buildScannedPdfB64(['Scanned page OCR works', 'second line here']);
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Scan PDF', kind: 'pdf' }, binaryQuotas));
    const ingested = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'pdf', contentBase64: scannedB64 }, binaryQuotas));
    expect(ingested.status).toBe('ready');
    expect(ingested.chunkCount).toBeGreaterThanOrEqual(1);
    const chunks = await rows(db, sql`SELECT text FROM knowledge_chunks WHERE source_id = ${source.id}`);
    const joined = chunks.map((c) => String(c.text)).join(' ').replace(/\s+/g, ' ');
    expect(joined).toContain('Scanned page OCR works');
    expect(joined).toContain('second line here');
  });

  it('blank scanned PDF: OCR finds nothing; source is ready with zero chunks', async () => {
    const { db } = testDb;
    const blankB64 = await buildScannedPdfB64([]);
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Blank scan', kind: 'pdf' }, binaryQuotas));
    const ingested = ok(await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'pdf', contentBase64: blankB64 }, binaryQuotas));
    expect(ingested.status).toBe('ready');
    expect(ingested.chunkCount).toBe(0);
  });

  it('invalid base64 is refused with a typed error and stores nothing', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Bad b64', kind: 'pdf' }, binaryQuotas));
    await expect(ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'pdf', contentBase64: '!!!not-base64!!!' }, binaryQuotas))
      .rejects.toBeInstanceOf(KnowledgeExtractionError);
    const after = await rows(db, sql`SELECT status, chunk_count FROM knowledge_sources WHERE id = ${source.id}`);
    expect(after[0]).toMatchObject({ status: 'pending', chunk_count: 0 });
  });

  it('corrupt PDF bytes are refused; source stays pending with no chunks', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Corrupt', kind: 'pdf' }, binaryQuotas));
    const garbage = Buffer.from('this is not a pdf document', 'utf8').toString('base64');
    await expect(ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'pdf', contentBase64: garbage }, binaryQuotas))
      .rejects.toBeInstanceOf(KnowledgeExtractionError);
    const after = await rows(db, sql`SELECT status, chunk_count FROM knowledge_sources WHERE id = ${source.id}`);
    expect(after[0]).toMatchObject({ status: 'pending', chunk_count: 0 });
  });

  it('decoded bytes count against the per-source quota', async () => {
    const { db } = testDb;
    const source = ok(await createKnowledgeSource(db, 'owner-1', 'ws-1', { name: 'Quota PDF', kind: 'pdf' }, binaryQuotas));
    const outcome = await ingestSource(db, 'owner-1', 'ws-1', source.id, { kind: 'pdf', contentBase64: PDF_B64 }, SMALL_QUOTAS);
    expect(outcome.kind).toBe('limit');
  });
});
