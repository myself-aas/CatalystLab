// @vitest-environment node
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import {
  createAgent, publishAgent, saveDraft, type Outcome,
} from '../../../server/agents/repository';
import { createProfile, snapshotProfileVersion } from '../../../server/agents/profiles';
import {
  applyDeployment, approveDeployment, getDeployment, listDeployments,
  planDeployment, reconcileDeployment, rollbackDeployment, uninstallDeployment,
  type DeploymentOutcome, type PlanDeploymentInput,
} from '../../../server/agents/deployments';
import {
  deploymentInstallations, deploymentJobs, deploymentOutbox,
} from '../../../server/db/agentSchema';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

function ok<T>(outcome: Outcome<T> | DeploymentOutcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(id: string): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`no template ${id}`);
  return structuredClone(found.manifest);
}

const OWNER = 'supabase:a';
const OTHER = 'supabase:b';
const VIEWER = 'supabase:viewer';

let testDb: AgentTestDb;

beforeEach(async () => {
  testDb = await createAgentTestDb();
});

afterEach(async () => {
  await testDb.close();
});

async function createPublishedAgent() {
  const { db } = testDb;
  const agent = ok(await createAgent(db, OWNER, template('support-triage')));
  expect(ok(await publishAgent(db, OWNER, agent.id, 1))).toEqual({ version: 1 });
  return agent;
}

async function publishSecondVersion(agentId: string) {
  const { db } = testDb;
  const changed = template('support-triage');
  changed.name = 'Support triage v2';
  const saved = ok(await saveDraft(db, OWNER, agentId, changed, 1));
  expect(ok(await publishAgent(db, OWNER, agentId, saved.revision))).toEqual({ version: 2 });
}

const WIDGET = { targetKind: 'website_widget' as const, targetConfig: {} };
const WEBHOOK = {
  targetKind: 'rest_webhook' as const,
  targetConfig: { endpointUrl: 'https://hooks.example.com/agents/hook' },
};

type PlanTarget = Pick<PlanDeploymentInput, 'targetKind' | 'targetConfig'>;

async function planAndApprove(agentId: string, key: string, input: PlanTarget = WIDGET) {
  const { db } = testDb;
  const job = ok(await planDeployment(db, OWNER, agentId, { ...input, idempotencyKey: key }));
  ok(await approveDeployment(db, OWNER, agentId, job.id, { decision: 'approved' }));
  return job;
}

async function outboxTypes(jobId: string): Promise<string[]> {
  const { db } = testDb;
  const rows = await db.select().from(deploymentOutbox).where(eq(deploymentOutbox.aggregateId, jobId));
  return rows.map((r) => r.eventType);
}

describe('planDeployment', () => {
  it('creates a planned job with steps bound to an immutable plan hash', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'plan-1' }));
    expect(job.state).toBe('planned');
    expect(job.version).toBe(1);
    expect(job.profileVersionId).toBeNull();
    expect(job.planHash).toMatch(/^[0-9a-f]{64}$/);
    expect(job.manifestDigest).toMatch(/^[0-9a-f]{64}$/);
    const detail = ok(await getDeployment(db, OWNER, agent.id, job.id));
    expect(detail.steps.map((s) => [s.kind, s.state])).toEqual([
      ['preflight', 'succeeded'],
      ['apply', 'pending'],
      ['verify', 'pending'],
    ]);
    expect(detail.installation).toBeNull();
    expect(await outboxTypes(job.id)).toEqual(['deployment.plan_created', 'deployment.authorization_required']);
  });

  it('replays idempotently: same key and input returns the same single job', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const first = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'replay' }));
    const second = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'replay' }));
    expect(second.id).toBe(first.id);
    expect(second.planHash).toBe(first.planHash);
    const rows = await db.select().from(deploymentJobs);
    expect(rows).toHaveLength(1);
  });

  it('refuses the same idempotency key with a different plan', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'clash' }));
    const outcome = await planDeployment(db, OWNER, agent.id, {
      targetKind: 'docker',
      targetConfig: { image: 'ghcr.io/acme/agent:1' },
      idempotencyKey: 'clash',
    });
    expect(outcome.kind).toBe('conflict');
    const rows = await db.select().from(deploymentJobs);
    expect(rows).toHaveLength(1);
  });

  it('rejects preflight failures with no job row written', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const outcome = await planDeployment(db, OWNER, agent.id, {
      targetKind: 'rest_webhook',
      targetConfig: { endpointUrl: 'https://10.0.0.5/hook' },
      idempotencyKey: 'ssrf',
    });
    expect(outcome.kind).toBe('invalid');
    expect(await db.select().from(deploymentJobs)).toEqual([]);
  });

  it('requires a published version (or profile version) to deploy', async () => {
    const { db } = testDb;
    const agent = ok(await createAgent(db, OWNER, template('support-triage')));
    const outcome = await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'unpublished' });
    expect(outcome.kind).toBe('invalid');
  });

  it('returns missing for an explicit nonexistent version or profile version', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    expect(await planDeployment(db, OWNER, agent.id, {
      ...WIDGET, version: 99, idempotencyKey: 'v99',
    })).toEqual({ kind: 'missing' });
    expect(await planDeployment(db, OWNER, agent.id, {
      ...WIDGET, profileVersionId: 'pv-nope', idempotencyKey: 'pvx',
    })).toEqual({ kind: 'missing' });
  });

  it('binds a profile version: version and digest come from the profile snapshot', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const profile = ok(await createProfile(db, OWNER, agent.id, { name: 'Main', description: '' }));
    const pv = ok(await snapshotProfileVersion(db, OWNER, agent.id, profile.id));
    const job = ok(await planDeployment(db, OWNER, agent.id, {
      ...WIDGET, profileVersionId: pv.id, idempotencyKey: 'via-profile',
    }));
    expect(job.profileVersionId).toBe(pv.id);
    expect(job.version).toBe(pv.agentVersion);
    expect(job.manifestDigest).toBe(pv.manifestDigest);
  });

  it('hides the agent from other tenants and forbids viewers', async () => {
    const { db, exec } = testDb;
    const agent = await createPublishedAgent();
    expect(await planDeployment(db, OTHER, agent.id, { ...WIDGET, idempotencyKey: 'x' })).toEqual({ kind: 'missing' });
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-viewer', '${agent.workspaceId}', '${VIEWER}', 'viewer')`);
    expect(await planDeployment(db, VIEWER, agent.id, { ...WIDGET, idempotencyKey: 'x' })).toEqual({ kind: 'forbidden' });
  });
});

