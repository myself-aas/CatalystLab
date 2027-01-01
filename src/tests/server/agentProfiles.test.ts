// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import { createAgent, publishAgent, saveDraft, type Outcome } from '../../../server/agents/repository';
import {
  buildProfileConfig, canonicalStringify, createPin, createProfile, deletePin, getProfileVersion,
  listPins, listProfiles, listProfileVersions, manifestDigest, profileConfigDigest,
  renameProfile, resolveProfileVersionForAgent, snapshotProfileVersion, softDeleteProfile,
} from '../../../server/agents/profiles';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';
import { keyringFromEntries } from '../../crypto/keys';
import { createSecretStore } from '../../../server/agents/secrets';
import { createMockProviderAdapter } from '../../../server/agents/providerAdapters';
import {
  createConnection, createGrant, disconnectConnection, discoverMcpServer, mcpPinResolver, registerMcpServer,
} from '../../../server/agents/connections';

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

  it('requires run pin columns (NOT NULL since migration 016) and rejects bogus references', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const { versionId } = await seedProfile(agent.id, agent.workspaceId);
    const manifestJson = JSON.stringify(template('support-triage'));
    // Legacy unpinned inserts — the shape the pre-016 schema allowed — are
    // now rejected; runtime auto-pins instead (see runProfilePins tests).
    await expect(db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by) VALUES ('run-legacy', ${agent.workspaceId}, ${agent.id}, ${manifestJson}::jsonb, 'simulation', 'queued', 'supabase:a')`)).rejects.toThrow();
    await db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by, profile_version_id, manifest_digest) VALUES ('run-pinned', ${agent.workspaceId}, ${agent.id}, ${manifestJson}::jsonb, 'simulation', 'queued', 'supabase:a', ${versionId}, 'digest-1')`);
    const runs = await rows(db, sql`SELECT id, profile_version_id, manifest_digest FROM execution_runs ORDER BY id`);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ id: 'run-pinned', profile_version_id: versionId, manifest_digest: 'digest-1' });
    await expect(db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by, profile_version_id, manifest_digest) VALUES ('run-bogus', ${agent.workspaceId}, ${agent.id}, ${manifestJson}::jsonb, 'simulation', 'queued', 'supabase:a', 'pv-nope', 'digest-x')`)).rejects.toThrow();
  });
});

describe('execution profile repository', () => {
  async function publishedAgent(name = 'support-triage') {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template(name)));
    ok(await publishAgent(db, 'supabase:a', agent.id, 1));
    return agent;
  }

  it('digests are stable for identical inputs and differ for changed manifests', () => {
    const manifest = template('support-triage');
    const grants = manifest.tools.map((t) => ({ toolId: t.toolId, scopes: t.scopes }));
    expect(manifestDigest(manifest, grants)).toBe(manifestDigest(structuredClone(manifest), structuredClone(grants)));
    expect(manifestDigest(manifest, grants)).toMatch(/^[0-9a-f]{64}$/);
    const changed = structuredClone(manifest);
    changed.name = 'Changed name';
    expect(manifestDigest(changed, grants)).not.toBe(manifestDigest(manifest, grants));
    const config = buildProfileConfig(manifest, 3);
    expect(profileConfigDigest(config)).toBe(profileConfigDigest(structuredClone(config)));
    expect(canonicalStringify({ b: 1, a: { d: 4, c: 3 } })).toBe(canonicalStringify({ a: { c: 3, d: 4 }, b: 1 }));
  });

  it('creates a profile, conflicts on a duplicate active name (case-insensitive), and limits actives', async () => {
    const { db } = testDb;
    const agent = await publishedAgent();
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: 'd' }));
    expect(profile).toMatchObject({ agentId: agent.id, name: 'Booking flow', latestVersionId: null });
    expect(await createProfile(db, 'supabase:a', agent.id, { name: 'booking FLOW', description: '' })).toEqual({ kind: 'conflict' });
    for (let i = 2; i <= 20; i++) ok(await createProfile(db, 'supabase:a', agent.id, { name: `P${i}`, description: '' }));
    expect(await createProfile(db, 'supabase:a', agent.id, { name: 'P21', description: '' })).toEqual({ kind: 'limit' });
  });

  it('PROFILE-01: renaming the identity leaves version rows and hashes untouched', async () => {
    const { db } = testDb;
    const agent = await publishedAgent();
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    const renamed = ok(await renameProfile(db, 'supabase:a', agent.id, profile.id, { name: 'Renamed flow', description: 'new' }));
    expect(renamed.name).toBe('Renamed flow');
    const after = ok(await getProfileVersion(db, 'supabase:a', agent.id, profile.id, v1.id));
    expect(after.configSha256).toBe(v1.configSha256);
    expect(after.manifestDigest).toBe(v1.manifestDigest);
    expect(after.version).toBe(1);
  });

  it('PROFILE-02: snapshot binds only the latest published version; config edits create v2 without mutating v1', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    expect(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id)).toEqual({ kind: 'invalid', issues: [] });
    ok(await publishAgent(db, 'supabase:a', agent.id, 1));
    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    expect(v1).toMatchObject({ version: 1, agentVersion: 1, workerType: 'in-process-simulation' });
    const edited = template('support-triage');
    edited.name = 'Support triage v2';
    ok(await saveDraft(db, 'supabase:a', agent.id, edited, 1));
    ok(await publishAgent(db, 'supabase:a', agent.id, 2));
    const v2 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    expect(v2).toMatchObject({ version: 2, agentVersion: 2 });
    expect(v2.manifestDigest).not.toBe(v1.manifestDigest);
    const reread = ok(await getProfileVersion(db, 'supabase:a', agent.id, profile.id, v1.id));
    expect(reread).toMatchObject({ version: 1, agentVersion: 1, manifestDigest: v1.manifestDigest, configSha256: v1.configSha256 });
    const versions = ok(await listProfileVersions(db, 'supabase:a', agent.id, profile.id));
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
  });

  it('soft-delete hides from lists, blocks new versions/pins, but versions still resolve', async () => {
    const { db } = testDb;
    const agent = await publishedAgent();
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    ok(await softDeleteProfile(db, 'supabase:a', agent.id, profile.id));
    expect(ok(await listProfiles(db, 'supabase:a', agent.id))).toEqual([]);
    expect(ok(await getProfileVersion(db, 'supabase:a', agent.id, profile.id, v1.id)).id).toBe(v1.id);
    expect(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id)).toEqual({ kind: 'missing' });
    expect(await createPin(db, 'supabase:a', agent.id, profile.id, v1.id, 'release')).toEqual({ kind: 'missing' });
    expect(await softDeleteProfile(db, 'supabase:a', agent.id, profile.id)).toEqual({ kind: 'missing' });
    const recreated = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    expect(recreated.id).not.toBe(profile.id);
  });

  it('pins create/list/remove without touching versions; duplicates conflict', async () => {
    const { db } = testDb;
    const agent = await publishedAgent();
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    const other = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Other flow', description: '' }));
    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    const foreign = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, other.id));
    expect(await createPin(db, 'supabase:a', agent.id, profile.id, foreign.id, 'release')).toEqual({ kind: 'missing' });
    const pin = ok(await createPin(db, 'supabase:a', agent.id, profile.id, v1.id, 'release'));
    expect(pin).toMatchObject({ profileId: profile.id, versionId: v1.id, purpose: 'release' });
    expect(await createPin(db, 'supabase:a', agent.id, profile.id, v1.id, 'release')).toEqual({ kind: 'conflict' });
    expect(ok(await listPins(db, 'supabase:a', agent.id, profile.id))).toHaveLength(1);
    ok(await deletePin(db, 'supabase:a', agent.id, profile.id, pin.id));
    expect(ok(await listPins(db, 'supabase:a', agent.id, profile.id))).toEqual([]);
    expect(ok(await getProfileVersion(db, 'supabase:a', agent.id, profile.id, v1.id)).id).toBe(v1.id);
    expect(await deletePin(db, 'supabase:a', agent.id, profile.id, pin.id)).toEqual({ kind: 'missing' });
  });

  it('PROFILE-04: cross-tenant and cross-agent access answers missing; viewers can read but not mutate', async () => {
    const { db, exec } = testDb;
    const agent = await publishedAgent();
    const otherAgent = ok(await createAgent(db, 'supabase:a', template('hotel-booking')));
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('membership-viewer', '${agent.workspaceId}', 'supabase:viewer', 'viewer')`);
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    expect(await listProfiles(db, 'supabase:b', agent.id)).toEqual({ kind: 'missing' });
    expect(await createProfile(db, 'supabase:b', agent.id, { name: 'X', description: '' })).toEqual({ kind: 'missing' });
    expect(await snapshotProfileVersion(db, 'supabase:b', agent.id, profile.id)).toEqual({ kind: 'missing' });
    expect(await getProfileVersion(db, 'supabase:b', agent.id, profile.id, v1.id)).toEqual({ kind: 'missing' });
    expect(await getProfileVersion(db, 'supabase:a', otherAgent.id, profile.id, v1.id)).toEqual({ kind: 'missing' });
    expect(ok(await listProfiles(db, 'supabase:a', otherAgent.id))).toEqual([]);
    expect(await createProfile(db, 'supabase:viewer', agent.id, { name: 'V', description: '' })).toEqual({ kind: 'forbidden' });
    expect(await snapshotProfileVersion(db, 'supabase:viewer', agent.id, profile.id)).toEqual({ kind: 'forbidden' });
    expect(ok(await listProfiles(db, 'supabase:viewer', agent.id))).toHaveLength(1);
  });

  it('parallel snapshots never duplicate a version number (one wins, the other conflicts or takes the next number)', async () => {
    const { db } = testDb;
    const agent = await publishedAgent();
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    const outcomes = await Promise.all([
      snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id),
      snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id),
    ]);
    const versions = ok(await listProfileVersions(db, 'supabase:a', agent.id, profile.id));
    const numbers = versions.map((v) => v.version);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    const okCount = outcomes.filter((o) => o.kind === 'ok').length;
    expect(okCount).toBeGreaterThanOrEqual(1);
    expect(okCount).toBe(versions.length);
  });

  it('resolves a profile version for run pinning only within its own agent', async () => {
    const { db } = testDb;
    const agent = await publishedAgent();
    const otherAgent = ok(await createAgent(db, 'supabase:a', template('hotel-booking')));
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Booking flow', description: '' }));
    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    expect(await resolveProfileVersionForAgent(db, agent.id, v1.id)).toEqual({ id: v1.id, manifestDigest: v1.manifestDigest });
    expect(await resolveProfileVersionForAgent(db, otherAgent.id, v1.id)).toBeNull();
    expect(await resolveProfileVersionForAgent(db, agent.id, 'pv-nope')).toBeNull();
  });
});

