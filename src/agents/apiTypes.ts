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

// Plan 05: knowledge, scoped memory, and evaluation summaries (URL-shaped;
// dates serialized, metrics always computed server-side from stored runs).

export interface KnowledgeSourceSummary {
  id: string;
  workspaceId: string;
  name: string;
  kind: 'text' | 'markdown' | 'html';
  status: 'pending' | 'ready' | 'failed';
  byteSize: number;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeSourcesResponse { ok: boolean; sources: KnowledgeSourceSummary[] }
export interface KnowledgeSourceResponse { ok: boolean; source: KnowledgeSourceSummary }

export interface MemorySummary {
  id: string;
  workspaceId: string;
  agentId: string;
  key: string;
  value: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoriesResponse { ok: boolean; memories: MemorySummary[] }
export interface MemoryResponse { ok: boolean; memory: MemorySummary }

export interface EvaluationDatasetSummary {
  id: string;
  workspaceId: string;
  agentId: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvaluationDatasetsResponse { ok: boolean; datasets: EvaluationDatasetSummary[] }
export interface EvaluationDatasetResponse { ok: boolean; dataset: EvaluationDatasetSummary }

export interface EvaluationCaseSummary {
  id: string;
  datasetId: string;
  workspaceId: string;
  name: string;
  input: Record<string, string>;
  expectations: Record<string, unknown>;
  createdAt: string;
}

export interface EvaluationCasesResponse { ok: boolean; cases: EvaluationCaseSummary[] }
export interface EvaluationCaseResponse { ok: boolean; case: EvaluationCaseSummary }

export interface EvaluationRunSummary {
  id: string;
  workspaceId: string;
  agentId: string;
  datasetId: string;
  profileVersionId: string;
  criteriaVersion: string;
  status: 'running' | 'completed' | 'failed';
  total: number;
  passed: number;
  passRate: number | null;
  mode: 'simulation';
  createdAt: string;
  completedAt: string | null;
}

export interface EvaluationRunResponse { ok: boolean; run: EvaluationRunSummary }

export interface EvaluationCaseResultSummary {
  id: string;
  runId: string;
  caseId: string;
  executionRunId: string | null;
  status: 'passed' | 'failed' | 'error';
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface EvaluationResultsResponse { ok: boolean; results: EvaluationCaseResultSummary[] }

export interface EvaluationMetricsSummary {
  baselinePassRate: number | null;
  candidatePassRate: number | null;
  delta: number;
  total: number;
  improvedCaseIds: string[];
  regressedCaseIds: string[];
  unchangedCaseIds: string[];
  baselineRunId: string;
  candidateRunId: string;
}

export interface EvaluationComparisonSummary {
  id: string;
  workspaceId: string;
  datasetId: string;
  baselineProfileVersionId: string;
  candidateProfileVersionId: string;
  criteriaVersion: string;
  metrics: EvaluationMetricsSummary;
  verdict: 'improved' | 'regressed' | 'unchanged';
  mode: 'simulation';
  createdAt: string;
}

export interface EvaluationComparisonResponse { ok: boolean; comparison: EvaluationComparisonSummary }
