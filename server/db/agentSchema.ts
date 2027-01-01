import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import type { AgentManifest } from '../../src/agents/manifest';

export type Role = 'owner' | 'editor' | 'viewer';

export const organizations = pgTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  personalOwnerId: text('personal_owner_id').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    userId: text('user_id').notNull(),
    role: varchar('role', { length: 16 }).$type<Role>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('memberships_workspace_user_unique').on(table.workspaceId, table.userId),
    index('memberships_user_id_idx').on(table.userId),
  ],
);

export const agents = pgTable(
  'agents',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 80 }).notNull(),
    draft: jsonb('draft').$type<AgentManifest>().notNull(),
    revision: integer('revision').notNull().default(1),
    latestVersion: integer('latest_version'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('agents_workspace_updated_at_idx').on(table.workspaceId, table.updatedAt)],
);

export const agentVersions = pgTable(
  'agent_versions',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    manifest: jsonb('manifest').$type<AgentManifest>().notNull(),
    publishedBy: text('published_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('agent_versions_agent_version_unique').on(table.agentId, table.version)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_events_workspace_created_at_idx').on(table.workspaceId, table.createdAt)],
);

export type RunStatus = 'queued' | 'running' | 'waiting_approval' | 'succeeded' | 'failed' | 'cancelled';

export type RunErrorCode =
  | 'missing_value' | 'tool_failed' | 'model_failed' | 'outcome_unknown'
  | 'step_limit' | 'token_limit' | 'approval_expired' | 'approval_mismatch';

export type RunEventType =
  | 'step_started' | 'step_finished' | 'tool_retry'
  | 'approval_requested' | 'approval_decided' | 'run_finished';

export type ToolCallStatus = 'started' | 'succeeded' | 'failed';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';

export const executionRuns = pgTable(
  'execution_runs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    version: integer('version'),
    manifest: jsonb('manifest').$type<AgentManifest>().notNull(),
    mode: text('mode').$type<'simulation'>().notNull().default('simulation'),
    status: text('status').$type<RunStatus>().notNull().default('queued'),
    currentNodeId: text('current_node_id'),
    state: jsonb('state').$type<Record<string, string>>().notNull().default({}),
    steps: integer('steps').notNull().default(0),
    tokensUsed: integer('tokens_used').notNull().default(0),
    errorCode: text('error_code').$type<RunErrorCode>(),
    errorMessage: text('error_message'),
    output: text('output'),
    leaseToken: text('lease_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    // NOT NULL since migration 016 (D4): runtime auto-pins latest or
    // auto-creates a Default v1; legacy rows backfilled by script + SQL.
    profileVersionId: text('profile_version_id').notNull().references(() => agentProfileVersions.id, { onDelete: 'restrict' }),
    manifestDigest: text('manifest_digest').notNull(),
    // Slice B: client-supplied idempotency key for run creation; NULL for
    // unkeyed starts. Server-internal — never serialized into run payloads.
    idempotencyKey: text('idempotency_key'),
    startedBy: text('started_by').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('execution_runs_workspace_status_idx').on(table.workspaceId, table.status),
    index('execution_runs_agent_started_at_idx').on(table.agentId, table.startedAt),
    uniqueIndex('execution_runs_workspace_idempotency_key_idx')
      .on(table.workspaceId, table.idempotencyKey)
      .where(sql`idempotency_key is not null`),
  ],
);

export const runEvents = pgTable(
  'run_events',
  {
    runId: text('run_id').notNull().references(() => executionRuns.id, { onDelete: 'restrict' }),
    seq: integer('seq').notNull(),
    type: text('type').$type<RunEventType>().notNull(),
    nodeId: text('node_id'),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.runId, table.seq] })],
);

export const runToolCalls = pgTable(
  'run_tool_calls',
  {
    idempotencyKey: text('idempotency_key').primaryKey(),
    runId: text('run_id').notNull().references(() => executionRuns.id, { onDelete: 'restrict' }),
    nodeId: text('node_id').notNull(),
    toolId: text('tool_id').notNull(),
    status: text('status').$type<ToolCallStatus>().notNull().default('started'),
    result: text('result'),
    inputHash: text('input_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('run_tool_calls_run_id_idx').on(table.runId)],
);

export const approvals = pgTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull().references(() => executionRuns.id, { onDelete: 'restrict' }),
    nodeId: text('node_id').notNull(),
    inputHash: text('input_hash').notNull(),
    summary: text('summary').notNull(),
    status: text('status').$type<ApprovalStatus>().notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('approvals_run_node_unique').on(table.runId, table.nodeId)],
);

