// Deployment control-plane service (WS-09 mock core): plan → approve →
// apply(+verify+compensate) → rollback / uninstall / reconcile over the
// migration-012 ledger. No job reaches `active` without its own verify
// step succeeding; approvals bind the immutable plan hash; every state
// transition writes its A10 outbox event in the same transaction.
// See docs/architecture/deployment-decision.md.

import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, max, ne } from 'drizzle-orm';
import type { AgentDb } from './db';
import {
  agentProfileVersions, agentProfiles, agentVersions, agents, deploymentApprovals,
  deploymentInstallations, deploymentJobs, deploymentOutbox, deploymentSteps,
  memberships,
  type DeploymentApprovalDecision, type DeploymentHealthState,
  type DeploymentInstallationState, type DeploymentJobState,
  type DeploymentStepKind, type DeploymentStepState, type DeploymentTargetKind,
  type Role,
} from '../db/agentSchema';
import {
  deploymentAdapters, computePlanHash,
  type AdapterPlanInput, type DeploymentAdapter, type WebhookProbe,
} from './deploymentAdapters';
import { buildProfileConfig, canonicalStringify, manifestDigest } from './profiles';
import {
  CredentialRefsError, extractCredentialRefs, resolveDeploymentCredentials, stripCredentialRefs,
} from './deploymentCredentials';
import { createSecretStore, SecretsUnavailableError, type SecretStore } from './secrets';

export type DeploymentOutcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'missing' }
  | { kind: 'forbidden' }
  | { kind: 'conflict'; reason: string }
  | { kind: 'invalid'; issues: string[] };

export interface DeploymentDeps {
  adapters?: Record<DeploymentTargetKind, DeploymentAdapter>;
  probe?: WebhookProbe;
  now?: () => Date;
  /** D9: sealed credential store (or factory) for resolving credentialRefs at apply. */
  secretStore?: SecretStore | (() => Promise<SecretStore>);
}

export interface ResolvedDeploymentDeps {
  adapters: Record<DeploymentTargetKind, DeploymentAdapter>;
  probe: WebhookProbe;
  now: () => Date;
  secretStore: () => Promise<SecretStore>;
}

