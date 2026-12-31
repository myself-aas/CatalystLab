import type { AgentManifest } from './manifest';
import type { ManifestIssue } from './checkManifest';
import type { CompileInput, CompileResult } from './compiler';

export type { CompileInput, CompileResult };

/** JSON shapes shared by the agents API and the studio UI. Dates are ISO strings. */
export interface AgentSummary {
  id: string;
  name: string;
  revision: number;
  latestVersion: number | null;
  updatedAt: string;
}

export interface AgentDetail extends AgentSummary {
  manifest: AgentManifest;
  role: 'owner' | 'editor' | 'viewer';
  issues: ManifestIssue[];
}

export interface AgentVersionSummary {
  version: number;
  manifest: AgentManifest;
  publishedAt: string;
}

export type ProfilePinPurpose = 'development' | 'release' | 'rollback' | 'recovery';

/** Mutable profile identity (master annex A3); versions are immutable. */
export interface AgentProfileSummary {
  id: string;
  agentId: string;
  name: string;
  description: string;
  latestVersionId: string | null;
  createdAt: string;
}

/** Immutable profile snapshot: published agent version + digests. */
export interface ProfileVersionSummary {
  id: string;
  profileId: string;
  version: number;
  workerType: string;
  modelProvider: string;
  modelId: string;
  agentVersion: number;
  manifestDigest: string;
  configSha256: string;
  createdAt: string;
}

export interface ProfilePinSummary {
  id: string;
  profileId: string;
  versionId: string;
  purpose: ProfilePinPurpose;
  createdAt: string;
}

export interface CreateProfileRequest {
  name: string;
  description: string;
}

export type RenameProfileRequest = CreateProfileRequest;

export interface CreatePinRequest {
  versionId: string;
  purpose: ProfilePinPurpose;
}

export interface ProfileResponse {
  ok: boolean;
  profile: AgentProfileSummary;
}

export interface ProfileListResponse {
  ok: boolean;
  profiles: AgentProfileSummary[];
}

export interface ProfileVersionResponse {
  ok: boolean;
  profileVersion: ProfileVersionSummary;
}

export interface ProfileVersionsResponse {
  ok: boolean;
  versions: ProfileVersionSummary[];
}

export interface PinResponse {
  ok: boolean;
  pin: ProfilePinSummary;
}

export interface PinsResponse {
  ok: boolean;
  pins: ProfilePinSummary[];
}

export type RunStatus = 'queued' | 'running' | 'waiting_approval' | 'succeeded' | 'failed' | 'cancelled';

export type RunErrorCode =
  | 'missing_value' | 'tool_failed' | 'model_failed' | 'outcome_unknown'
  | 'step_limit' | 'token_limit' | 'approval_expired' | 'approval_mismatch';

export type RunEventType =
  | 'step_started' | 'step_finished' | 'tool_retry'
  | 'approval_requested' | 'approval_decided' | 'run_finished';

export interface RunApprovalSummary {
  id: string;
  nodeId: string;
  summary: string;
  expiresAt: string;
}

export interface RunDetail {
  id: string;
  agentId: string;
  version: number | null;
  profileVersionId: string | null;
  manifestDigest: string | null;
  mode: 'simulation';
  status: RunStatus;
  errorCode: RunErrorCode | null;
  errorMessage: string | null;
  output: string | null;
  startedAt: string;
  finishedAt: string | null;
  events: { seq: number; type: RunEventType; nodeId: string | null; detail: Record<string, unknown>; at: string }[];
  approval: RunApprovalSummary | null;
}

/** A run without its event log (the list endpoint returns the latest 20). */
export type RunSummary = Omit<RunDetail, 'events'>;

/** `GET /api/agents/capabilities`: simulation mode plus the prompt compiler. */
export interface CapabilitiesResponse {
  ok: boolean;
  mode: 'simulation';
  compiler: 'deterministic';
}

/** `POST /api/agents/compile` request body (mirrors `CompileInput`). */
export interface CompileRequest {
  prompt: string;
  base?: AgentManifest;
  answers?: Record<string, string>;
  selectionNodeId?: string;
}

/** `POST /api/agents/compile` response body. */
export interface CompileResponse {
  ok: boolean;
  result: CompileResult;
}

// ---------------------------------------------------------------------------
// Plan 04: connections, MCP servers and per-agent grants. Wire shapes only —
// secrets never leave the server (`hasSecret` is the strongest signal sent).
// ---------------------------------------------------------------------------

export type ConnectionKind = 'oauth' | 'api_key' | 'mcp';
export type ConnectionStatus = 'pending' | 'connected' | 'disconnected' | 'error';

export interface ConnectionSummary {
  id: string;
  kind: ConnectionKind;
  provider: string;
  label: string;
  status: ConnectionStatus;
  scopes: string[];
  externalAccount: string | null;
  hasSecret: boolean;
  createdAt: string;
}

export interface ConnectionsResponse { ok: boolean; connections: ConnectionSummary[] }
export interface ConnectionResponse { ok: boolean; connection: ConnectionSummary }
export interface OAuthBeginResponse { ok: boolean; authorizeUrl: string }
export interface OAuthCallbackErrorResponse { ok: boolean; error: string; code: string }

export type McpTransport = 'http' | 'stdio';
export type McpServerStatus = 'pending' | 'trusted' | 'disabled';
export type McpToolStatus = 'active' | 'quarantined' | 'disabled';

export interface McpServerUrlSummary {
  id: string;
  name: string;
  endpoint: string;
  transport: McpTransport;
  status: McpServerStatus;
  createdAt: string;
}

export interface McpToolUrlSummary {
  id: string;
  serverId: string;
  name: string;
  description: string;
  schemaHash: string;
  status: McpToolStatus;
}

export interface McpServersResponse { ok: boolean; servers: McpServerUrlSummary[] }
export interface McpServerResponse { ok: boolean; server: McpServerUrlSummary }
export interface McpDiscoveryResponse {
  ok: boolean;
  server: McpServerUrlSummary;
  tools: McpToolUrlSummary[];
  quarantined: number;
}
export interface McpToolResponse { ok: boolean; tool: McpToolUrlSummary }

export interface GrantSummary {
  id: string;
  agentId: string;
  connectionId: string;
  toolIds: string[] | null;
  createdAt: string;
}

export interface GrantsResponse { ok: boolean; grants: GrantSummary[] }
export interface GrantResponse { ok: boolean; grant: GrantSummary }
export interface McpToolsResponse { ok: boolean; tools: McpToolUrlSummary[] }