export type ProfilePinPurpose = 'development' | 'release' | 'rollback' | 'recovery';

export interface ProfileGrantSnapshot {
  toolId: string;
  scopes: string[];
}

/** One pinned MCP tool in a profile snapshot (Plan 04 fills these from grants). */
export interface McpPin {
  serverId: string;
  toolId: string;
  schemaHash: string;
}

export interface ProfileConfigSnapshot {
  workerType: string;
  model: { provider: string; modelId: string };
  agentVersion: number;
  grants: ProfileGrantSnapshot[];
  mcpPins: McpPin[];
  skillPins: string[];
}

export const agentProfiles = pgTable(
  'agent_profiles',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 80 }).notNull(),
    description: text('description').notNull().default(''),
    latestVersionId: text('latest_version_id'),
    createdBy: text('created_by').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('agent_profiles_agent_created_at_idx').on(table.agentId, table.createdAt),
    uniqueIndex('agent_profiles_active_name_unique').on(table.agentId, table.name),
  ],
);

export const agentProfileVersions = pgTable(
  'agent_profile_versions',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id').notNull().references(() => agentProfiles.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    workerType: text('worker_type').notNull(),
    modelProvider: text('model_provider').notNull(),
    modelId: text('model_id').notNull(),
    agentVersion: integer('agent_version').notNull(),
    manifest: jsonb('manifest').$type<AgentManifest>().notNull(),
    manifestDigest: text('manifest_digest').notNull(),
    grants: jsonb('grants').$type<ProfileGrantSnapshot[]>().notNull().default([]),
    config: jsonb('config').$type<ProfileConfigSnapshot>().notNull(),
    configSha256: text('config_sha256').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('agent_profile_versions_profile_version_unique').on(table.profileId, table.version),
    index('agent_profile_versions_profile_created_at_idx').on(table.profileId, table.createdAt),
  ],
);

export const profilePins = pgTable(
  'profile_pins',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id').notNull().references(() => agentProfiles.id, { onDelete: 'restrict' }),
    versionId: text('version_id').notNull().references(() => agentProfileVersions.id, { onDelete: 'restrict' }),
    purpose: text('purpose').$type<ProfilePinPurpose>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('profile_pins_profile_purpose_version_unique').on(table.profileId, table.purpose, table.versionId),
    index('profile_pins_profile_purpose_idx').on(table.profileId, table.purpose),
  ],
);

// ---------------------------------------------------------------------------
// Plan 04 connections + MCP gateway (migration 010). Drizzle mirror of
// server/db/010_connections.sql; the SQL file is authoritative (the
// migrate-db script applies .sql files, never drizzle-generated DDL).
// ---------------------------------------------------------------------------

export type ConnectionKind = 'oauth' | 'api_key' | 'mcp';
export type ConnectionStatus = 'pending' | 'connected' | 'disconnected' | 'error';
export type McpTransport = 'http' | 'stdio';
export type McpServerStatus = 'pending' | 'trusted' | 'disabled';
export type McpToolStatus = 'active' | 'quarantined' | 'disabled';

/** Structural mirror of the src/crypto AEAD envelope stored in secret_sealed. */
export interface SealedEnvelope {
  v: number;
  kv: number;
  iv: string;
  ct: string;
  tag: string;
}

export const connections = pgTable(
  'connections',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    kind: text('kind').$type<ConnectionKind>().notNull(),
    provider: text('provider').notNull(),
    label: varchar('label', { length: 80 }).notNull(),
    status: text('status').$type<ConnectionStatus>().notNull().default('pending'),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    secretSealed: jsonb('secret_sealed').$type<SealedEnvelope>(),
    externalAccount: text('external_account'),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('connections_workspace_created_at_idx').on(table.workspaceId, table.createdAt),
    // SQL also has a partial lower(label) unique index (active labels);
    // the drizzle mirror keeps the plain shape, SQL stays authoritative.
    uniqueIndex('connections_active_label_unique').on(table.workspaceId, table.label),
  ],
);

