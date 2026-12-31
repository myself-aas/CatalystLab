import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { AgentDb } from './db';
import { validateOutboundUrl } from './outboundUrl';
import { canonicalStringify, type McpPinResolver } from './profiles';
import type { Outcome, Role } from './repository';
import { ProviderCallbackError, pkceCodeChallenge, type ProviderAdapter } from './providerAdapters';
import { SecretsUnavailableError, type SecretStore } from './secrets';
import {
  agentConnectionGrants, agents, auditEvents, connections, mcpServers, mcpTools, memberships, oauthStates,
  type ConnectionKind, type ConnectionStatus, type McpPin, type McpServerStatus, type McpToolStatus, type McpTransport,
} from '../db/agentSchema';

export type { ConnectionKind, ConnectionStatus, McpServerStatus, McpToolStatus, McpTransport };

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
  updatedAt: Date;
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
    updatedAt: row.updatedAt,
  };
}

async function auditConnection(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  targetId: string,
  detail: Record<string, unknown>,
  targetType = 'connection',
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType,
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
  secrets?: SecretStore;
  adapter?: ProviderAdapter;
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
  if (deps?.secrets && deps?.adapter && existing.secretSealed && existing.status !== 'disconnected') {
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
  | 'redirect-mismatch' | 'nonce-mismatch' | 'pkce-mismatch' | 'adapter' | 'not-oauth';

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
    throw new OAuthError('not-oauth', 'This connection does not use OAuth.');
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

// ---------------------------------------------------------------------------
// MCP gateway: registration, discovery with canonical schema hashes, drift
// quarantine (ADR decisions 5–6). Grant resolution lives in Task 5.
// ---------------------------------------------------------------------------

export interface McpServerSummary {
  id: string;
  workspaceId: string;
  connectionId: string | null;
  name: string;
  endpoint: string;
  transport: McpTransport;
  status: McpServerStatus;
  createdAt: Date;
}

export interface McpToolSummary {
  id: string;
  serverId: string;
  workspaceId: string;
  name: string;
  description: string;
  schemaHash: string;
  status: McpToolStatus;
  lastSeenAt: Date | null;
}

export interface RegisterMcpServerInput {
  name: string;
  endpoint: string;
  transport?: McpTransport;
  /** Optional backing connection; grants/pins resolve tools through it. */
  connectionId?: string;
}

function toMcpServerSummary(row: typeof mcpServers.$inferSelect): McpServerSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    connectionId: row.connectionId,
    name: row.name,
    endpoint: row.endpoint,
    transport: row.transport,
    status: row.status,
    createdAt: row.createdAt,
  };
}

function toMcpToolSummary(row: typeof mcpTools.$inferSelect): McpToolSummary {
  return {
    id: row.id,
    serverId: row.serverId,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    schemaHash: row.schemaHash,
    status: row.status,
    lastSeenAt: row.lastSeenAt,
  };
}

async function findMcpServerRow(
  db: AgentDb, workspaceId: string, serverId: string,
): Promise<typeof mcpServers.$inferSelect | null> {
  const [row] = await db
    .select()
    .from(mcpServers)
    .where(and(eq(mcpServers.id, serverId), eq(mcpServers.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

async function listMcpToolRows(db: AgentDb, workspaceId: string, serverId: string) {
  return db
    .select()
    .from(mcpTools)
    .where(and(eq(mcpTools.workspaceId, workspaceId), eq(mcpTools.serverId, serverId)))
    .orderBy(asc(mcpTools.name));
}

export async function registerMcpServer(
  db: AgentDb, userId: string, workspaceId: string, input: RegisterMcpServerInput,
): Promise<Outcome<McpServerSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  if (input.connectionId) {
    const backing = await findConnectionRow(db, workspaceId, input.connectionId);
    if (!backing) return { kind: 'missing' };
  }
  const transport = input.transport ?? 'http';
  let endpoint = input.endpoint.trim();
  if (transport === 'http') {
    // Throws OutboundUrlError on any SSRF violation; propagates fail-closed.
    endpoint = validateOutboundUrl(endpoint).href;
  } else if (!endpoint) {
    throw new Error('stdio transport requires a non-empty endpoint command.');
  }
  const [row] = await db.insert(mcpServers).values({
    id: randomUUID(),
    workspaceId,
    connectionId: input.connectionId ?? null,
    name: input.name,
    endpoint,
    transport,
    createdBy: userId,
  }).returning();
  await auditConnection(db, workspaceId, userId, 'mcp.server.registered', row.id, {
    name: row.name,
    transport: row.transport,
    status: row.status,
  }, 'mcp_server');
  return { kind: 'ok', value: toMcpServerSummary(row) };
}

export async function listMcpServers(
  db: AgentDb, userId: string, workspaceId: string,
): Promise<Outcome<McpServerSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.workspaceId, workspaceId))
    .orderBy(desc(mcpServers.createdAt));
  return { kind: 'ok', value: rows.map(toMcpServerSummary) };
}

