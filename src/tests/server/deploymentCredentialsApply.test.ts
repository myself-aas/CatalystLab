// @vitest-environment node
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import {
  createAgent, publishAgent, type Outcome,
} from '../../../server/agents/repository';
import {
  applyDeployment, approveDeployment, planDeployment,
  type DeploymentOutcome,
} from '../../../server/agents/deployments';
import {
  deploymentAdapters, type AdapterPlanInput, type DeploymentAdapter,
} from '../../../server/agents/deploymentAdapters';
import {
  createDeploymentCredential, deleteDeploymentCredential,
} from '../../../server/agents/deploymentCredentials';
import { createSecretStore, type SecretStore } from '../../../server/agents/secrets';
import { keyringFromEntries } from '../../../src/crypto/keys';
import { deploymentJobs, deploymentOutbox, deploymentSteps } from '../../../server/db/agentSchema';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D9 apply seam: credentialRefs in target_config are bound into the
 * plan hash, stripped before any adapter sees config, and resolved to
 * sealed values only at apply time. Unresolvable refs (or a missing
 * keyring) fail the job closed before the adapter runs — the secret
 * value itself never appears in stored config, steps, or outbox.
 */

function ok<T>(outcome: Outcome<T> | DeploymentOutcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

function template(): AgentManifest {
  const found = AGENT_TEMPLATES.find((t) => t.id === 'support-triage');
  if (!found) throw new Error('no template');
  return structuredClone(found.manifest);
}

const OWNER = 'supabase:a';
const SECRET = 'sk-live-publish-key-999';

let testDb: AgentTestDb;
let store: SecretStore;

beforeEach(async () => {
  testDb = await createAgentTestDb();
  const keyB64 = Buffer.from(new Uint8Array(32).fill(9)).toString('base64');
  store = createSecretStore(await keyringFromEntries({ 1: keyB64 }, 1));
});

afterEach(async () => {
  await testDb.close();
});

async function createPublishedAgent() {
  const { db } = testDb;
  const agent = ok(await createAgent(db, OWNER, template()));
  expect(ok(await publishAgent(db, OWNER, agent.id, 1))).toEqual({ version: 1 });
  return agent;
}

function spyAdapters() {
  const real = deploymentAdapters.website_widget;
  const captured: { input: AdapterPlanInput | null; applyCalls: number } = { input: null, applyCalls: 0 };
  const spy: DeploymentAdapter = {
    ...real,
    apply: (input) => {
      captured.applyCalls += 1;
      captured.input = input;
      return real.apply(input);
    },
  };
  return { captured, adapters: { ...deploymentAdapters, website_widget: spy } };
}

async function planWithRefs(agentId: string, credentialId: string, key: string) {
  const { db } = testDb;
  const job = ok(await planDeployment(db, OWNER, agentId, {
    targetKind: 'website_widget',
    targetConfig: { credentialRefs: { publishKey: credentialId } },
    idempotencyKey: key,
  }));
  ok(await approveDeployment(db, OWNER, agentId, job.id, { decision: 'approved' }));
  return job;
}

describe('credentialRefs at apply (D9)', () => {
  it('resolves refs into the adapter apply input; secret never persists in job config', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const credential = ok(await createDeploymentCredential(db, store, OWNER, agent.workspaceId, {
      label: 'Widget publish', kind: 'api_key', secret: SECRET,
    }));
    const job = await planWithRefs(agent.id, credential.id, 'refs-happy');

    // Stored config carries the ref id, never the value.
    const [stored] = await db.select().from(deploymentJobs).where(eq(deploymentJobs.id, job.id));
    expect(JSON.stringify(stored.targetConfig)).toContain(credential.id);
    expect(JSON.stringify(stored.targetConfig)).not.toContain(SECRET);

    // Refs are bound into the plan hash: a no-refs twin plan differs.
    const twin = ok(await planDeployment(db, OWNER, agent.id, {
      targetKind: 'website_widget', targetConfig: {}, idempotencyKey: 'refs-twin',
    }));
    expect(twin.planHash).not.toBe(job.planHash);

    const { captured, adapters } = spyAdapters();
    const applied = ok(await applyDeployment(db, OWNER, agent.id, job.id, { secretStore: store, adapters }));
    expect(applied.job.state).toBe('active');
    expect(captured.applyCalls).toBe(1);
    expect(captured.input?.credentials).toEqual({ publishKey: SECRET });
    expect(captured.input?.config).toEqual({});
  });

  it('fails closed before the adapter when a ref cannot be resolved', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = await planWithRefs(agent.id, 'no-such-credential', 'refs-missing');
    const { captured, adapters } = spyAdapters();

    const outcome = await applyDeployment(db, OWNER, agent.id, job.id, { secretStore: store, adapters });
    expect(outcome.kind).toBe('conflict');
    if (outcome.kind === 'conflict') expect(outcome.reason).toContain('publishKey');
    expect(captured.applyCalls).toBe(0);

    const [stored] = await db.select().from(deploymentJobs).where(eq(deploymentJobs.id, job.id));
    expect(stored.state).toBe('failed');
    const steps = await db.select().from(deploymentSteps).where(eq(deploymentSteps.jobId, job.id));
    const applyStep = steps.find((s) => s.kind === 'apply');
    expect(applyStep?.state).toBe('failed');
    expect(String(applyStep?.detail ?? '')).toContain('publishKey');
    expect(JSON.stringify(applyStep)).not.toContain(SECRET);

    const outbox = await db.select().from(deploymentOutbox).where(eq(deploymentOutbox.aggregateId, job.id));
    expect(outbox.map((r) => r.eventType)).toContain('deployment.failed');
  });

  it('fails closed when secret storage is not configured', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const credential = ok(await createDeploymentCredential(db, store, OWNER, agent.workspaceId, {
      label: 'Widget publish', kind: 'api_key', secret: SECRET,
    }));
    const job = await planWithRefs(agent.id, credential.id, 'refs-nokeyring');
    const { captured, adapters } = spyAdapters();

    const outcome = await applyDeployment(db, OWNER, agent.id, job.id, { adapters });
    expect(outcome.kind).toBe('conflict');
    if (outcome.kind === 'conflict') expect(outcome.reason).toContain('secret storage is not configured');
    expect(captured.applyCalls).toBe(0);
    const [stored] = await db.select().from(deploymentJobs).where(eq(deploymentJobs.id, job.id));
    expect(stored.state).toBe('failed');
  });

  it('fails closed when the credential was deleted after planning', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const credential = ok(await createDeploymentCredential(db, store, OWNER, agent.workspaceId, {
      label: 'Widget publish', kind: 'api_key', secret: SECRET,
    }));
    const job = await planWithRefs(agent.id, credential.id, 'refs-deleted');
    ok(await deleteDeploymentCredential(db, OWNER, agent.workspaceId, credential.id));

    const { captured, adapters } = spyAdapters();
    const outcome = await applyDeployment(db, OWNER, agent.id, job.id, { secretStore: store, adapters });
    expect(outcome.kind).toBe('conflict');
    expect(captured.applyCalls).toBe(0);
  });

  it('rejects malformed credentialRefs at plan time', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const outcome = await planDeployment(db, OWNER, agent.id, {
      targetKind: 'website_widget',
      targetConfig: { credentialRefs: 'not-an-object' },
      idempotencyKey: 'refs-malformed',
    });
    expect(outcome.kind).toBe('invalid');
    if (outcome.kind === 'invalid') {
      expect(outcome.issues.join(' ')).toContain('credentialRefs');
    }
  });

  it('jobs without refs apply exactly as before (mock adapters need none)', async () => {
    const { db } = testDb;
    const agent = await createPublishedAgent();
    const job = ok(await planDeployment(db, OWNER, agent.id, {
      targetKind: 'website_widget', targetConfig: {}, idempotencyKey: 'refs-none',
    }));
    ok(await approveDeployment(db, OWNER, agent.id, job.id, { decision: 'approved' }));
    const { captured, adapters } = spyAdapters();
    const applied = ok(await applyDeployment(db, OWNER, agent.id, job.id, { adapters }));
    expect(applied.job.state).toBe('active');
    expect(captured.input?.credentials).toBeUndefined();
  });
});