describe('approval gate', () => {
  it('binds the approval to the plan hash with a 24h expiry', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'gate' }));
    const approval = ok(await approveDeployment(db, OWNER, agent.id, job.id, { decision: 'approved' }));
    expect(approval.scopeHash).toBe(job.planHash);
    const ttl = approval.expiresAt.getTime() - approval.createdAt.getTime();
    expect(ttl).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 1000);
  });

  it('refuses apply without approval, after rejection, and after expiry', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'no-approval' }));
    expect((await applyDeployment(db, OWNER, agent.id, job.id)).kind).toBe('conflict');

    ok(await approveDeployment(db, OWNER, agent.id, job.id, { decision: 'rejected' }));
    expect((await applyDeployment(db, OWNER, agent.id, job.id)).kind).toBe('conflict');

    const fixedNow = new Date('2026-12-31T00:00:00.000Z');
    const expiring = ok(await approveDeployment(db, OWNER, agent.id, job.id, { decision: 'approved' }, { now: () => fixedNow }));
    expect(expiring.expiresAt.getTime()).toBe(fixedNow.getTime() + 24 * 60 * 60 * 1000);
    const dayLater = applyDeployment(db, OWNER, agent.id, job.id, {
      now: () => new Date(fixedNow.getTime() + 25 * 60 * 60 * 1000),
    });
    expect((await dayLater).kind).toBe('conflict');
  });

  it('latest approval wins: re-approval after rejection allows apply', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'reapprove' }));
    ok(await approveDeployment(db, OWNER, agent.id, job.id, { decision: 'rejected' }));
    ok(await approveDeployment(db, OWNER, agent.id, job.id, { decision: 'approved' }));
    const detail = ok(await applyDeployment(db, OWNER, agent.id, job.id));
    expect(detail.job.state).toBe('active');
  });

  it('forbids viewers from approving and hides jobs cross-tenant', async () => {
    const { db, exec } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'vgate' }));
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-viewer2', '${agent.workspaceId}', '${VIEWER}', 'viewer')`);
    expect(await approveDeployment(db, VIEWER, agent.id, job.id, { decision: 'approved' })).toEqual({ kind: 'forbidden' });
    expect(await applyDeployment(db, OTHER, agent.id, job.id)).toEqual({ kind: 'missing' });
    expect(await getDeployment(db, OTHER, agent.id, job.id)).toEqual({ kind: 'missing' });
  });
});