export const oauthStates = pgTable(
  'oauth_states',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id').notNull().references(() => connections.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    userId: text('user_id').notNull(),
    stateHash: text('state_hash').notNull(),
    nonceHash: text('nonce_hash').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    verifierHash: text('verifier_hash').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    verifierSealed: jsonb('verifier_sealed').$type<SealedEnvelope>(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('oauth_states_state_hash_unique').on(table.stateHash),
    index('oauth_states_connection_created_at_idx').on(table.connectionId, table.createdAt),
  ],
);

export const mcpServers = pgTable(
  'mcp_servers',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    connectionId: text('connection_id').references(() => connections.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 80 }).notNull(),
    endpoint: text('endpoint').notNull(),
    transport: text('transport').$type<McpTransport>().notNull().default('http'),
    status: text('status').$type<McpServerStatus>().notNull().default('pending'),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('mcp_servers_workspace_created_at_idx').on(table.workspaceId, table.createdAt)],
);

export const mcpTools = pgTable(
  'mcp_tools',
  {
    id: text('id').primaryKey(),
    serverId: text('server_id').notNull().references(() => mcpServers.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    inputSchema: jsonb('schema').$type<Record<string, unknown>>().notNull(),
    schemaHash: text('schema_hash').notNull(),
    status: text('status').$type<McpToolStatus>().notNull().default('active'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('mcp_tools_server_name_unique').on(table.serverId, table.name),
    index('mcp_tools_workspace_status_idx').on(table.workspaceId, table.status),
  ],
);

export const agentConnectionGrants = pgTable(
  'agent_connection_grants',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    connectionId: text('connection_id').notNull().references(() => connections.id, { onDelete: 'restrict' }),
    toolIds: jsonb('tool_ids').$type<string[]>(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('agent_connection_grants_agent_connection_unique').on(table.agentId, table.connectionId),
    index('agent_connection_grants_agent_created_at_idx').on(table.agentId, table.createdAt),
    index('agent_connection_grants_connection_idx').on(table.connectionId),
  ],
);

// ---------------------------------------------------------------------------
// Plan 05: knowledge sources/chunks, scoped memories, evaluation system.
// Mirror of 011_knowledge_evaluation.sql (SQL is authoritative).
// ---------------------------------------------------------------------------

export type KnowledgeKind = 'text' | 'markdown' | 'html' | 'pdf' | 'docx';
export type KnowledgeStatus = 'pending' | 'ready' | 'failed';
export type EvaluationRunStatus = 'running' | 'completed' | 'failed';
export type EvaluationCaseStatus = 'passed' | 'failed' | 'error';
export type EvaluationVerdict = 'improved' | 'regressed' | 'unchanged';

/** Human review outcome on a comparison (D11); null until reviewed. */
export type EvaluationReviewDecision = 'accepted' | 'rejected' | 'changes_requested';

export const knowledgeSources = pgTable(
  'knowledge_sources',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 80 }).notNull(),
    kind: text('kind').$type<KnowledgeKind>().notNull(),
    status: text('status').$type<KnowledgeStatus>().notNull().default('pending'),
    byteSize: integer('byte_size').notNull().default(0),
    chunkCount: integer('chunk_count').notNull().default(0),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('knowledge_sources_workspace_created_at_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id').notNull().references(() => knowledgeSources.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    chunkIndex: integer('chunk_index').notNull(),
    text: text('text').notNull(),
    charCount: integer('char_count').notNull(),
    contentHash: text('content_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('knowledge_chunks_source_index_unique').on(table.sourceId, table.chunkIndex),
    index('knowledge_chunks_source_index_idx').on(table.sourceId, table.chunkIndex),
  ],
);

export const agentMemories = pgTable(
  'agent_memories',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    key: varchar('key', { length: 120 }).notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('agent_memories_workspace_agent_key_unique').on(table.workspaceId, table.agentId, table.key),
    index('agent_memories_agent_expires_idx').on(table.agentId, table.expiresAt),
  ],
);

// D10 (migration 017): a suite binds datasets under one pass threshold.
export const evaluationSuites = pgTable(
  'evaluation_suites',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 80 }).notNull(),
    description: text('description').notNull().default(''),
    passThreshold: numeric('pass_threshold', { precision: 5, scale: 4 }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('evaluation_suites_agent_created_at_idx').on(table.agentId, table.createdAt),
  ],
);

