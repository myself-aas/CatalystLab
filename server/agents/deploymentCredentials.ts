import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { AgentDb } from './db';
import type { Outcome } from './repository';
import type { SecretStore } from './secrets';
import {
  auditEvents, deploymentCredentials, memberships,
  type DeploymentCredentialKind, type Role,
} from '../db/agentSchema';

export type { DeploymentCredentialKind };

/**
 * Deployment credential references — D9 (Plan 04 sealed-store seam).
 *
 * External deployment applies need credentials, but secret values must
 * never live in deployment_jobs.target_config (inspectable, hashed,
 * replicated). Instead jobs carry `credentialRefs: { name: credentialId }`
 * in their config — ids only, which the plan hash binds — and the
 * apply step resolves them against this table through the Plan 04
 * AEAD secret store, context-bound per row. Resolution is fail-closed:
 * a missing/deleted/wrong-workspace reference or an unopenable envelope
 * aborts the apply before any adapter runs. Mock adapters declare no
 * credential needs, so jobs without refs are unaffected.
 */

export class CredentialRefsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialRefsError';
  }
}

export class CredentialResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialResolutionError';
  }
}

export interface DeploymentCredentialSummary {
  id: string;
  workspaceId: string;
  label: string;
  kind: DeploymentCredentialKind;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

/** AEAD context binding an envelope to its credential row. */
export function deploymentCredentialContext(credentialId: string): string {
  return `deployment-credential:${credentialId}`;
}

const MAX_CREDENTIAL_REFS = 8;

/**
 * Extract validated credentialRefs from a target config. Returns null
 * when absent. Throws CredentialRefsError on malformed shapes — ref
 * *names* and ids are safe to echo; values never appear here.
 */
export function extractCredentialRefs(
  config: Record<string, unknown>,
): Record<string, string> | null {
  if (!('credentialRefs' in config) || config.credentialRefs === undefined) return null;
  const refs = config.credentialRefs;
  if (typeof refs !== 'object' || refs === null || Array.isArray(refs)) {
    throw new CredentialRefsError('credentialRefs must be an object mapping names to credential ids');
  }
  const entries = Object.entries(refs as Record<string, unknown>);
  if (entries.length === 0) return null;
  if (entries.length > MAX_CREDENTIAL_REFS) {
    throw new CredentialRefsError(`credentialRefs supports at most ${MAX_CREDENTIAL_REFS} references`);
  }
  const validated: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (name.length === 0 || name.length > 40) {
      throw new CredentialRefsError('credential reference names must be 1-40 characters');
    }
    if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
      throw new CredentialRefsError(`credential reference "${name}" must name a credential id`);
    }
    validated[name] = value;
  }
  return validated;
}

/** Adapter-facing config copy with credentialRefs removed (adapters reject unknown fields). */
export function stripCredentialRefs(config: Record<string, unknown>): Record<string, unknown> {
  if (!('credentialRefs' in config)) return config;
  const copy = { ...config };
  delete copy.credentialRefs;
  return copy;
}

async function findWorkspaceRole(db: AgentDb, userId: string, workspaceId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function auditCredential(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  credentialId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType: 'deployment_credential',
    targetId: credentialId,
    detail,
  });
}

function toSummary(row: typeof deploymentCredentials.$inferSelect): DeploymentCredentialSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    label: row.label,
    kind: row.kind,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createDeploymentCredential(
  db: AgentDb,
  store: SecretStore,
  userId: string,
  workspaceId: string,
  input: { label: string; kind: DeploymentCredentialKind; secret: string },
): Promise<Outcome<DeploymentCredentialSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const id = randomUUID();
  // Seal before insert: a missing keyring throws and nothing is stored.
  const secretSealed = await store.sealWithContext(deploymentCredentialContext(id), input.secret);
  const [row] = await db.insert(deploymentCredentials).values({
    id,
    workspaceId,
    label: input.label,
    kind: input.kind,
    secretSealed,
    createdBy: userId,
  }).returning();
  await auditCredential(db, workspaceId, userId, 'deployment.credential.created', id, {
    label: input.label, kind: input.kind,
  });
  return { kind: 'ok', value: toSummary(row) };
}

export async function listDeploymentCredentials(
  db: AgentDb,
  userId: string,
  workspaceId: string,
): Promise<Outcome<DeploymentCredentialSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db
    .select()
    .from(deploymentCredentials)
    .where(and(
      eq(deploymentCredentials.workspaceId, workspaceId),
      isNull(deploymentCredentials.deletedAt),
    ))
    .orderBy(desc(deploymentCredentials.createdAt));
  return { kind: 'ok', value: rows.map(toSummary) };
}

export async function deleteDeploymentCredential(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  credentialId: string,
): Promise<Outcome<null>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const [row] = await db
    .select({ id: deploymentCredentials.id })
    .from(deploymentCredentials)
    .where(and(
      eq(deploymentCredentials.id, credentialId),
      eq(deploymentCredentials.workspaceId, workspaceId),
      isNull(deploymentCredentials.deletedAt),
    ))
    .limit(1);
  if (!row) return { kind: 'missing' };
  await db.update(deploymentCredentials)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(deploymentCredentials.id, credentialId));
  await auditCredential(db, workspaceId, userId, 'deployment.credential.deleted', credentialId, {});
  return { kind: 'ok', value: null };
}

/**
 * Resolve ref names to secret values for the apply seam. Fail-closed:
 * any missing/deleted/cross-workspace reference, unconfigured keyring
 * (SecretsUnavailableError propagates), or unopenable envelope raises
 * CredentialResolutionError naming the affected refs — never values.
 */
export async function resolveDeploymentCredentials(
  db: AgentDb,
  store: SecretStore,
  workspaceId: string,
  refs: Record<string, string>,
): Promise<Record<string, string>> {
  const ids = [...new Set(Object.values(refs))];
  const rows = await db
    .select()
    .from(deploymentCredentials)
    .where(and(
      eq(deploymentCredentials.workspaceId, workspaceId),
      inArray(deploymentCredentials.id, ids),
      isNull(deploymentCredentials.deletedAt),
    ));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const missingNames = Object.entries(refs)
    .filter(([, id]) => !byId.has(id))
    .map(([name]) => name);
  if (missingNames.length > 0) {
    throw new CredentialResolutionError(
      `credential reference(s) unavailable: ${missingNames.join(', ')}`,
    );
  }
  const resolved: Record<string, string> = {};
  for (const [name, id] of Object.entries(refs)) {
    const row = byId.get(id)!;
    try {
      resolved[name] = await store.openWithContext(deploymentCredentialContext(id), row.secretSealed);
    } catch (error) {
      if (error instanceof Error && error.name === 'SecretsUnavailableError') throw error;
      throw new CredentialResolutionError(`credential reference "${name}" could not be opened`);
    }
  }
  return resolved;
}
