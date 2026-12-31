import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { AgentDb } from './db';
import type { Outcome, Role } from './repository';
import type { SecretStore } from './secrets';
import {
  auditEvents, connections, memberships, type ConnectionKind, type ConnectionStatus,
} from '../db/agentSchema';

export type { ConnectionKind, ConnectionStatus };

/**
 * API-safe view of a connection row. Never carries secret material:
 * `hasSecret` is the only signal that a sealed envelope exists.
 */
export interface ConnectionSummary {
  id: string;
  workspaceId: string;
  kind: ConnectionKind;
  provider: string;
  label: string;
  status: ConnectionStatus;
  scopes: string[];
  hasSecret: boolean;
  externalAccount: string | null;
  createdAt: Date;
}

export interface CreateConnectionInput {
  kind: ConnectionKind;
  provider: string;
  label: string;
  scopes?: string[];
  /** Plaintext credential to seal at rest; sealed before insert, never stored raw. */
  secret?: string;
  externalAccount?: string;
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { cause?: { code?: string }; code?: string })?.cause?.code
    ?? (error as { code?: string })?.code;
  return code === '23505' || /unique|duplicate/i.test(error instanceof Error ? error.message : '');
}

async function findWorkspaceRole(db: AgentDb, userId: string, workspaceId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

function toConnectionSummary(row: typeof connections.$inferSelect): ConnectionSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    kind: row.kind,
    provider: row.provider,
    label: row.label,
    status: row.status,
    scopes: [...row.scopes],
    hasSecret: row.secretSealed !== null,
    externalAccount: row.externalAccount,
    createdAt: row.createdAt,
  };
}

async function auditConnection(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  targetId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType: 'connection',
    targetId,
    detail,
  });
}

async function findConnectionRow(
  db: AgentDb, workspaceId: string, connectionId: string,
): Promise<typeof connections.$inferSelect | null> {
  const [row] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.id, connectionId), eq(connections.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export async function createConnection(
  db: AgentDb,
  secrets: SecretStore,
  userId: string,
  workspaceId: string,
  input: CreateConnectionInput,
): Promise<Outcome<ConnectionSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const id = randomUUID();
  // Seal before insert: a missing keyring throws here and nothing is stored.
  const secretSealed = input.secret !== undefined
    ? await secrets.sealConnectionSecret(id, input.secret)
    : null;
  try {
    const [row] = await db.insert(connections).values({
      id,
      workspaceId,
      kind: input.kind,
      provider: input.provider,
      label: input.label,
      scopes: input.scopes ?? [],
      secretSealed,
      externalAccount: input.externalAccount ?? null,
      createdBy: userId,
    }).returning();
    await auditConnection(db, workspaceId, userId, 'connection.created', row.id, {
      kind: row.kind,
      provider: row.provider,
      status: row.status,
      hasSecret: row.secretSealed !== null,
    });
    return { kind: 'ok', value: toConnectionSummary(row) };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: 'conflict' };
    throw error;
  }
}

export async function listConnections(
  db: AgentDb, userId: string, workspaceId: string,
): Promise<Outcome<ConnectionSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db
    .select()
    .from(connections)
    .where(eq(connections.workspaceId, workspaceId))
    .orderBy(desc(connections.createdAt));
  return { kind: 'ok', value: rows.map(toConnectionSummary) };
}

export async function getConnection(
  db: AgentDb, userId: string, workspaceId: string, connectionId: string,
): Promise<Outcome<ConnectionSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const row = await findConnectionRow(db, workspaceId, connectionId);
  if (!row) return { kind: 'missing' };
  return { kind: 'ok', value: toConnectionSummary(row) };
}

/**
 * Disconnect cascade (ADR decision 7): status flips, the sealed secret
 * is wiped, grants to the connection resolve as suspended from here on.
 * Historical profile pins are immutable records and are never rewritten.
 */
export async function disconnectConnection(
  db: AgentDb, userId: string, workspaceId: string, connectionId: string,
): Promise<Outcome<ConnectionSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const [row] = await db.update(connections)
    .set({ status: 'disconnected', secretSealed: null, updatedAt: new Date() })
    .where(and(eq(connections.id, connectionId), eq(connections.workspaceId, workspaceId)))
    .returning();
  if (!row) return { kind: 'missing' };
  await auditConnection(db, workspaceId, userId, 'connection.disconnected', row.id, {
    status: row.status,
  });
  return { kind: 'ok', value: toConnectionSummary(row) };
}