export const evaluationSuiteDatasets = pgTable(
  'evaluation_suite_datasets',
  {
    suiteId: text('suite_id').notNull().references(() => evaluationSuites.id, { onDelete: 'restrict' }),
    datasetId: text('dataset_id').notNull().references(() => evaluationDatasets.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.suiteId, table.datasetId] }),
    index('evaluation_suite_datasets_dataset_idx').on(table.datasetId),
  ],
);

export type MarketplaceListingStatus = 'draft' | 'pending_review' | 'approved' | 'rejected' | 'withdrawn';
export type MarketplaceCostTier = 'none' | 'model' | 'consequential';

export const marketplaceListings = pgTable(
  'marketplace_listings',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    publisherId: text('publisher_id').notNull(),
    sourceAgentId: text('source_agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    sourceVersion: integer('source_version').notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    description: text('description').notNull().default(''),
    category: varchar('category', { length: 60 }).notNull().default('General'),
    status: varchar('status', { length: 20 }).$type<MarketplaceListingStatus>().notNull().default('draft'),
    costTier: varchar('cost_tier', { length: 20 }).$type<MarketplaceCostTier>().notNull().default('model'),
    usesConsequentialTools: boolean('uses_consequential_tools').notNull().default(false),
    costDisclosure: text('cost_disclosure').notNull().default(''),
    reviewerId: text('reviewer_id'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note').notNull().default(''),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('marketplace_listings_agent_created_at_idx').on(table.sourceAgentId, table.createdAt),
    index('marketplace_listings_workspace_status_idx').on(table.workspaceId, table.status, table.updatedAt),
    uniqueIndex('marketplace_listings_one_live_per_version_idx')
      .on(table.workspaceId, table.sourceAgentId, table.sourceVersion)
      .where(sql`${table.deletedAt} IS NULL`),
  ],
);

export const evaluationDatasets = pgTable(
  'evaluation_datasets',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 80 }).notNull(),
    description: text('description').notNull().default(''),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('evaluation_datasets_agent_created_at_idx').on(table.agentId, table.createdAt),
  ],
);

export const evaluationCases = pgTable(
  'evaluation_cases',
  {
    id: text('id').primaryKey(),
    datasetId: text('dataset_id').notNull().references(() => evaluationDatasets.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 120 }).notNull(),
    input: jsonb('input').$type<Record<string, string>>().notNull(),
    expectations: jsonb('expectations').$type<Record<string, unknown>>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('evaluation_cases_dataset_created_at_idx').on(table.datasetId, table.createdAt),
  ],
);

export const evaluationRuns = pgTable(
  'evaluation_runs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    datasetId: text('dataset_id').notNull().references(() => evaluationDatasets.id, { onDelete: 'restrict' }),
    profileVersionId: text('profile_version_id').notNull().references(() => agentProfileVersions.id, { onDelete: 'restrict' }),
    // D10: suite the run executed under + threshold snapshot at run time.
    suiteId: text('suite_id').references(() => evaluationSuites.id, { onDelete: 'restrict' }),
    threshold: numeric('threshold', { precision: 5, scale: 4 }),
    thresholdMet: boolean('threshold_met'),
    criteriaVersion: text('criteria_version').notNull(),
    status: text('status').$type<EvaluationRunStatus>().notNull().default('running'),
    total: integer('total').notNull().default(0),
    passed: integer('passed').notNull().default(0),
    passRate: numeric('pass_rate', { precision: 5, scale: 4 }),
    startedBy: text('started_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('evaluation_runs_agent_created_at_idx').on(table.agentId, table.createdAt),
  ],
);

export const evaluationCaseResults = pgTable(
  'evaluation_case_results',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull().references(() => evaluationRuns.id, { onDelete: 'restrict' }),
    caseId: text('case_id').notNull().references(() => evaluationCases.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    executionRunId: text('execution_run_id').references(() => executionRuns.id, { onDelete: 'restrict' }),
    status: text('status').$type<EvaluationCaseStatus>().notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('evaluation_case_results_run_idx').on(table.runId),
  ],
);