export async function getMcpServer(
  db: AgentDb, userId: string, workspaceId: string, serverId: string,
): Promise<Outcome<McpServerSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const row = await findMcpServerRow(db, workspaceId, serverId);
  if (!row) return { kind: 'missing' };
  return { kind: 'ok', value: toMcpServerSummary(row) };
}

export async function listMcpTools(
  db: AgentDb, userId: string, workspaceId: string, serverId: string,
): Promise<Outcome<McpToolSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const server = await findMcpServerRow(db, workspaceId, serverId);
  if (!server) return { kind: 'missing' };
  const rows = await listMcpToolRows(db, workspaceId, serverId);
  return { kind: 'ok', value: rows.map(toMcpToolSummary) };
}

export interface DiscoveryResult {
  server: McpServerSummary;
  tools: McpToolSummary[];
}

/**
 * Discovery upserts tools by (server, name). Identical canonical hash is a
 * no-op (lastSeen bump only); a changed hash records the newly discovered
 * schema but quarantines the tool until an editor re-accepts it — drift is
 * never silently absorbed into grants or pins.
 */
export async function discoverMcpServer(
  db: AgentDb,
  adapter: ProviderAdapter,
  userId: string,
  workspaceId: string,
  serverId: string,
): Promise<Outcome<DiscoveryResult>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const server = await findMcpServerRow(db, workspaceId, serverId);
  if (!server) return { kind: 'missing' };
  if (server.status === 'disabled') return { kind: 'conflict' };

  const discovered = await adapter.discover({ endpoint: server.endpoint });
  const now = new Date();
  let quarantinedCount = 0;
  for (const tool of discovered) {
    const schemaHash = sha256Hex(canonicalStringify(tool.inputSchema));
    const [existing] = await db.select().from(mcpTools)
      .where(and(eq(mcpTools.serverId, serverId), eq(mcpTools.name, tool.name)))
      .limit(1);
    if (!existing) {
      await db.insert(mcpTools).values({
        id: randomUUID(),
        serverId,
        workspaceId,
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        schemaHash,
        status: 'active',
        lastSeenAt: now,
      });
    } else if (existing.schemaHash === schemaHash) {
      await db.update(mcpTools)
        .set({ description: tool.description, lastSeenAt: now, updatedAt: now })
        .where(eq(mcpTools.id, existing.id));
    } else {
      await db.update(mcpTools)
        .set({
          description: tool.description,
          inputSchema: tool.inputSchema,
          schemaHash,
          status: 'quarantined',
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(eq(mcpTools.id, existing.id));
      quarantinedCount += 1;
      await auditConnection(db, workspaceId, userId, 'mcp.tool.quarantined', serverId, {
        toolId: existing.id,
        name: tool.name,
        oldSchemaHash: existing.schemaHash,
        newSchemaHash: schemaHash,
      }, 'mcp_server');
    }
  }

  const [updatedServer] = await db.update(mcpServers)
    .set({ status: 'trusted', updatedAt: now })
    .where(eq(mcpServers.id, serverId))
    .returning();
  await auditConnection(db, workspaceId, userId, 'mcp.discovery.completed', serverId, {
    toolCount: discovered.length,
    quarantinedCount,
  }, 'mcp_server');
  const toolRows = await listMcpToolRows(db, workspaceId, serverId);
  return {
    kind: 'ok',
    value: { server: toMcpServerSummary(updatedServer), tools: toolRows.map(toMcpToolSummary) },
  };
}

/**
 * Explicit editor re-accept of a quarantined tool: flips it back to active
 * at the hash recorded during the quarantining discovery. Never automatic.
 */
export async function reacceptMcpTool(
  db: AgentDb, userId: string, workspaceId: string, serverId: string, toolId: string,
): Promise<Outcome<McpToolSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const server = await findMcpServerRow(db, workspaceId, serverId);
  if (!server) return { kind: 'missing' };
  const [tool] = await db.select().from(mcpTools)
    .where(and(
      eq(mcpTools.id, toolId),
      eq(mcpTools.serverId, serverId),
      eq(mcpTools.workspaceId, workspaceId),
    ))
    .limit(1);
  if (!tool) return { kind: 'missing' };
  if (tool.status !== 'quarantined') {
    return { kind: 'ok', value: toMcpToolSummary(tool) };
  }
  const [row] = await db.update(mcpTools)
    .set({ status: 'active', updatedAt: new Date() })
    .where(eq(mcpTools.id, toolId))
    .returning();
  await auditConnection(db, workspaceId, userId, 'mcp.tool.reaccepted', serverId, {
    toolId: row.id,
    name: row.name,
    schemaHash: row.schemaHash,
  }, 'mcp_server');
  return { kind: 'ok', value: toMcpToolSummary(row) };
}