describe('apply → verify lifecycle', () => {
  it('widget happy path: active only after verify, installation healthy, outbox complete', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'happy');
    const detail = ok(await applyDeployment(db, OWNER, agent.id, job.id));
    expect(detail.job.state).toBe('active');
    expect(detail.installation?.state).toBe('active');
    expect(detail.installation?.healthState).toBe('healthy');
    expect(detail.installation?.destinationExternalId).toMatch(/^widget-/);
    expect(detail.steps.map((s) => s.state)).toEqual(['succeeded', 'succeeded', 'succeeded']);
    expect(await outboxTypes(job.id)).toEqual([
      'deployment.plan_created',
      'deployment.authorization_required',
      'deployment.started',
      'deployment.verified',
    ]);
  });

  it('webhook happy path labels the simulated probe in the verify step', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'hook-ok', WEBHOOK);
    const detail = ok(await applyDeployment(db, OWNER, agent.id, job.id));
    expect(detail.job.state).toBe('active');
    const verifyStep = detail.steps.find((s) => s.kind === 'verify');
    expect(verifyStep?.detail?.toLowerCase()).toContain('simulated');
  });

  it('probe failure compensates: job failed, installation failed, rollback step recorded, nothing active', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'hook-fail', WEBHOOK);
    const failingProbe = async () => ({ ok: false, detail: 'endpoint returned 503' });
    const detail = ok(await applyDeployment(db, OWNER, agent.id, job.id, { probe: failingProbe }));
    expect(detail.job.state).toBe('failed');
    expect(detail.installation?.state).toBe('failed');
    expect(detail.installation?.healthState).toBe('unhealthy');
    expect(detail.steps.map((s) => s.kind)).toContain('rollback');
    const active = await db.select().from(deploymentInstallations)
      .where(eq(deploymentInstallations.state, 'active'));
    expect(active).toEqual([]);
    expect(await outboxTypes(job.id)).toContain('deployment.failed');
  });

  it('apply on a settled job: active is an idempotent no-op, failed conflicts', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'settle');
    ok(await applyDeployment(db, OWNER, agent.id, job.id));
    const again = ok(await applyDeployment(db, OWNER, agent.id, job.id));
    expect(again.job.state).toBe('active');
    const installs = await db.select().from(deploymentInstallations)
      .where(eq(deploymentInstallations.jobId, job.id));
    expect(installs).toHaveLength(1);

    const badJob = await planAndApprove(agent.id, 'settle-bad', WEBHOOK);
    ok(await applyDeployment(db, OWNER, agent.id, badJob.id, {
      probe: async () => ({ ok: false, detail: 'down' }),
    }));
    expect((await applyDeployment(db, OWNER, agent.id, badJob.id)).kind).toBe('conflict');
  });

  it('a verified update supersedes the prior active release', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const jobV1 = await planAndApprove(agent.id, 'v1');
    ok(await applyDeployment(db, OWNER, agent.id, jobV1.id));
    await publishSecondVersion(agent.id);
    const jobV2 = await planAndApprove(agent.id, 'v2');
    const detail = ok(await applyDeployment(db, OWNER, agent.id, jobV2.id));
    expect(detail.job.state).toBe('active');
    expect(detail.job.version).toBe(2);
    const prior = ok(await getDeployment(db, OWNER, agent.id, jobV1.id));
    expect(prior.job.state).toBe('superseded');
    expect(prior.installation?.state).toBe('superseded');
    expect(await outboxTypes(jobV1.id)).toContain('deployment.superseded');
    const actives = await db.select().from(deploymentInstallations)
      .where(eq(deploymentInstallations.state, 'active'));
    expect(actives).toHaveLength(1);
    expect(actives[0]?.jobId).toBe(jobV2.id);
  });

  it('different target kinds do not supersede each other', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const widgetJob = await planAndApprove(agent.id, 'multi-widget');
    ok(await applyDeployment(db, OWNER, agent.id, widgetJob.id));
    const hookJob = await planAndApprove(agent.id, 'multi-hook', WEBHOOK);
    ok(await applyDeployment(db, OWNER, agent.id, hookJob.id));
    const actives = await db.select().from(deploymentInstallations)
      .where(eq(deploymentInstallations.state, 'active'));
    expect(actives).toHaveLength(2);
  });
});

