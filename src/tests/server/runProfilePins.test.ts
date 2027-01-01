import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import { createAgent, publishAgent, type Outcome } from '../../../server/agents/repository';
import {
  backfillRunProfilePins, createProfile, listProfileVersions, snapshotProfileVersion,
} from '../../../server/agents/profiles';
import { stubModel } from '../../../server/agents/models';
import { mockTools } from '../../../server/agents/tools';
import { startRun, type RuntimeDeps } from '../../../server/agents/runtime';
import { getRunRecord } from '../../../server/agents/runRepository';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D4 (migration 016): every run pins an immutable profile version.
 * Covers auto-pin-on-first-run, latest-version reuse, explicit pins,
 * cross-agent pin rejection, and the legacy backfill.
 */
let testDb: AgentTestDb;
let db: AgentDb;

beforeAll(async () => {
  testDb = await createAgentTestDb();
  db = testDb.db;
});

afterAll(async () => {
  await testDb.close();
});

async function rows(query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  const list = (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
  return list;
}

function deps(): RuntimeDeps {
  return { db, model: stubModel, tools: mockTools, sleep: async () => {} };
}

function template(id: string) {
  const found = AGENT_TEMPLATES.find((entry) => entry.id === id);
  if (!found) throw new Error(`template ${id} missing`);
  return structuredClone(found.manifest);
}

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${outcome.kind}`);
  return outcome.value;
}

let userCounter = 0;
function user(): string {
  userCounter += 1;
  return `pin-user-${userCounter}`;
}

async function publishedAgent(owner: string, templateId: string) {
  const agent = ok(await createAgent(db, owner, template(templateId)));
  ok(await publishAgent(db, owner, agent.id, 1));
  return agent;
}

async function profileWithVersions(owner: string, agentId: string, name: string, snapshots: number) {
  const profile = ok(await createProfile(db, owner, agentId, { name, description: '' }));
  let latest = ok(await snapshotProfileVersion(db, owner, agentId, profile.id));
  for (let i = 1; i < snapshots; i += 1) {
    latest = ok(await snapshotProfileVersion(db, owner, agentId, profile.id));
  }
  return { profile, latest };
}

describe('mandatory run profile pins', () => {
  it('auto-creates a Default profile v1 and pins the first run of a profile-less agent', async () => {
    const owner = user();
    const agent = ok(await createAgent(db, owner, template('support-triage')));
    const runId = await startRun(deps(), {
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      version: null,
      manifest: template('support-triage'),
      startedBy: owner,
      input: {},
    });
    const run = await getRunRecord(db, runId);
    expect(run?.profileVersionId).toBeTruthy();
    expect(run?.manifestDigest).toBeTruthy();

    const profiles = await rows(sql`SELECT id, name FROM agent_profiles WHERE agent_id = ${agent.id}`);
    expect(profiles).toHaveLength(1);
    expect(profiles[0].name).toBe('Default');
    const versions = ok(await listProfileVersions(db, owner, agent.id, profiles[0].id as string));
    expect(versions).toHaveLength(1);
    expect(versions[0].version).toBe(1);
    expect(run?.profileVersionId).toBe(versions[0].id);
    expect(run?.manifestDigest).toBe(versions[0].manifestDigest);
    expect(versions[0].config.agentVersion).toBe(1);
    expect(versions[0].config.workerType).toBeTruthy();
  });

  it('reuses the latest version on later runs instead of creating another', async () => {
    const owner = user();
    const agent = ok(await createAgent(db, owner, template('hotel-booking')));
    const manifest = template('hotel-booking');
    const first = await startRun(deps(), {
      workspaceId: agent.workspaceId, agentId: agent.id, version: null, manifest, startedBy: owner, input: {},
    });
    const second = await startRun(deps(), {
      workspaceId: agent.workspaceId, agentId: agent.id, version: null, manifest, startedBy: owner, input: {},
    });
    const firstRun = await getRunRecord(db, first);
    const secondRun = await getRunRecord(db, second);
    expect(firstRun?.profileVersionId).toBeTruthy();
    expect(secondRun?.profileVersionId).toBe(firstRun?.profileVersionId);

    const versions = await rows(sql`
      SELECT pv.id FROM agent_profile_versions pv
      JOIN agent_profiles p ON p.id = pv.profile_id
      WHERE p.agent_id = ${agent.id}`);
    expect(versions).toHaveLength(1);
  });

  it('pins the newest snapshot version when the agent has profile versions', async () => {
    const owner = user();
    const agent = await publishedAgent(owner, 'support-triage');
    const { latest } = await profileWithVersions(owner, agent.id, 'Release', 2);
    expect(latest.version).toBe(2);

    const runId = await startRun(deps(), {
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      version: 1,
      manifest: template('support-triage'),
      startedBy: owner,
      input: {},
    });
    const run = await getRunRecord(db, runId);
    expect(run?.profileVersionId).toBe(latest.id);
    expect(run?.manifestDigest).toBe(latest.manifestDigest);
  });

  it('honours an explicit profileVersionId and fills a missing digest from it', async () => {
    const owner = user();
    const agent = await publishedAgent(owner, 'support-triage');
    const { latest } = await profileWithVersions(owner, agent.id, 'Pinned', 1);

    const runId = await startRun(deps(), {
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      version: 1,
      manifest: template('support-triage'),
      startedBy: owner,
      input: {},
      profileVersionId: latest.id,
    });
    const run = await getRunRecord(db, runId);
    expect(run?.profileVersionId).toBe(latest.id);
    expect(run?.manifestDigest).toBe(latest.manifestDigest);
  });

  it('rejects an explicit pin that belongs to another agent', async () => {
    const ownerA = user();
    const ownerB = user();
    const agentA = ok(await createAgent(db, ownerA, template('support-triage')));
    const agentB = await publishedAgent(ownerB, 'hotel-booking');
    const { latest: versionB } = await profileWithVersions(ownerB, agentB.id, 'Other', 1);

    await expect(startRun(deps(), {
      workspaceId: agentA.workspaceId,
      agentId: agentA.id,
      version: 1,
      manifest: template('support-triage'),
      startedBy: ownerA,
      input: {},
      profileVersionId: versionB.id,
    })).rejects.toThrow();
    const runs = await rows(sql`SELECT id FROM execution_runs WHERE agent_id = ${agentA.id}`);
    expect(runs).toHaveLength(0);
  });

  it('backfills legacy unpinned rows: latest version where available, Default v1 otherwise', async () => {
    const owner = user();
    const agentWithProfile = await publishedAgent(owner, 'support-triage');
    const agentWithout = ok(await createAgent(db, owner, template('hotel-booking')));
    const { latest } = await profileWithVersions(owner, agentWithProfile.id, 'Release', 1);

    // Simulate pre-016 rows: drop NOT NULL, insert unpinned, restore later.
    await db.execute(sql`ALTER TABLE execution_runs ALTER COLUMN profile_version_id DROP NOT NULL`);
    await db.execute(sql`ALTER TABLE execution_runs ALTER COLUMN manifest_digest DROP NOT NULL`);
    const manifestA = JSON.stringify(template('support-triage'));
    const manifestB = JSON.stringify(template('hotel-booking'));
    await db.execute(sql`INSERT INTO execution_runs (id, workspace_id, agent_id, manifest, mode, status, started_by) VALUES ('legacy-with-profile', ${agentWithProfile.workspaceId}, ${agentWithProfile.id}, ${manifestA}::jsonb, 'simulation', 'succeeded', ${owner}), ('legacy-without-profile', ${agentWithout.workspaceId}, ${agentWithout.id}, ${manifestB}::jsonb, 'simulation', 'succeeded', ${owner})`);

    const dry = await backfillRunProfilePins(db, { dryRun: true });
    expect(dry.agents).toBeGreaterThanOrEqual(2);
    expect(dry.runsPinned).toBe(0);

    const real = await backfillRunProfilePins(db);
    expect(real.runsPinned).toBeGreaterThanOrEqual(2);
    expect(real.profilesCreated).toBeGreaterThanOrEqual(1);

    const withProfile = await rows(sql`SELECT profile_version_id, manifest_digest FROM execution_runs WHERE id = 'legacy-with-profile'`);
    expect(withProfile[0]).toMatchObject({ profile_version_id: latest.id, manifest_digest: latest.manifestDigest });

    const withoutProfile = await rows(sql`SELECT profile_version_id, manifest_digest FROM execution_runs WHERE id = 'legacy-without-profile'`);
    expect(withoutProfile[0].profile_version_id).toBeTruthy();
    expect(withoutProfile[0].manifest_digest).toBeTruthy();

    // Idempotent: a second pass pins nothing new.
    const again = await backfillRunProfilePins(db);
    expect(again.runsPinned).toBe(0);

    await db.execute(sql`ALTER TABLE execution_runs ALTER COLUMN profile_version_id SET NOT NULL`);
    await db.execute(sql`ALTER TABLE execution_runs ALTER COLUMN manifest_digest SET NOT NULL`);
  });
});
