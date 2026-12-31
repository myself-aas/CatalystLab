// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import {
  archiveAgent, createAgent, ensurePersonalWorkspace, getAgent, listAgents,
  listVersions, publishAgent, restoreVersion, saveDraft, type Outcome,
} from '../../../server/agents/repository';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`no template ${id}`);
  return structuredClone(found.manifest);
}

let testDb: AgentTestDb;

beforeEach(async () => {
  testDb = await createAgentTestDb();
});

afterEach(async () => {
  await testDb.close();
});

describe('agent repository tenancy', () => {
  it('hides another tenant’s agent from every operation', async () => {
    const { db } = testDb;
    const mine = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    for (const outcome of [
      await getAgent(db, 'supabase:b', mine.id),
      await saveDraft(db, 'supabase:b', mine.id, mine.manifest, 1),
      await publishAgent(db, 'supabase:b', mine.id, 1),
      await listVersions(db, 'supabase:b', mine.id),
      await restoreVersion(db, 'supabase:b', mine.id, 1, 1),
      await archiveAgent(db, 'supabase:b', mine.id),
    ]) expect(outcome).toEqual({ kind: 'missing' });
    expect(await listAgents(db, 'supabase:b')).toEqual([]);
  });

  it('refuses to change a published version', async () => {
    const { db, exec } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await publishAgent(db, 'supabase:a', agent.id, 1);
    await expect(exec(`UPDATE agent_versions SET version = 9`)).rejects.toThrow(/immutable/);
    await expect(exec(`DELETE FROM agent_versions`)).rejects.toThrow(/immutable/);
  });

  it('gives conflict on a stale revision and leaves the draft unchanged', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const renamed = template('support-triage');
    renamed.name = 'Renamed draft';
    expect(await saveDraft(db, 'supabase:a', agent.id, renamed, 99)).toEqual({ kind: 'conflict' });
    const after = ok(await getAgent(db, 'supabase:a', agent.id));
    expect(after.manifest.name).toBe('Support triage');
    expect(after.revision).toBe(1);
  });

  it('yields one ok and one conflict for two saves at the same revision', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const changed = template('support-triage');
    changed.name = 'Parallel save';
    const outcomes = await Promise.all([
      saveDraft(db, 'supabase:a', agent.id, changed, 1),
      saveDraft(db, 'supabase:a', agent.id, changed, 1),
    ]);
    expect(outcomes.map((o) => o.kind).sort()).toEqual(['conflict', 'ok']);
  });

  it('lets a viewer read but forbids writes', async () => {
    const { db, exec } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('membership-viewer', '${agent.workspaceId}', 'supabase:viewer', 'viewer')`);
    expect(ok(await getAgent(db, 'supabase:viewer', agent.id)).id).toBe(agent.id);
    expect(await saveDraft(db, 'supabase:viewer', agent.id, agent.manifest, 1)).toEqual({ kind: 'forbidden' });
    expect(await publishAgent(db, 'supabase:viewer', agent.id, 1)).toEqual({ kind: 'forbidden' });
    expect(await archiveAgent(db, 'supabase:viewer', agent.id)).toEqual({ kind: 'forbidden' });
  });

  it('restore creates a new draft revision and leaves versions unchanged', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    expect(ok(await publishAgent(db, 'supabase:a', agent.id, 1))).toEqual({ version: 1 });
    const changed = template('support-triage');
    changed.name = 'Changed after publish';
    const saved = ok(await saveDraft(db, 'supabase:a', agent.id, changed, 1));
    expect(saved.revision).toBe(2);
    const versionsBefore = ok(await listVersions(db, 'supabase:a', agent.id));
    const restored = ok(await restoreVersion(db, 'supabase:a', agent.id, 1, saved.revision));
    expect(restored.revision).toBe(3);
    expect(restored.manifest.name).toBe('Support triage');
    expect(ok(await listVersions(db, 'supabase:a', agent.id))).toEqual(versionsBefore);
  });

  it('returns the same personal workspace for two parallel calls', async () => {
    const { db } = testDb;
    const [first, second] = await Promise.all([
      ensurePersonalWorkspace(db, 'supabase:parallel'),
      ensurePersonalWorkspace(db, 'supabase:parallel'),
    ]);
    expect(first).toBe(second);
  });

  it('refuses the 51st active agent with limit', async () => {
    const { db } = testDb;
    for (let i = 0; i < 50; i++) {
      const manifest = template('support-triage');
      manifest.name = `Agent ${i + 1}`;
      ok(await createAgent(db, 'supabase:a', manifest));
    }
    expect(await createAgent(db, 'supabase:a', template('support-triage'))).toEqual({ kind: 'limit' });
    expect(await listAgents(db, 'supabase:a')).toHaveLength(50);
  }, 120_000);

  it('refuses to publish a manifest with an unreachable node as invalid', async () => {
    const { db } = testDb;
    const manifest = template('support-triage');
    manifest.workflow.nodes.push({ id: 'orphan', kind: 'llm', label: 'Orphan', config: { prompt: 'Hi', outputKey: 'orphan' } });
    const agent = ok(await createAgent(db, 'supabase:a', manifest));
    const outcome = await publishAgent(db, 'supabase:a', agent.id, 1);
    expect(outcome.kind).toBe('invalid');
    if (outcome.kind === 'invalid') {
      expect(outcome.issues).toContainEqual(expect.objectContaining({ code: 'unreachable', nodeId: 'orphan' }));
    }
  });

  it('writes one audit row per create, publish, restore and archive, without manifest text', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    ok(await publishAgent(db, 'supabase:a', agent.id, 1));
    ok(await restoreVersion(db, 'supabase:a', agent.id, 1, 1));
    ok(await archiveAgent(db, 'supabase:a', agent.id));
    const rows = await db.execute<{ action: string; detail: Record<string, unknown> }>(
      sql`select action, detail from audit_events order by created_at, action`,
    );
    const list = (rows as unknown as { rows?: unknown[] }).rows ?? rows;
    const actions = (list as { action: string }[]).map((r) => r.action);
    expect(actions.slice().sort()).toEqual(['agent.archived', 'agent.created', 'agent.published', 'agent.restored']);
    for (const row of list as { detail: Record<string, unknown> }[]) {
      expect(JSON.stringify(row.detail)).not.toContain('Support triage');
      expect(JSON.stringify(row.detail)).not.toContain('prompt');
    }
  });

  it('carries legacy lab_projects rows into projects across the Stage-1 rename migration', async () => {
    const { db, exec } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    // Simulate a pre-Stage-1 deployment: legacy table shape + a live row.
    await exec(`CREATE TABLE lab_projects (
      id text PRIMARY KEY, user_id text NOT NULL, name varchar(80) NOT NULL,
      framework varchar(24) NOT NULL, files jsonb NOT NULL,
      revision integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now())`);
    await exec(`INSERT INTO lab_projects (id, user_id, name, framework, files) VALUES ('project-1', 'supabase:a', 'Kept', 'react-vite', '{}')`);
    const dir = path.resolve('server/db');
    const files = (await readdir(dir)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
    for (let run = 0; run < 2; run++) for (const file of files) await exec(await readFile(path.join(dir, file), 'utf8'));
    const rows = await db.execute<{ id: string }>(sql`select id from projects where id = 'project-1'`);
    const list = (rows as unknown as { rows?: { id: string }[] }).rows ?? (rows as unknown as { id: string }[]);
    expect(list).toEqual([{ id: 'project-1' }]);
    const legacy = await db.execute<{ count: number }>(sql`select count(*)::int as count from information_schema.tables where table_schema = 'public' and table_name = 'lab_projects'`);
    const legacyList = (legacy as unknown as { rows?: { count: number }[] }).rows ?? (legacy as unknown as { count: number }[]);
    expect(legacyList[0].count).toBe(0);
    expect(ok(await getAgent(db, 'supabase:a', agent.id)).id).toBe(agent.id);
  });
});