// ---------------------------------------------------------------------------
// Per-agent connection grants (deny by default) + MCP pin resolution.
// ---------------------------------------------------------------------------

export interface GrantSummary {
  id: string;
  agentId: string;
  workspaceId: string;
  connectionId: string;
  toolIds: string[] | null;
  createdAt: Date;
}

export interface CreateGrantInput {
  connectionId: string;
  /** Optional MCP tool allowlist; null/omitted grants every tool the connection exposes. */
  toolIds?: string[] | null;
}

function toGrantSummary(row: typeof agentConnectionGrants.$inferSelect): GrantSummary {
  return {
    id: row.id,
    agentId: row.agentId,
    workspaceId: row.workspaceId,
    connectionId: row.connectionId,
    toolIds: row.toolIds ? [...row.toolIds] : null,
    createdAt: row.createdAt,
  };
}

async function findAgentInWorkspace(db: AgentDb, workspaceId: string, agentId: string) {
  const [row] = await db.select({ id: agents.id }).from(agents)
    .where(and(
      eq(agents.id, agentId),
      eq(agents.workspaceId, workspaceId),
      isNull(agents.archivedAt),
    ))
    .limit(1);
  return row ?? null;
}

export async function createGrant(
  db: AgentDb, userId: string, workspaceId: string, agentId: string, input: CreateGrantInput,
): Promise<Outcome<GrantSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  if (!(await findAgentInWorkspace(db, workspaceId, agentId))) return { kind: 'missing' };
  if (!(await findConnectionRow(db, workspaceId, input.connectionId))) return { kind: 'missing' };
  try {
    const [row] = await db.insert(agentConnectionGrants).values({
      id: randomUUID(),
      agentId,
      workspaceId,
      connectionId: input.connectionId,
      toolIds: input.toolIds ?? null,
      createdBy: userId,
    }).returning();
    await auditConnection(db, workspaceId, userId, 'grant.created', row.id, {
      agentId,
      connectionId: input.connectionId,
    }, 'connection_grant');
    return { kind: 'ok', value: toGrantSummary(row) };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: 'conflict' };
    throw error;
  }
}