describe('profile MCP pin content (Plan 04)', () => {
  it('snapshots carry mcpPins only from active grants; digests track pins; history stays immutable', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
    await publishAgent(db, 'supabase:a', agent.id, 1);
    const profile = ok(await createProfile(db, 'supabase:a', agent.id, { name: 'Pinned flow', description: '' }));

    const v1 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    const configOf = async (versionId: string) => {
      const found = await rows(db, sql`SELECT config::text AS c, config_sha256 FROM agent_profile_versions WHERE id = ${versionId}`);
      return { text: String(found[0].c), sha: String(found[0].config_sha256) };
    };
    expect((await configOf(v1.id)).text).toContain('"mcpPins": []');

    // Wire a connected MCP connection + discovered tool + grant.
    const secrets = createSecretStore(
      await keyringFromEntries({ 1: Buffer.from(new Uint8Array(32).fill(3)).toString('base64') }, 1),
    );
    const connection = ok(await createConnection(db, secrets, 'supabase:a', agent.workspaceId, {
      kind: 'mcp', provider: 'mock', label: 'Pin MCP',
    }));
    await db.execute(sql`UPDATE connections SET status = 'connected' WHERE id = ${connection.id}`);
    const adapter = createMockProviderAdapter();
    adapter.declareTools([
      { name: 'search', description: 'Search', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
    ]);
    const server = ok(await registerMcpServer(db, 'supabase:a', agent.workspaceId, {
      name: 'Pin server', endpoint: 'https://pin.example.com/mcp', connectionId: connection.id,
    }));
    ok(await discoverMcpServer(db, adapter, 'supabase:a', agent.workspaceId, server.id));
    ok(await createGrant(db, 'supabase:a', agent.workspaceId, agent.id, { connectionId: connection.id }));

    const v2 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id, mcpPinResolver()));
    expect(v2.configSha256).not.toBe(v1.configSha256);
    const config2 = await configOf(v2.id);
    expect(config2.text).toContain('"schemaHash"');
    expect(config2.text).not.toContain('"mcpPins": []');
    expect(config2.sha).toBe(v2.configSha256);

    // Unwired (default) resolver: empty pins, identical digest to v1.
    const v3 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id));
    expect(v3.configSha256).toBe(v1.configSha256);

    // Disconnect suspends pins for new snapshots; v2 history is untouched.
    ok(await disconnectConnection(db, 'supabase:a', agent.workspaceId, connection.id));
    const v4 = ok(await snapshotProfileVersion(db, 'supabase:a', agent.id, profile.id, mcpPinResolver()));
    expect(v4.configSha256).toBe(v1.configSha256);
    const config2After = await configOf(v2.id);
    expect(config2After.text).toContain('"schemaHash"');
    expect(config2After.sha).toBe(v2.configSha256);
  });
});