describe('rollback and uninstall', () => {
  it('rollback compensates and reactivates the prior superseded release', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const jobV1 = await planAndApprove(agent.id, 'rb-v1');
    ok(await applyDeployment(db, OWNER, agent.id, jobV1.id));
    await publishSecondVersion(agent.id);
    const jobV2 = await planAndApprove(agent.id, 'rb-v2');
    ok(await applyDeployment(db, OWNER, agent.id, jobV2.id));

    const rolled = ok(await rollbackDeployment(db, OWNER, agent.id, jobV2.id));
    expect(rolled.job.state).toBe('rolled_back');
    expect(rolled.installation?.state).toBe('rolled_back');
    expect(rolled.steps.map((s) => s.kind)).toContain('rollback');
    const prior = ok(await getDeployment(db, OWNER, agent.id, jobV1.id));
    expect(prior.job.state).toBe('active');
    expect(prior.installation?.state).toBe('active');
    expect(await outboxTypes(jobV2.id)).toContain('deployment.rolled_back');
  });

  it('rollback with no prior release leaves nothing active', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'rb-solo');
    ok(await applyDeployment(db, OWNER, agent.id, job.id));
    ok(await rollbackDeployment(db, OWNER, agent.id, job.id));
    const actives = await db.select().from(deploymentInstallations)
      .where(eq(deploymentInstallations.state, 'active'));
    expect(actives).toEqual([]);
  });

  it('rollback requires an active job', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'rb-planned' }));
    expect((await rollbackDeployment(db, OWNER, agent.id, job.id)).kind).toBe('conflict');
  });

  it('uninstall removes the release without reactivating the prior one', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const jobV1 = await planAndApprove(agent.id, 'un-v1');
    ok(await applyDeployment(db, OWNER, agent.id, jobV1.id));
    await publishSecondVersion(agent.id);
    const jobV2 = await planAndApprove(agent.id, 'un-v2');
    ok(await applyDeployment(db, OWNER, agent.id, jobV2.id));

    const removed = ok(await uninstallDeployment(db, OWNER, agent.id, jobV2.id));
    expect(removed.job.state).toBe('uninstalled');
    expect(removed.installation?.state).toBe('uninstalled');
    const prior = ok(await getDeployment(db, OWNER, agent.id, jobV1.id));
    expect(prior.job.state).toBe('superseded');
    const actives = await db.select().from(deploymentInstallations)
      .where(eq(deploymentInstallations.state, 'active'));
    expect(actives).toEqual([]);
    expect(await outboxTypes(jobV2.id)).toContain('deployment.uninstalled');
  });

  it('viewers cannot roll back or uninstall but can read', async () => {
    const { db, exec } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'viewer-ops');
    ok(await applyDeployment(db, OWNER, agent.id, job.id));
    await exec(`INSERT INTO memberships (id, workspace_id, user_id, role) VALUES ('m-viewer3', '${agent.workspaceId}', '${VIEWER}', 'viewer')`);
    expect(await rollbackDeployment(db, VIEWER, agent.id, job.id)).toEqual({ kind: 'forbidden' });
    expect(await uninstallDeployment(db, VIEWER, agent.id, job.id)).toEqual({ kind: 'forbidden' });
    expect(ok(await getDeployment(db, VIEWER, agent.id, job.id)).job.id).toBe(job.id);
    expect(ok(await listDeployments(db, VIEWER, agent.id)).length).toBeGreaterThan(0);
  });
});

describe('reconcile', () => {
  it('reports in-sync after a clean apply', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'rec-ok');
    ok(await applyDeployment(db, OWNER, agent.id, job.id));
    const report = ok(await reconcileDeployment(db, OWNER, agent.id, job.id));
    expect(report.inSync).toBe(true);
    expect(report.drift).toEqual([]);
    expect(report.installationState).toBe('active');
  });

  it('flags digest drift after the stored artifact is tampered with', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'rec-drift');
    ok(await applyDeployment(db, OWNER, agent.id, job.id));
    await db.update(deploymentInstallations)
      .set({ artifactDigest: 'f'.repeat(64) })
      .where(eq(deploymentInstallations.jobId, job.id));
    const report = ok(await reconcileDeployment(db, OWNER, agent.id, job.id));
    expect(report.inSync).toBe(false);
    expect(report.drift.join(' ')).toMatch(/digest/i);
  });

  it('flags a missing installation when the observed release is gone', async () => {
    const { db, exec } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'rec-missing');
    ok(await applyDeployment(db, OWNER, agent.id, job.id));
    await exec(`DELETE FROM deployment_installations WHERE job_id = '${job.id}'`);
    const report = ok(await reconcileDeployment(db, OWNER, agent.id, job.id));
    expect(report.inSync).toBe(false);
    expect(report.drift.join(' ')).toMatch(/missing/i);
  });

  it('is hidden cross-tenant', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planAndApprove(agent.id, 'rec-tenant');
    expect(await reconcileDeployment(db, OTHER, agent.id, job.id)).toEqual({ kind: 'missing' });
  });
});

describe('list and get', () => {
  it('lists jobs newest-first with their installations embedded', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const first = await planAndApprove(agent.id, 'list-1');
    ok(await applyDeployment(db, OWNER, agent.id, first.id));
    const second = ok(await planDeployment(db, OWNER, agent.id, { ...WIDGET, idempotencyKey: 'list-2' }));
    const items = ok(await listDeployments(db, OWNER, agent.id));
    expect(items.map((i) => i.job.id)).toEqual([second.id, first.id]);
    expect(items[0]?.installation).toBeNull();
    expect(items[1]?.installation?.state).toBe('active');
    expect(await listDeployments(db, OTHER, agent.id)).toEqual({ kind: 'missing' });
  });

  it('returns missing for an unknown job id', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    expect(await getDeployment(db, OWNER, agent.id, 'job-nope')).toEqual({ kind: 'missing' });
  });
});