export async function listGrants(
  db: AgentDb, userId: string, workspaceId: string, agentId: string,
): Promise<Outcome<GrantSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (!(await findAgentInWorkspace(db, workspaceId, agentId))) return { kind: 'missing' };
  const rows = await db.select().from(agentConnectionGrants)
    .where(and(eq(agentConnectionGrants.workspaceId, workspaceId), eq(agentConnectionGrants.agentId, agentId)))
    .orderBy(desc(agentConnectionGrants.createdAt));
  return { kind: 'ok', value: rows.map(toGrantSummary) };
}

export async function revokeGrant(
  db: AgentDb, userId: string, workspaceId: string, agentId: string, grantId: string,
): Promise<Outcome<GrantSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const [row] = await db.delete(agentConnectionGrants)
    .where(and(
      eq(agentConnectionGrants.id, grantId),
      eq(agentConnectionGrants.agentId, agentId),
      eq(agentConnectionGrants.workspaceId, workspaceId),
    ))
    .returning();
  if (!row) return { kind: 'missing' };
  await auditConnection(db, workspaceId, userId, 'grant.revoked', row.id, {
    agentId,
    connectionId: row.connectionId,
  }, 'connection_grant');
  return { kind: 'ok', value: toGrantSummary(row) };
}

/**
 * Resolves the MCP pins an agent may snapshot right now: tools of trusted
 * servers backed by a *connected* granted connection, restricted to the
 * grant's allowlist when one is set. Disconnected connections and
 * quarantined/disabled tools never resolve (deny by default).
 */
export async function resolveAgentMcpPins(
  db: AgentDb, workspaceId: string, agentId: string,
): Promise<McpPin[]> {
  const grants = await db.select().from(agentConnectionGrants)
    .where(and(eq(agentConnectionGrants.workspaceId, workspaceId), eq(agentConnectionGrants.agentId, agentId)));
  if (grants.length === 0) return [];

  const connectionIds = [...new Set(grants.map((grant) => grant.connectionId))];
  const connectedRows = await db.select({ id: connections.id }).from(connections)
    .where(and(
      eq(connections.workspaceId, workspaceId),
      eq(connections.status, 'connected'),
      inArray(connections.id, connectionIds),
    ));
  const connected = new Set(connectedRows.map((row) => row.id));
  const activeGrants = grants.filter((grant) => connected.has(grant.connectionId));
  if (activeGrants.length === 0) return [];

  const servers = await db.select().from(mcpServers)
    .where(and(
      eq(mcpServers.workspaceId, workspaceId),
      eq(mcpServers.status, 'trusted'),
      inArray(mcpServers.connectionId, [...connected]),
    ));
  if (servers.length === 0) return [];
  const serverConnection = new Map(servers.map((server) => [server.id, server.connectionId]));

  const tools = await db.select().from(mcpTools)
    .where(and(
      eq(mcpTools.workspaceId, workspaceId),
      eq(mcpTools.status, 'active'),
      inArray(mcpTools.serverId, servers.map((server) => server.id)),
    ));
  const pins: McpPin[] = [];
  for (const tool of tools) {
    const connectionId = serverConnection.get(tool.serverId);
    const granted = activeGrants.some((grant) =>
      grant.connectionId === connectionId
      && (grant.toolIds === null || grant.toolIds.includes(tool.id)));
    if (granted) {
      pins.push({ serverId: tool.serverId, toolId: tool.id, schemaHash: tool.schemaHash });
    }
  }
  pins.sort((a, b) => {
    if (a.serverId !== b.serverId) return a.serverId < b.serverId ? -1 : 1;
    return a.toolId < b.toolId ? -1 : a.toolId > b.toolId ? 1 : 0;
  });
  return pins;
}

/** Adapter matching the profiles.ts injection point (routes wire this in). */
export function mcpPinResolver(): McpPinResolver {
  return (db, workspaceId, agentId) => resolveAgentMcpPins(db, workspaceId, agentId);
}