export const evaluationComparisons = pgTable(
  'evaluation_comparisons',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    datasetId: text('dataset_id').notNull().references(() => evaluationDatasets.id, { onDelete: 'restrict' }),
    baselineProfileVersionId: text('baseline_profile_version_id').notNull().references(() => agentProfileVersions.id, { onDelete: 'restrict' }),
    candidateProfileVersionId: text('candidate_profile_version_id').notNull().references(() => agentProfileVersions.id, { onDelete: 'restrict' }),
    criteriaVersion: text('criteria_version').notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull(),
    verdict: text('verdict').$type<EvaluationVerdict>().notNull(),
    // D10/D11: suite binding + human review workflow (reviewer_id since 011).
    suiteId: text('suite_id').references(() => evaluationSuites.id, { onDelete: 'restrict' }),
    reviewerId: text('reviewer_id'),
    reviewDecision: text('review_decision').$type<EvaluationReviewDecision>(),
    reviewNote: text('review_note').notNull().default(''),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('evaluation_comparisons_dataset_created_at_idx').on(table.datasetId, table.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Plan 08 deployment control plane (migration 012). Drizzle mirror of
// server/db/012_deployments.sql; the SQL file is authoritative (the
// migrate-db script applies .sql files, never drizzle-generated DDL).
// ---------------------------------------------------------------------------

export type DeploymentTargetKind = 'website_widget' | 'rest_webhook' | 'docker';

export type DeploymentJobState =
  | 'planned' | 'applying' | 'verifying' | 'active' | 'failed'
  | 'rolled_back' | 'uninstalled' | 'superseded';

export type DeploymentStepKind = 'preflight' | 'apply' | 'verify' | 'rollback';

export type DeploymentStepState = 'pending' | 'running' | 'succeeded' | 'failed';

export type DeploymentApprovalDecision = 'approved' | 'rejected';

export type DeploymentInstallationState =
  | 'verifying' | 'active' | 'superseded' | 'failed' | 'rolled_back' | 'uninstalled';

export type DeploymentHealthState = 'unknown' | 'healthy' | 'unhealthy';

export const deploymentJobs = pgTable(
  'deployment_jobs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    profileVersionId: text('profile_version_id').references(() => agentProfileVersions.id, { onDelete: 'restrict' }),
    targetKind: text('target_kind').$type<DeploymentTargetKind>().notNull(),
    targetConfig: jsonb('target_config').$type<Record<string, unknown>>().notNull().default({}),
    state: text('state').$type<DeploymentJobState>().notNull().default('planned'),
    idempotencyKey: text('idempotency_key').notNull(),
    planHash: text('plan_hash').notNull(),
    manifestDigest: text('manifest_digest').notNull(),
    adapterVersion: text('adapter_version').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('deployment_jobs_idempotency_unique').on(table.workspaceId, table.idempotencyKey),
    index('deployment_jobs_agent_created_at_idx').on(table.agentId, table.createdAt),
    index('deployment_jobs_workspace_state_idx').on(table.workspaceId, table.state),
  ],
);

export const deploymentSteps = pgTable(
  'deployment_steps',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id').notNull().references(() => deploymentJobs.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    stepOrder: integer('step_order').notNull(),
    kind: text('kind').$type<DeploymentStepKind>().notNull(),
    state: text('state').$type<DeploymentStepState>().notNull().default('pending'),
    attempt: integer('attempt').notNull().default(0),
    externalId: text('external_id'),
    resultDigest: text('result_digest'),
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('deployment_steps_job_order_unique').on(table.jobId, table.stepOrder),
    index('deployment_steps_job_order_idx').on(table.jobId, table.stepOrder),
  ],
);

export const deploymentApprovals = pgTable(
  'deployment_approvals',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id').notNull().references(() => deploymentJobs.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    actorId: text('actor_id').notNull(),
    decision: text('decision').$type<DeploymentApprovalDecision>().notNull(),
    scopeHash: text('scope_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('deployment_approvals_job_created_at_idx').on(table.jobId, table.createdAt),
  ],
);

export const deploymentInstallations = pgTable(
  'deployment_installations',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id').notNull().references(() => deploymentJobs.id, { onDelete: 'restrict' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    targetKind: text('target_kind').$type<DeploymentTargetKind>().notNull(),
    destinationExternalId: text('destination_external_id').notNull(),
    artifact: text('artifact').notNull(),
    artifactDigest: text('artifact_digest').notNull(),
    manifestDigest: text('manifest_digest').notNull(),
    version: integer('version').notNull(),
    state: text('state').$type<DeploymentInstallationState>().notNull().default('verifying'),
    healthState: text('health_state').$type<DeploymentHealthState>().notNull().default('unknown'),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('deployment_installations_job_unique').on(table.jobId),
    index('deployment_installations_agent_target_state_idx')
      .on(table.workspaceId, table.agentId, table.targetKind, table.state),
  ],
);