export interface DeploymentJobRow {
  id: string;
  workspaceId: string;
  agentId: string;
  version: number;
  profileVersionId: string | null;
  targetKind: DeploymentTargetKind;
  targetConfig: Record<string, unknown>;
  state: DeploymentJobState;
  idempotencyKey: string;
  planHash: string;
  manifestDigest: string;
  adapterVersion: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeploymentStepRow {
  id: string;
  jobId: string;
  workspaceId: string;
  stepOrder: number;
  kind: DeploymentStepKind;
  state: DeploymentStepState;
  attempt: number;
  externalId: string | null;
  resultDigest: string | null;
  detail: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeploymentApprovalRow {
  id: string;
  jobId: string;
  workspaceId: string;
  actorId: string;
  decision: DeploymentApprovalDecision;
  scopeHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface DeploymentInstallationRow {
  id: string;
  jobId: string;
  workspaceId: string;
  agentId: string;
  targetKind: DeploymentTargetKind;
  destinationExternalId: string;
  artifact: string;
  artifactDigest: string;
  manifestDigest: string;
  version: number;
  state: DeploymentInstallationState;
  healthState: DeploymentHealthState;
  lastVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeploymentDetail {
  job: DeploymentJobRow;
  steps: DeploymentStepRow[];
  approvals: DeploymentApprovalRow[];
  installation: DeploymentInstallationRow | null;
}

export interface DeploymentListItem {
  job: DeploymentJobRow;
  installation: DeploymentInstallationRow | null;
}

export interface DeploymentReconcileReport {
  jobId: string;
  installationId: string | null;
  jobState: DeploymentJobState;
  installationState: DeploymentInstallationState | null;
  inSync: boolean;
  drift: string[];
}

const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

type Tx = Parameters<Parameters<AgentDb['transaction']>[0]>[0];

function toJobRow(row: typeof deploymentJobs.$inferSelect): DeploymentJobRow {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    version: row.version,
    profileVersionId: row.profileVersionId,
    targetKind: row.targetKind,
    targetConfig: row.targetConfig,
    state: row.state,
    idempotencyKey: row.idempotencyKey,
    planHash: row.planHash,
    manifestDigest: row.manifestDigest,
    adapterVersion: row.adapterVersion,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toStepRow(row: typeof deploymentSteps.$inferSelect): DeploymentStepRow {
  return {
    id: row.id,
    jobId: row.jobId,
    workspaceId: row.workspaceId,
    stepOrder: row.stepOrder,
    kind: row.kind,
    state: row.state,
    attempt: row.attempt,
    externalId: row.externalId,
    resultDigest: row.resultDigest,
    detail: row.detail,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toApprovalRow(row: typeof deploymentApprovals.$inferSelect): DeploymentApprovalRow {
  return {
    id: row.id,
    jobId: row.jobId,
    workspaceId: row.workspaceId,
    actorId: row.actorId,
    decision: row.decision,
    scopeHash: row.scopeHash,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

function toInstallationRow(
  row: typeof deploymentInstallations.$inferSelect,
): DeploymentInstallationRow {
  return {
    id: row.id,
    jobId: row.jobId,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    targetKind: row.targetKind,
    destinationExternalId: row.destinationExternalId,
    artifact: row.artifact,
    artifactDigest: row.artifactDigest,
    manifestDigest: row.manifestDigest,
    version: row.version,
    state: row.state,
    healthState: row.healthState,
    lastVerifiedAt: row.lastVerifiedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

interface DeploymentAccess {
  workspaceId: string;
  latestVersion: number | null;
  role: Role;
}

/** Agent access through membership, mirroring repository/profiles (private there). */
async function findDeploymentAccess(
  db: AgentDb | Tx, userId: string, agentId: string,
): Promise<DeploymentAccess | null> {
  const [row] = await db
    .select({
      workspaceId: agents.workspaceId,
      latestVersion: agents.latestVersion,
      role: memberships.role,
    })
    .from(agents)
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, agents.workspaceId), eq(memberships.userId, userId)),
    )
    .where(and(eq(agents.id, agentId), isNull(agents.archivedAt)))
    .limit(1);
  return row ?? null;
}

async function loadJob(
  db: AgentDb | Tx, agentId: string, jobId: string, forUpdate = false,
): Promise<typeof deploymentJobs.$inferSelect | null> {
  const query = db.select().from(deploymentJobs)
    .where(and(eq(deploymentJobs.id, jobId), eq(deploymentJobs.agentId, agentId)))
    .limit(1);
  const [row] = forUpdate ? await query.for('update') : await query;
  return row ?? null;
}

async function loadSteps(db: AgentDb | Tx, jobId: string): Promise<DeploymentStepRow[]> {
  const rows = await db.select().from(deploymentSteps)
    .where(eq(deploymentSteps.jobId, jobId))
    .orderBy(asc(deploymentSteps.stepOrder));
  return rows.map(toStepRow);
}

async function loadApprovals(db: AgentDb | Tx, jobId: string): Promise<DeploymentApprovalRow[]> {
  const rows = await db.select().from(deploymentApprovals)
    .where(eq(deploymentApprovals.jobId, jobId))
    .orderBy(desc(deploymentApprovals.createdAt));
  return rows.map(toApprovalRow);
}

async function loadInstallation(
  db: AgentDb | Tx, jobId: string,
): Promise<typeof deploymentInstallations.$inferSelect | null> {
  const [row] = await db.select().from(deploymentInstallations)
    .where(eq(deploymentInstallations.jobId, jobId))
    .limit(1);
  return row ?? null;
}

async function buildDetail(
  db: AgentDb | Tx, job: typeof deploymentJobs.$inferSelect,
): Promise<DeploymentDetail> {
  const [steps, approvals, installation] = await Promise.all([
    loadSteps(db, job.id),
    loadApprovals(db, job.id),
    loadInstallation(db, job.id),
  ]);
  return {
    job: toJobRow(job),
    steps,
    approvals,
    installation: installation ? toInstallationRow(installation) : null,
  };
}

async function insertOutbox(
  tx: Tx,
  workspaceId: string,
  aggregateId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await tx.insert(deploymentOutbox).values({
    id: randomUUID(),
    workspaceId,
    aggregateId,
    eventType,
    payload,
  });
}

async function appendStep(
  tx: Tx,
  job: typeof deploymentJobs.$inferSelect,
  values: {
    kind: DeploymentStepKind;
    state: DeploymentStepState;
    attempt: number;
    externalId?: string | null;
    resultDigest?: string | null;
    detail?: string | null;
  },
): Promise<void> {
  const [maxRow] = await tx.select({ value: max(deploymentSteps.stepOrder) })
    .from(deploymentSteps)
    .where(eq(deploymentSteps.jobId, job.id));
  await tx.insert(deploymentSteps).values({
    id: randomUUID(),
    jobId: job.id,
    workspaceId: job.workspaceId,
    stepOrder: (maxRow?.value ?? 0) + 1,
    kind: values.kind,
    state: values.state,
    attempt: values.attempt,
    externalId: values.externalId ?? null,
    resultDigest: values.resultDigest ?? null,
    detail: values.detail ?? null,
  });
}

async function updateStepByKind(
  tx: Tx,
  jobId: string,
  kind: DeploymentStepKind,
  patch: Partial<{
    state: DeploymentStepState;
    attempt: number;
    externalId: string | null;
    resultDigest: string | null;
    detail: string | null;
  }>,
): Promise<void> {
  await tx.update(deploymentSteps)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(deploymentSteps.jobId, jobId), eq(deploymentSteps.kind, kind)));
}

export function planInputOf(job: typeof deploymentJobs.$inferSelect): AdapterPlanInput {
  return {
    workspaceId: job.workspaceId,
    agentId: job.agentId,
    version: job.version,
    profileVersionId: job.profileVersionId,
    manifestDigest: job.manifestDigest,
    // D9: adapters never see credentialRefs (ids resolve at apply time);
    // stripping here also keeps derived artifact ids stable.
    config: stripCredentialRefs(job.targetConfig),
  };
}

export function resolveDeps(deps?: DeploymentDeps): ResolvedDeploymentDeps {
  return {
    adapters: deps?.adapters ?? deploymentAdapters,
    probe: deps?.probe ?? (async () => ({
      ok: true,
      detail: 'simulated probe acknowledged the endpoint (no outbound request was made)',
    })),
    now: deps?.now ?? (() => new Date()),
    secretStore: async () => {
      if (!deps?.secretStore) return createSecretStore(null);
      return typeof deps.secretStore === 'function'
        ? deps.secretStore()
        : deps.secretStore;
    },
  };
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { cause?: { code?: string }; code?: string })?.cause?.code
    ?? (error as { code?: string })?.code;
  return code === '23505' || /unique|duplicate/i.test(error instanceof Error ? error.message : '');
}

export interface PlanDeploymentInput {
  targetKind: DeploymentTargetKind;
  targetConfig: Record<string, unknown>;
  version?: number;
  profileVersionId?: string | null;
  idempotencyKey: string;
}

export async function planDeployment(
  db: AgentDb, userId: string, agentId: string, input: PlanDeploymentInput,
  deps?: DeploymentDeps,
): Promise<DeploymentOutcome<DeploymentJobRow>> {
  const { adapters } = resolveDeps(deps);
  const adapter = adapters[input.targetKind];
  const profileVersionId = input.profileVersionId ?? null;
  try {
    return await db.transaction(async (tx) => {
      const access = await findDeploymentAccess(tx, userId, agentId);
      if (!access) return { kind: 'missing' } as DeploymentOutcome<DeploymentJobRow>;
      if (access.role === 'viewer') return { kind: 'forbidden' } as DeploymentOutcome<DeploymentJobRow>;

      // Resolve the deployable version and its canonical manifest digest.
      let version: number;
      let digest: string;
      if (profileVersionId !== null) {
        const [row] = await tx.select({
          agentVersion: agentProfileVersions.agentVersion,
          manifestDigest: agentProfileVersions.manifestDigest,
        })
          .from(agentProfileVersions)
          .innerJoin(agentProfiles, eq(agentProfiles.id, agentProfileVersions.profileId))
          .where(and(
            eq(agentProfileVersions.id, profileVersionId),
            eq(agentProfiles.agentId, agentId),
          ))
          .limit(1);
        if (!row) return { kind: 'missing' } as DeploymentOutcome<DeploymentJobRow>;
        version = row.agentVersion;
        digest = row.manifestDigest;
      } else {
        version = input.version ?? access.latestVersion ?? -1;
        if (version < 0) {
          return {
            kind: 'invalid',
            issues: ['agent has no published version to deploy'],
          } as DeploymentOutcome<DeploymentJobRow>;
        }
        const [published] = await tx.select({ manifest: agentVersions.manifest })
          .from(agentVersions)
          .where(and(eq(agentVersions.agentId, agentId), eq(agentVersions.version, version)))
          .limit(1);
        if (!published) return { kind: 'missing' } as DeploymentOutcome<DeploymentJobRow>;
        digest = manifestDigest(
          published.manifest,
          buildProfileConfig(published.manifest, version).grants,
        );
      }

      // D9: validate credentialRefs (ids only) up front; adapters never
      // see refs (they reject unknown config fields), and the plan hash
      // below binds the refs alongside the normalized adapter config.
      let credentialRefs: Record<string, string> | null = null;
      try {
        credentialRefs = extractCredentialRefs(input.targetConfig);
      } catch (error) {
        if (error instanceof CredentialRefsError) {
          return { kind: 'invalid', issues: [error.message] } as DeploymentOutcome<DeploymentJobRow>;
        }
        throw error;
      }
      const planInput: AdapterPlanInput = {
        workspaceId: access.workspaceId,
        agentId,
        version,
        profileVersionId,
        manifestDigest: digest,
        config: stripCredentialRefs(input.targetConfig),
      };
      const preflight = adapter.preflight(planInput);
      if (!preflight.ok) {
        return { kind: 'invalid', issues: preflight.errors } as DeploymentOutcome<DeploymentJobRow>;
      }
      const normalizedConfig = preflight.config;
      const plannedSteps = adapter.planSteps({ ...planInput, config: normalizedConfig });
      const planHash = computePlanHash({
        kind: input.targetKind,
        adapterVersion: adapter.version,
        workspaceId: access.workspaceId,
        agentId,
        version,
        profileVersionId,
        manifestDigest: digest,
        config: credentialRefs ? { ...normalizedConfig, credentialRefs } : normalizedConfig,
        steps: plannedSteps.map((s) => s.kind),
      });

      // Idempotent replay: same key + same resolved plan returns the job.
      const [existing] = await tx.select().from(deploymentJobs)
        .where(and(
          eq(deploymentJobs.workspaceId, access.workspaceId),
          eq(deploymentJobs.idempotencyKey, input.idempotencyKey),
        ))
        .limit(1);
      if (existing) {
        const samePlan = existing.agentId === agentId
          && existing.targetKind === input.targetKind
          && existing.version === version
          && existing.profileVersionId === profileVersionId
          && existing.planHash === planHash;
        if (!samePlan) {
          return {
            kind: 'conflict',
            reason: 'idempotency key already used for a different deployment plan',
          } as DeploymentOutcome<DeploymentJobRow>;
        }
        return { kind: 'ok', value: toJobRow(existing) } as DeploymentOutcome<DeploymentJobRow>;
      }

      const jobId = randomUUID();
      const [inserted] = await tx.insert(deploymentJobs).values({
        id: jobId,
        workspaceId: access.workspaceId,
        agentId,
        version,
        profileVersionId,
        targetKind: input.targetKind,
        // Refs (ids only, never values) persist with the job so the
        // apply step can resolve them; planInputOf strips them again
        // before anything adapter-facing.
        targetConfig: credentialRefs ? { ...normalizedConfig, credentialRefs } : normalizedConfig,
        state: 'planned',
        idempotencyKey: input.idempotencyKey,
        planHash,
        manifestDigest: digest,
        adapterVersion: adapter.version,
        createdBy: userId,
      }).returning();
      for (const [index, step] of plannedSteps.entries()) {
        await tx.insert(deploymentSteps).values({
          id: randomUUID(),
          jobId,
          workspaceId: access.workspaceId,
          stepOrder: index + 1,
          kind: step.kind,
          state: step.kind === 'preflight' ? 'succeeded' : 'pending',
          attempt: step.kind === 'preflight' ? 1 : 0,
          detail: step.kind === 'preflight' ? `${step.label}: ok (simulated)` : step.label,
        });
      }
      await insertOutbox(tx, access.workspaceId, jobId, 'deployment.plan_created', {
        jobId,
        agentId,
        targetKind: input.targetKind,
        version,
        profileVersionId,
        planHash,
        manifestDigest: digest,
        state: 'planned',
      });
      await insertOutbox(tx, access.workspaceId, jobId, 'deployment.authorization_required', {
        jobId,
        agentId,
        planHash,
        state: 'planned',
      });
      return { kind: 'ok', value: toJobRow(inserted) } as DeploymentOutcome<DeploymentJobRow>;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Lost an idempotency race: the winning job is the replay result.
      const access = await findDeploymentAccess(db, userId, agentId);
      if (!access) return { kind: 'missing' };
      const [existing] = await db.select().from(deploymentJobs)
        .where(and(
          eq(deploymentJobs.workspaceId, access.workspaceId),
          eq(deploymentJobs.idempotencyKey, input.idempotencyKey),
        ))
        .limit(1);
      if (existing) return { kind: 'ok', value: toJobRow(existing) };
    }
    throw error;
  }
}

export async function approveDeployment(
  db: AgentDb, userId: string, agentId: string, jobId: string,
  input: { decision: DeploymentApprovalDecision },
  deps?: DeploymentDeps,
): Promise<DeploymentOutcome<DeploymentApprovalRow>> {
  const { now } = resolveDeps(deps);
  return db.transaction(async (tx) => {
    const access = await findDeploymentAccess(tx, userId, agentId);
    if (!access) return { kind: 'missing' } as DeploymentOutcome<DeploymentApprovalRow>;
    if (access.role === 'viewer') return { kind: 'forbidden' } as DeploymentOutcome<DeploymentApprovalRow>;
    const job = await loadJob(tx, agentId, jobId, true);
    if (!job) return { kind: 'missing' } as DeploymentOutcome<DeploymentApprovalRow>;
    if (job.state !== 'planned') {
      return {
        kind: 'conflict',
        reason: `approvals require a planned job (job is ${job.state})`,
      } as DeploymentOutcome<DeploymentApprovalRow>;
    }
    const [inserted] = await tx.insert(deploymentApprovals).values({
      id: randomUUID(),
      jobId: job.id,
      workspaceId: job.workspaceId,
      actorId: userId,
      decision: input.decision,
      scopeHash: job.planHash,
      expiresAt: new Date(now().getTime() + APPROVAL_TTL_MS),
    }).returning();
    return { kind: 'ok', value: toApprovalRow(inserted) } as DeploymentOutcome<DeploymentApprovalRow>;
  });
}

export async function applyDeployment(
  db: AgentDb, userId: string, agentId: string, jobId: string,
  deps?: DeploymentDeps,
): Promise<DeploymentOutcome<DeploymentDetail>> {
  const resolved = resolveDeps(deps);

  // Phase A: approval gate + simulated apply, in one transaction.
  const phaseA = await db.transaction(async (tx) => {
    const access = await findDeploymentAccess(tx, userId, agentId);
    if (!access) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    if (access.role === 'viewer') return { kind: 'forbidden' } as DeploymentOutcome<DeploymentDetail>;
    const job = await loadJob(tx, agentId, jobId, true);
    if (!job) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    if (job.state === 'active') {
      return { kind: 'ok', value: await buildDetail(tx, job) } as DeploymentOutcome<DeploymentDetail>;
    }
    if (job.state !== 'planned') {
      return {
        kind: 'conflict',
        reason: `cannot apply a job in state ${job.state}`,
      } as DeploymentOutcome<DeploymentDetail>;
    }
    const approvals = await loadApprovals(tx, job.id);
    const latest = approvals[0];
    const now = resolved.now();
    if (!latest) {
      return { kind: 'conflict', reason: 'apply requires an approval' } as DeploymentOutcome<DeploymentDetail>;
    }
    if (latest.decision !== 'approved') {
      return {
        kind: 'conflict',
        reason: 'latest approval decision is rejected',
      } as DeploymentOutcome<DeploymentDetail>;
    }
    if (latest.scopeHash !== job.planHash) {
      return {
        kind: 'conflict',
        reason: 'approval does not bind this plan hash',
      } as DeploymentOutcome<DeploymentDetail>;
    }
    if (latest.expiresAt.getTime() <= now.getTime()) {
      return { kind: 'conflict', reason: 'approval expired' } as DeploymentOutcome<DeploymentDetail>;
    }

    // D9: resolve credentialRefs (ids stored in config) to sealed
    // values for the adapter seam. Fail-closed: any resolution error
    // fails the apply step and the job before the adapter runs.
    let credentials: Record<string, string> | undefined;
    try {
      const refs = extractCredentialRefs(job.targetConfig);
      if (refs) {
        const store = await resolved.secretStore();
        credentials = await resolveDeploymentCredentials(tx, store, job.workspaceId, refs);
      }
    } catch (error) {
      const reason = error instanceof SecretsUnavailableError
        ? 'credential resolution unavailable: secret storage is not configured'
        : error instanceof Error
          ? error.message
          : 'credential resolution failed';
      const at = resolved.now();
      await updateStepByKind(tx, job.id, 'apply', { state: 'failed', attempt: 1, detail: reason });
      await tx.update(deploymentJobs)
        .set({ state: 'failed', updatedAt: at })
        .where(eq(deploymentJobs.id, job.id));
      await insertOutbox(tx, job.workspaceId, job.id, 'deployment.failed', {
        jobId: job.id,
        agentId: job.agentId,
        targetKind: job.targetKind,
        detail: reason,
        state: 'failed',
      });
      return { kind: 'conflict', reason } as DeploymentOutcome<DeploymentDetail>;
    }

    const adapter = resolved.adapters[job.targetKind];
    const applied = adapter.apply({ ...planInputOf(job), ...(credentials ? { credentials } : {}) });
    const at = resolved.now();
    await tx.update(deploymentJobs)
      .set({ state: 'verifying', updatedAt: at })
      .where(eq(deploymentJobs.id, job.id));
    await updateStepByKind(tx, job.id, 'apply', {
      state: 'succeeded',
      attempt: 1,
      externalId: applied.externalId,
      resultDigest: applied.artifactDigest,
      detail: 'applied (simulated)',
    });
    await updateStepByKind(tx, job.id, 'verify', { state: 'running', attempt: 1 });
    await tx.insert(deploymentInstallations).values({
      id: randomUUID(),
      jobId: job.id,
      workspaceId: job.workspaceId,
      agentId: job.agentId,
      targetKind: job.targetKind,
      destinationExternalId: applied.externalId,
      artifact: applied.artifact,
      artifactDigest: applied.artifactDigest,
      manifestDigest: job.manifestDigest,
      version: job.version,
      state: 'verifying',
      healthState: 'unknown',
    });
    await insertOutbox(tx, job.workspaceId, job.id, 'deployment.started', {
      jobId: job.id,
      agentId: job.agentId,
      targetKind: job.targetKind,
      externalId: applied.externalId,
      artifactDigest: applied.artifactDigest,
      state: 'verifying',
    });
    return { kind: 'proceed', jobId: job.id, applied } as const;
  });
  if (phaseA.kind !== 'proceed') return phaseA;
  const { applied } = phaseA;
  const jobRow = await loadJob(db, agentId, jobId);
  if (!jobRow) return { kind: 'missing' };

  // Phase B: independent verification (probe runs outside any transaction).
  const adapter = resolved.adapters[jobRow.targetKind];
  const input = planInputOf(jobRow);
  let verification: { ok: boolean; detail: string; resultDigest: string };
  try {
    verification = await adapter.verify(input, applied, { probe: resolved.probe });
  } catch (error) {
    verification = {
      ok: false,
      detail: `probe error: ${error instanceof Error ? error.message : 'unknown'}`,
      resultDigest: canonicalStringify({ externalId: applied.externalId, ok: false }),
    };
  }

  // Phase C: activate or compensate, in one transaction.
  return db.transaction(async (tx) => {
    const job = await loadJob(tx, agentId, jobId, true);
    if (!job) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    const at = resolved.now();
    if (verification.ok) {
      await updateStepByKind(tx, job.id, 'verify', {
        state: 'succeeded',
        resultDigest: verification.resultDigest,
        detail: verification.detail,
      });
      await tx.update(deploymentInstallations)
        .set({ state: 'active', healthState: 'healthy', lastVerifiedAt: at, updatedAt: at })
        .where(eq(deploymentInstallations.jobId, job.id));
      // Supersede any prior active release for this agent + target kind.
      const priors = await tx.select().from(deploymentInstallations)
        .where(and(
          eq(deploymentInstallations.workspaceId, job.workspaceId),
          eq(deploymentInstallations.agentId, job.agentId),
          eq(deploymentInstallations.targetKind, job.targetKind),
          eq(deploymentInstallations.state, 'active'),
          ne(deploymentInstallations.jobId, job.id),
        ));
      for (const prior of priors) {
        await tx.update(deploymentInstallations)
          .set({ state: 'superseded', updatedAt: at })
          .where(eq(deploymentInstallations.id, prior.id));
        await tx.update(deploymentJobs)
          .set({ state: 'superseded', updatedAt: at })
          .where(eq(deploymentJobs.id, prior.jobId));
        await insertOutbox(tx, job.workspaceId, prior.jobId, 'deployment.superseded', {
          jobId: prior.jobId,
          agentId: job.agentId,
          targetKind: job.targetKind,
          supersededBy: job.id,
          state: 'superseded',
        });
      }
      await tx.update(deploymentJobs)
        .set({ state: 'active', updatedAt: at })
        .where(eq(deploymentJobs.id, job.id));
      await insertOutbox(tx, job.workspaceId, job.id, 'deployment.verified', {
        jobId: job.id,
        agentId: job.agentId,
        targetKind: job.targetKind,
        externalId: applied.externalId,
        artifactDigest: applied.artifactDigest,
        state: 'active',
      });
    } else {
      await updateStepByKind(tx, job.id, 'verify', {
        state: 'failed',
        resultDigest: verification.resultDigest,
        detail: verification.detail,
      });
      const compensated = adapter.rollback(input, applied);
      await appendStep(tx, job, {
        kind: 'rollback',
        state: compensated.ok ? 'succeeded' : 'failed',
        attempt: 1,
        externalId: applied.externalId,
        resultDigest: compensated.resultDigest,
        detail: compensated.detail,
      });
      await tx.update(deploymentInstallations)
        .set({ state: 'failed', healthState: 'unhealthy', updatedAt: at })
        .where(eq(deploymentInstallations.jobId, job.id));
      await tx.update(deploymentJobs)
        .set({ state: 'failed', updatedAt: at })
        .where(eq(deploymentJobs.id, job.id));
      await insertOutbox(tx, job.workspaceId, job.id, 'deployment.failed', {
        jobId: job.id,
        agentId: job.agentId,
        targetKind: job.targetKind,
        externalId: applied.externalId,
        detail: verification.detail,
        compensated: compensated.ok,
        state: 'failed',
      });
    }
    const fresh = await loadJob(tx, agentId, jobId);
    return { kind: 'ok', value: await buildDetail(tx, fresh ?? job) } as DeploymentOutcome<DeploymentDetail>;
  });
}

export async function rollbackDeployment(
  db: AgentDb, userId: string, agentId: string, jobId: string,
  deps?: DeploymentDeps,
): Promise<DeploymentOutcome<DeploymentDetail>> {
  const resolved = resolveDeps(deps);
  return db.transaction(async (tx) => {
    const access = await findDeploymentAccess(tx, userId, agentId);
    if (!access) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    if (access.role === 'viewer') return { kind: 'forbidden' } as DeploymentOutcome<DeploymentDetail>;
    const job = await loadJob(tx, agentId, jobId, true);
    if (!job) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    if (job.state !== 'active') {
      return {
        kind: 'conflict',
        reason: `rollback requires an active job (job is ${job.state})`,
      } as DeploymentOutcome<DeploymentDetail>;
    }
    const installation = await loadInstallation(tx, job.id);
    if (!installation || installation.state !== 'active') {
      return {
        kind: 'conflict',
        reason: 'job has no active installation to roll back',
      } as DeploymentOutcome<DeploymentDetail>;
    }
    const at = resolved.now();
    const adapter = resolved.adapters[job.targetKind];
    const compensated = adapter.rollback(planInputOf(job), {
      externalId: installation.destinationExternalId,
      artifact: installation.artifact,
      artifactDigest: installation.artifactDigest,
    });
    await appendStep(tx, job, {
      kind: 'rollback',
      state: compensated.ok ? 'succeeded' : 'failed',
      attempt: 1,
      externalId: installation.destinationExternalId,
      resultDigest: compensated.resultDigest,
      detail: compensated.detail,
    });
    await tx.update(deploymentInstallations)
      .set({ state: 'rolled_back', healthState: 'unhealthy', updatedAt: at })
      .where(eq(deploymentInstallations.id, installation.id));
    await tx.update(deploymentJobs)
      .set({ state: 'rolled_back', updatedAt: at })
      .where(eq(deploymentJobs.id, job.id));

    // Reactivate the most recent superseded release, if one exists.
    let reactivatedJobId: string | null = null;
    const [prior] = await tx.select().from(deploymentInstallations)
      .where(and(
        eq(deploymentInstallations.workspaceId, job.workspaceId),
        eq(deploymentInstallations.agentId, job.agentId),
        eq(deploymentInstallations.targetKind, job.targetKind),
        eq(deploymentInstallations.state, 'superseded'),
      ))
      .orderBy(desc(deploymentInstallations.createdAt))
      .limit(1);
    if (prior) {
      await tx.update(deploymentInstallations)
        .set({ state: 'active', healthState: 'healthy', lastVerifiedAt: at, updatedAt: at })
        .where(eq(deploymentInstallations.id, prior.id));
      await tx.update(deploymentJobs)
        .set({ state: 'active', updatedAt: at })
        .where(eq(deploymentJobs.id, prior.jobId));
      reactivatedJobId = prior.jobId;
    }
    await insertOutbox(tx, job.workspaceId, job.id, 'deployment.rolled_back', {
      jobId: job.id,
      agentId: job.agentId,
      targetKind: job.targetKind,
      externalId: installation.destinationExternalId,
      reactivatedJobId,
      state: 'rolled_back',
    });
    const fresh = await loadJob(tx, agentId, jobId);
    return { kind: 'ok', value: await buildDetail(tx, fresh ?? job) } as DeploymentOutcome<DeploymentDetail>;
  });
}

export async function uninstallDeployment(
  db: AgentDb, userId: string, agentId: string, jobId: string,
  deps?: DeploymentDeps,
): Promise<DeploymentOutcome<DeploymentDetail>> {
  const resolved = resolveDeps(deps);
  return db.transaction(async (tx) => {
    const access = await findDeploymentAccess(tx, userId, agentId);
    if (!access) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    if (access.role === 'viewer') return { kind: 'forbidden' } as DeploymentOutcome<DeploymentDetail>;
    const job = await loadJob(tx, agentId, jobId, true);
    if (!job) return { kind: 'missing' } as DeploymentOutcome<DeploymentDetail>;
    if (job.state !== 'active' && job.state !== 'planned') {
      return {
        kind: 'conflict',
        reason: `cannot uninstall a job in state ${job.state}`,
      } as DeploymentOutcome<DeploymentDetail>;
    }
    const at = resolved.now();
    const installation = await loadInstallation(tx, job.id);
    if (installation) {
      await tx.update(deploymentInstallations)
        .set({ state: 'uninstalled', healthState: 'unhealthy', updatedAt: at })
        .where(eq(deploymentInstallations.id, installation.id));
    }
    await tx.update(deploymentJobs)
      .set({ state: 'uninstalled', updatedAt: at })
      .where(eq(deploymentJobs.id, job.id));
    await insertOutbox(tx, job.workspaceId, job.id, 'deployment.uninstalled', {
      jobId: job.id,
      agentId: job.agentId,
      targetKind: job.targetKind,
      externalId: installation?.destinationExternalId ?? null,
      state: 'uninstalled',
    });
    const fresh = await loadJob(tx, agentId, jobId);
    return { kind: 'ok', value: await buildDetail(tx, fresh ?? job) } as DeploymentOutcome<DeploymentDetail>;
  });
}

export async function reconcileDeployment(
  db: AgentDb, userId: string, agentId: string, jobId: string,
  deps?: DeploymentDeps,
): Promise<DeploymentOutcome<DeploymentReconcileReport>> {
  const resolved = resolveDeps(deps);
  const access = await findDeploymentAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const job = await loadJob(db, agentId, jobId);
  if (!job) return { kind: 'missing' };
  const installation = await loadInstallation(db, job.id);
  const adapter = resolved.adapters[job.targetKind];
  const outcome = adapter.reconcile(
    planInputOf(job),
    installation
      ? {
          externalId: installation.destinationExternalId,
          artifactDigest: installation.artifactDigest,
        }
      : null,
  );
  return {
    kind: 'ok',
    value: {
      jobId: job.id,
      installationId: installation?.id ?? null,
      jobState: job.state,
      installationState: installation?.state ?? null,
      inSync: outcome.inSync,
      drift: outcome.drift,
    },
  };
}

export async function listDeployments(
  db: AgentDb, userId: string, agentId: string,
): Promise<DeploymentOutcome<DeploymentListItem[]>> {
  const access = await findDeploymentAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const jobs = await db.select().from(deploymentJobs)
    .where(eq(deploymentJobs.agentId, agentId))
    .orderBy(desc(deploymentJobs.createdAt));
  if (jobs.length === 0) return { kind: 'ok', value: [] };
  const installations = await db.select().from(deploymentInstallations)
    .where(inArray(deploymentInstallations.jobId, jobs.map((j) => j.id)));
  const byJob = new Map(installations.map((row) => [row.jobId, toInstallationRow(row)]));
  return {
    kind: 'ok',
    value: jobs.map((job) => ({
      job: toJobRow(job),
      installation: byJob.get(job.id) ?? null,
    })),
  };
}

export interface DeploymentCenterRow extends DeploymentListItem {
  agentId: string;
  agentName: string;
}

/** Recent deployment jobs across every workspace the user belongs to (Deployment Center). */
export async function listWorkspaceDeployments(
  db: AgentDb, userId: string, limit = 50,
): Promise<DeploymentOutcome<DeploymentCenterRow[]>> {
  const rows = await db
    .select({ job: deploymentJobs, agentName: agents.name })
    .from(deploymentJobs)
    .innerJoin(agents, eq(agents.id, deploymentJobs.agentId))
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, deploymentJobs.workspaceId), eq(memberships.userId, userId)),
    )
    .orderBy(desc(deploymentJobs.createdAt))
    .limit(limit);
  if (rows.length === 0) return { kind: 'ok', value: [] };
  const installations = await db.select().from(deploymentInstallations)
    .where(inArray(deploymentInstallations.jobId, rows.map((row) => row.job.id)));
  const byJob = new Map(installations.map((row) => [row.jobId, toInstallationRow(row)]));
  return {
    kind: 'ok',
    value: rows.map((row) => ({
      job: toJobRow(row.job),
      installation: byJob.get(row.job.id) ?? null,
      agentId: row.job.agentId,
      agentName: row.agentName,
    })),
  };
}

export async function getDeployment(
  db: AgentDb, userId: string, agentId: string, jobId: string,
): Promise<DeploymentOutcome<DeploymentDetail>> {
  const access = await findDeploymentAccess(db, userId, agentId);
  if (!access) return { kind: 'missing' };
  const job = await loadJob(db, agentId, jobId);
  if (!job) return { kind: 'missing' };
  return { kind: 'ok', value: await buildDetail(db, job) };
}
