// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import { createAgent, publishAgent, type Outcome } from '../../../server/agents/repository';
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

async function rows(db: AgentDb, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  const list = (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
  return list;
}

async function seedProfile(agentId: string, workspaceId: string, name = 'Booking flow') {
  const { db } = testDb;
  await db.execute(sql`INSERT INTO agent_profiles (id, agent_id, workspace_id, name, description, created_by) VALUES ('profile-1', ${agentId}, ${workspaceId}, ${name}, '', 'supabase:a')`);
  await db.execute(sql`INSERT INTO agent_profile_versions (id, profile_id, workspace_id, version, worker_type, model_provider, model_id, agent_version, manifest, manifest_digest, grants, config, config_sha256, created_by) VALUES ('pv-1', 'profile-1', ${workspaceId}, 1, 'in-process-simulation', 'deterministic', 'deterministic', 1, ${JSON.stringify(template('support-triage'))}::jsonb, 'digest-1', '[]'::jsonb, '{}'::jsonb, 'config-1', 'supabase:a')`);
  return { profileId: 'profile-1', versionId: 'pv-1' };
}

describe('execution profile schema (migration 009)', () => {
  it('creates profile, version and pin rows and reads them back', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await publishAgent(db, 'supabase:a', agent.id, 1);
    const { profileId, versionId } = await seedProfile(agent.id, agent.workspaceId);
    await db.execute(sql`INSERT INTO profile_pins (id, profile_id, version_id, purpose, created_by) VALUES ('pin-1', ${profileId}, ${versionId}, 'release', 'supabase:a')`);
    const profiles = await rows(db, sql`SELECT id, name, deleted_at FROM agent_profiles`);
    expect(profiles).toHaveLength(1);
    expect(profiles[0].name).toBe('Booking flow');
    expect(profiles[0].deleted_at).toBeNull();
    const versions = await rows(db, sql`SELECT version, worker_type, manifest_digest FROM agent_profile_versions WHERE id = ${versionId}`);
    expect(versions[0]).toMatchObject({ version: 1, worker_type: 'in-process-simulation', manifest_digest: 'digest-1' });
    const pins = await rows(db, sql`SELECT purpose FROM profile_pins`);
    expect(pins).toEqual([{ purpose: 'release' }]);
  });

  it('rejects UPDATE and DELETE on profile versions (immutable)', async () => {
    const { db, exec } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await seedProfile(agent.id, agent.workspaceId);
    await expect(exec(`UPDATE agent_profile_versions SET version = 9`)).rejects.toThrow(/immutable/);
    await expect(exec(`DELETE FROM agent_profile_versions`)).rejects.toThrow(/immutable/);
  });

  it('rejects a duplicate version number for the same profile', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const { workspaceId } = agent;
    await seedProfile(agent.id, workspaceId);
    await expect(db.execute(sql`INSERT INTO agent_profile_versions (id, profile_id, workspace_id, version, worker_type, model_provider, model_id, agent_version, manifest, manifest_digest, grants, config, config_sha256, created_by) VALUES ('pv-2', 'profile-1', ${workspaceId}, 1, 'in-process-simulation', 'deterministic', 'deterministic', 1, '{}'::jsonb, 'd2', '[]'::jsonb, '{}'::jsonb, 'c2', 'supabase:a')`)).rejects.toThrow();
  });

  it('allows only one active profile name per agent, but a soft-deleted name frees the slot', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await seedProfile(agent.id, agent.workspaceId);
    await expect(db.execute(sql`INSERT INTO agent_profiles (id, agent_id, workspace_id, name, description, created_by) VALUES ('profile-2', ${agent.id}, ${agent.workspaceId}, 'booking FLOW', '', 'supabase:a')`)).rejects.toThrow();
    await db.execute(sql`UPDATE agent_profiles SET deleted_at = now() WHERE id = 'profile-1'`);
    await db.execute(sql`INSERT INTO agent_profiles (id, agent_id, workspace_id, name, description, created_by) VALUES ('profile-2', ${agent.id}, ${agent.workspaceId}, 'Booking flow', '', 'supabase:a')`);
    const active = await rows(db, sql`SELECT id FROM agent_profiles WHERE deleted_at IS NULL`);
    expect(active).toEqual([{ id: 'profile-2' }]);
  });

  it('restricts deleting an agent that still has profiles', async () => {
    const { db, exec } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await seedProfile(agent.id, agent.workspaceId);
    await expect(exec(`DELETE FROM agents WHERE id = '${agent.id}'`)).rejects.toThrow();
  });

  it('rejects an unknown pin purpose', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const { profileId, versionId } = await seedProfile(agent.id, agent.workspaceId);
    await expect(db.execute(sql`INSERT INTO profile_pins (id, profile_id, version_id, purpose, created_by) VALUES ('pin-x', ${profileId}, ${versionId}, 'bogus', 'supabase:a')`)).rejects.toThrow();
  });

  it('adds nullable run pin columns that accept and reject profile version references', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const { versionId } = await seedProfile(agent.id, agent.workspaceId);
    const manifestJson = JSON.stringify(template('support-triage'));
    await db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by) VALUES ('run-legacy', ${agent.workspaceId}, ${agent.id}, ${manifestJson}::jsonb, 'simulation', 'queued', 'supabase:a')`);
    await db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by, profile_version_id, manifest_digest) VALUES ('run-pinned', ${agent.workspaceId}, ${agent.id}, ${manifestJson}::jsonb, 'simulation', 'queued', 'supabase:a', ${versionId}, 'digest-1')`);
    const runs = await rows(db, sql`SELECT id, profile_version_id, manifest_digest FROM execution_runs ORDER BY id`);
    expect(runs[0]).toMatchObject({ id: 'run-legacy', profile_version_id: null, manifest_digest: null });
    expect(runs[1]).toMatchObject({ id: 'run-pinned', profile_version_id: versionId, manifest_digest: 'digest-1' });
    await expect(db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by, profile_version_id) VALUES ('run-bogus', ${agent.workspaceId}, ${agent.id}, ${manifestJson}::jsonb, 'simulation', 'queued', 'supabase:a', 'pv-nope')`)).rejects.toThrow();
  });
});
