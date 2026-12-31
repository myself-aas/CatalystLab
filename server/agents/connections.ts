import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AgentDb } from './db';
import type { Outcome, Role } from './repository';
import { ProviderCallbackError, pkceCodeChallenge, type ProviderAdapter } from './providerAdapters';
import { SecretsUnavailableError, type SecretStore } from './secrets';
import {
  auditEvents, connections, memberships, oauthStates, type ConnectionKind, type ConnectionStatus,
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

export interface DisconnectDeps {
  secrets: SecretStore;
  adapter: ProviderAdapter;
}

/**
 * Disconnect cascade (ADR decision 7): status flips, the sealed secret
 * is wiped, grants to the connection resolve as suspended from here on.
 * Historical profile pins are immutable records and are never rewritten.
 * With deps supplied, the stored access token is revoked via the adapter
 * exactly once before the wipe (best-effort: local wipe proceeds even if
 * the provider call cannot complete — the token is unusable from here).
 */
export async function disconnectConnection(
  db: AgentDb, userId: string, workspaceId: string, connectionId: string,
  deps?: DisconnectDeps,
): Promise<Outcome<ConnectionSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const existing = await findConnectionRow(db, workspaceId, connectionId);
  if (!existing) return { kind: 'missing' };
  if (deps && existing.secretSealed && existing.status !== 'disconnected') {
    try {
      const payload = JSON.parse(
        await deps.secrets.openConnectionSecret(connectionId, existing.secretSealed),
      ) as { accessToken?: string };
      if (payload.accessToken) await deps.adapter.revoke({ accessToken: payload.accessToken });
    } catch {
      // Best-effort revoke: the local sealed copy is wiped below regardless.
    }
  }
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

// ---------------------------------------------------------------------------
// OAuth begin/callback (PKCE S256, single-use hashed states) — ADR decision 4.
// ---------------------------------------------------------------------------

export type OAuthErrorCode =
  | 'invalid-state' | 'expired-state' | 'replayed-state'
  | 'redirect-mismatch' | 'nonce-mismatch' | 'pkce-mismatch' | 'adapter';

export class OAuthError extends Error {
  readonly code: OAuthErrorCode;
  constructor(code: OAuthErrorCode, message: string) {
    super(message);
    this.name = 'OAuthError';
    this.code = code;
  }
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export async function beginOAuthConnect(
  db: AgentDb,
  secrets: SecretStore,
  adapter: ProviderAdapter,
  userId: string,
  workspaceId: string,
  connectionId: string,
  redirectUri: string,
): Promise<Outcome<{ authorizeUrl: string }>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const connection = await findConnectionRow(db, workspaceId, connectionId);
  if (!connection) return { kind: 'missing' };
  if (connection.kind !== 'oauth') {
    throw new Error(`Connection ${connectionId} is not an OAuth connection.`);
  }
  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const codeChallenge = pkceCodeChallenge(verifier);
  const stateId = randomUUID();
  // Seal before insert: without a keyring this throws and no state row exists.
  const verifierSealed = await secrets.sealOAuthVerifier(stateId, verifier);
  await db.insert(oauthStates).values({
    id: stateId,
    connectionId,
    workspaceId,
    userId,
    stateHash: sha256Hex(state),
    nonceHash: sha256Hex(nonce),
    codeChallenge,
    verifierHash: sha256Hex(verifier),
    verifierSealed,
    redirectUri,
    expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
  });
  const { authorizeUrl } = adapter.beginAuthorization({
    connectionId,
    state,
    nonce,
    codeChallenge,
    redirectUri,
    scopes: connection.scopes,
  });
  return { kind: 'ok', value: { authorizeUrl } };
}

export interface CompleteOAuthInput {
  code: string;
  state: string;
  redirectUri: string;
}

export async function completeOAuthCallback(
  db: AgentDb,
  secrets: SecretStore,
  adapter: ProviderAdapter,
  userId: string,
  workspaceId: string,
  connectionId: string,
  input: CompleteOAuthInput,
): Promise<Outcome<ConnectionSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const connection = await findConnectionRow(db, workspaceId, connectionId);
  if (!connection) return { kind: 'missing' };

  const [stateRow] = await db.select().from(oauthStates)
    .where(and(
      eq(oauthStates.stateHash, sha256Hex(input.state)),
      eq(oauthStates.connectionId, connectionId),
      eq(oauthStates.workspaceId, workspaceId),
    ))
    .limit(1);
  if (!stateRow) throw new OAuthError('invalid-state', 'OAuth callback state is not recognized.');
  if (stateRow.consumedAt) throw new OAuthError('replayed-state', 'OAuth callback state was already used.');
  if (stateRow.expiresAt.getTime() <= Date.now()) {
    throw new OAuthError('expired-state', 'OAuth callback state has expired.');
  }
  if (input.redirectUri !== stateRow.redirectUri) {
    throw new OAuthError('redirect-mismatch', 'OAuth redirect URI does not match the registered value.');
  }
  // Single-use CAS: burn the state before any adapter exchange so a
  // callback attempt can never be replayed, whatever happens next.
  const [consumed] = await db.update(oauthStates)
    .set({ consumedAt: new Date() })
    .where(and(eq(oauthStates.id, stateRow.id), isNull(oauthStates.consumedAt)))
    .returning({ id: oauthStates.id });
  if (!consumed) throw new OAuthError('replayed-state', 'OAuth callback state was already used.');

  if (!stateRow.verifierSealed) {
    throw new OAuthError('pkce-mismatch', 'OAuth verifier is unavailable.');
  }
  let verifier: string;
  try {
    verifier = await secrets.openOAuthVerifier(stateRow.id, stateRow.verifierSealed);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) throw error;
    throw new OAuthError('pkce-mismatch', 'OAuth verifier could not be verified.');
  }

  let tokens;
  try {
    tokens = await adapter.completeCallback({
      code: input.code,
      state: input.state,
      codeVerifier: verifier,
      redirectUri: input.redirectUri,
    });
  } catch (error) {
    if (error instanceof ProviderCallbackError) {
      throw new OAuthError('adapter', 'Provider rejected the authorization callback.');
    }
    throw error;
  }
  if (!tokens.nonceEcho || sha256Hex(tokens.nonceEcho) !== stateRow.nonceHash) {
    throw new OAuthError('nonce-mismatch', 'OAuth nonce did not match the minted value.');
  }

  const tokenPayload = JSON.stringify({
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken ?? null,
    tokenType: 'Bearer',
    expiresAt: new Date(Date.now() + tokens.expiresInSeconds * 1000).toISOString(),
    scopes: tokens.scopes,
  });
  const secretSealed = await secrets.sealConnectionSecret(connectionId, tokenPayload);
  const [updated] = await db.update(connections)
    .set({
      status: 'connected',
      secretSealed,
      externalAccount: tokens.subject ?? null,
      scopes: tokens.scopes,
      updatedAt: new Date(),
    })
    .where(and(eq(connections.id, connectionId), eq(connections.workspaceId, workspaceId)))
    .returning();
  await auditConnection(db, workspaceId, userId, 'connection.connected', connectionId, {
    status: 'connected',
    provider: updated.provider,
  });
  return { kind: 'ok', value: toConnectionSummary(updated) };
}