export const deploymentOutbox = pgTable(
  'deployment_outbox',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    aggregateId: text('aggregate_id').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    // D8 delivery state: backoff scheduling, last failure, dead-letter,
    // and multi-instance claim fields (see migration 019).
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    deadAt: timestamp('dead_at', { withTimezone: true }),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    claimToken: text('claim_token'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('deployment_outbox_aggregate_created_at_idx').on(table.aggregateId, table.createdAt),
    index('deployment_outbox_claim_idx')
      .on(table.nextAttemptAt, table.createdAt)
      .where(sql`${table.publishedAt} IS NULL AND ${table.deadAt} IS NULL`),
  ],
);

export type DeploymentCredentialKind =
  | 'registry_token' | 'webhook_signing_key' | 'api_key' | 'basic_auth' | 'custom';

/**
 * D9 credential material for external deployment applies. Only the
 * sealed AEAD envelope is stored; jobs reference rows by id
 * (credentialRefs in target_config) and resolution happens at apply.
 */
export const deploymentCredentials = pgTable(
  'deployment_credentials',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    label: varchar('label', { length: 80 }).notNull(),
    kind: varchar('kind', { length: 40 }).$type<DeploymentCredentialKind>().notNull(),
    secretSealed: jsonb('secret_sealed').$type<SealedEnvelope>().notNull(),
    createdBy: text('created_by').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('deployment_credentials_workspace_created_at_idx')
      .on(table.workspaceId, table.createdAt)
      .where(sql`${table.deletedAt} IS NULL`),
  ],
);

// ---------------------------------------------------------------------------
// Plan 09 observability (migration 013). Drizzle mirror of
// server/db/013_alert_occurrences.sql; the SQL file is authoritative.
// ---------------------------------------------------------------------------

export type AlertSeverity = 'warning' | 'critical';

export type AlertOccurrenceState = 'firing' | 'acknowledged' | 'resolved';

export const alertOccurrences = pgTable(
  'alert_occurrences',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    agentId: text('agent_id').notNull().references(() => agents.id, { onDelete: 'restrict' }),
    ruleId: text('rule_id').notNull(),
    severity: text('severity').$type<AlertSeverity>().notNull(),
    state: text('state').$type<AlertOccurrenceState>().notNull().default('firing'),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    value: numeric('value').notNull(),
    threshold: numeric('threshold').notNull(),
    acknowledgedBy: text('acknowledged_by'),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('alert_occurrences_agent_created_at_idx').on(table.agentId, table.createdAt),
    index('alert_occurrences_workspace_state_idx').on(table.workspaceId, table.state),
  ],
);

export type AlertNotificationChannel = 'audit' | 'webhook';
export type AlertNotificationEvent = 'firing' | 'resolved';
export type AlertNotificationDeliveryStatus = 'pending' | 'delivered' | 'failed' | 'dead';

/** D13: where alert occurrences are routed (per workspace). */
export const alertNotificationRoutes = pgTable(
  'alert_notification_routes',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    label: varchar('label', { length: 80 }).notNull(),
    channel: text('channel').$type<AlertNotificationChannel>().notNull(),
    destination: text('destination').notNull().default(''),
    minSeverity: text('min_severity').$type<AlertSeverity>().notNull().default('warning'),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: text('created_by').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('alert_notification_routes_workspace_idx').on(table.workspaceId, table.createdAt),
  ],
);

/** D13: one delivery attempt series per (occurrence, route, event). */
export const alertNotificationDeliveries = pgTable(
  'alert_notification_deliveries',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
    occurrenceId: text('occurrence_id').notNull().references(() => alertOccurrences.id, { onDelete: 'restrict' }),
    routeId: text('route_id').notNull().references(() => alertNotificationRoutes.id, { onDelete: 'restrict' }),
    event: text('event').$type<AlertNotificationEvent>().notNull(),
    status: text('status').$type<AlertNotificationDeliveryStatus>().notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('alert_notification_deliveries_due_idx').on(table.nextAttemptAt, table.createdAt),
  ],
);
