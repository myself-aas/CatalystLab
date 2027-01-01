import type { AgentManifest } from './manifest';
import type { ManifestIssue } from './checkManifest';
import type { CompileInput, CompileResult } from './compiler';

export type { CompileInput, CompileResult };

/** JSON shapes shared by the agents API and the studio UI. Dates are ISO strings. */
export interface AgentSummary {
  id: string;
  name: string;
  workspaceId: string;
  revision: number;
  latestVersion: number | null;
  updatedAt: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  organizationName: string;
  role: 'owner' | 'editor' | 'viewer';
}

export interface WorkspacesResponse { ok: boolean; workspaces: WorkspaceSummary[] }

/** D14: workspace-wide aggregation + member administration + usage meters. */
export type WorkspaceRoleSummary = 'owner' | 'editor' | 'viewer';

export interface WorkspaceMemberSummary {
  userId: string;
  role: WorkspaceRoleSummary;
  joinedAt: string;
}

export interface WorkspaceMembersResponse { ok: boolean; members: WorkspaceMemberSummary[] }
export interface WorkspaceMemberResponse { ok: boolean; member: WorkspaceMemberSummary }

export interface WorkspaceAgentUsageSummary {
  agentId: string;
  agentName: string;
  runs: number;
  finishedRuns: number;
  failedRuns: number;
  tokens: number;
  toolCalls: number;
  toolFailures: number;
  deployments: number;
  failedDeployments: number;
  evaluationRuns: number;
}

export interface WorkspaceSummaryPayload {
  workspaceId: string;
  generatedAt: string;
  windowHours: number;
  agents: number;
  members: number;
  runs: { started: number; sampled: number; failed: number; errorRate: number };
  tokens: { total: number };
  tools: { calls: number; failed: number; failureRate: number };
  deployments: { jobs: number; failed: number };
  perAgent: WorkspaceAgentUsageSummary[];
}

export interface WorkspaceSummaryResponse { ok: boolean; summary: WorkspaceSummaryPayload }

export interface UsageMetersPayload {
  workspaceId: string;
  generatedAt: string;
  windowDays: number;
  windowStart: string;
  totals: {
    runs: number;
    finishedRuns: number;
    tokens: number;
    toolCalls: number;
    toolFailures: number;
    deployments: number;
    evaluationRuns: number;
  };
  perAgent: WorkspaceAgentUsageSummary[];
}

export interface UsageMetersResponse { ok: boolean; meters: UsageMetersPayload }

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

export interface ProfileGrantSnapshot {
  toolId: string;
  scopes: string[];
}

export interface McpPin {
  serverId: string;
  toolId: string;
  schemaHash: string;
}

/** Immutable execution config captured with a profile version (D1 compare). */
export interface ProfileConfigSnapshot {
  workerType: string;
  model: { provider: string; modelId: string };
  agentVersion: number;
  grants: ProfileGrantSnapshot[];
  mcpPins: McpPin[];
  skillPins: string[];
}

/** Immutable profile snapshot: published agent version + digests + config. */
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
  config: ProfileConfigSnapshot;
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

/** `POST /api/agents/composer/attachment-scan` request body (D5). */
export interface AttachmentScanRequest {
  name: string;
  type?: string;
  /** Base64-encoded file bytes; the server stores nothing. */
  dataBase64: string;
}

export type AttachmentScanStatus = 'clean' | 'rejected';

/** Server-side scan verdict: deterministic validation, not antivirus. */
export interface AttachmentScanResult {
  name: string;
  size: number;
  sha256: string | null;
  status: AttachmentScanStatus;
  issues: string[];
}

/** `POST /api/agents/composer/attachment-scan` response body. */
export interface AttachmentScanResponse {
  ok: boolean;
  scan: AttachmentScanResult;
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
  kind: 'text' | 'markdown' | 'html' | 'pdf' | 'docx';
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
  suiteId: string | null;
  threshold: number | null;
  thresholdMet: boolean | null;
  criteriaVersion: string;
  status: 'running' | 'completed' | 'failed';
  total: number;
  passed: number;
  passRate: number | null;
  mode: 'simulation';
  createdAt: string;
  completedAt: string | null;
}

/** D10: datasets bound under one pass-rate threshold. */
export interface EvaluationSuiteSummary {
  id: string;
  workspaceId: string;
  agentId: string;
  name: string;
  description: string;
  passThreshold: number;
  datasetIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EvaluationSuitesResponse { ok: boolean; suites: EvaluationSuiteSummary[] }
export interface EvaluationSuiteResponse { ok: boolean; suite: EvaluationSuiteSummary }

export interface CreateEvaluationSuiteRequest {
  name: string;
  description?: string;
  passThreshold: number;
  datasetIds: string[];
}

export type UpdateEvaluationSuiteRequest = Partial<CreateEvaluationSuiteRequest>;

/** D11: human review outcome on a comparison. */
export type EvaluationReviewDecision = 'accepted' | 'rejected' | 'changes_requested';

export interface ReviewEvaluationComparisonRequest {
  decision: EvaluationReviewDecision;
  note?: string;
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
  suiteId: string | null;
  threshold: number | null;
  candidateMeetsThreshold: boolean | null;
}

export interface EvaluationComparisonSummary {
  id: string;
  workspaceId: string;
  datasetId: string;
  baselineProfileVersionId: string;
  candidateProfileVersionId: string;
  suiteId: string | null;
  criteriaVersion: string;
  metrics: EvaluationMetricsSummary;
  verdict: 'improved' | 'regressed' | 'unchanged';
  reviewerId: string | null;
  reviewDecision: EvaluationReviewDecision | null;
  reviewNote: string;
  reviewedAt: string | null;
  mode: 'simulation';
  createdAt: string;
}

export interface EvaluationComparisonResponse { ok: boolean; comparison: EvaluationComparisonSummary }

/** D7: persisted marketplace listing pinning a published agent version. */
export type MarketplaceListingStatus = 'draft' | 'pending_review' | 'approved' | 'rejected' | 'withdrawn';
export type MarketplaceCostTier = 'none' | 'model' | 'consequential';

export interface MarketplaceListingSummary {
  id: string;
  workspaceId: string;
  publisherId: string;
  sourceAgentId: string;
  sourceVersion: number;
  title: string;
  description: string;
  category: string;
  status: MarketplaceListingStatus;
  costTier: MarketplaceCostTier;
  usesConsequentialTools: boolean;
  costDisclosure: string;
  reviewerId: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceListingsResponse { ok: boolean; listings: MarketplaceListingSummary[] }
export interface MarketplaceListingResponse { ok: boolean; listing: MarketplaceListingSummary }

export interface CreateMarketplaceListingRequest {
  version?: number;
  title: string;
  description?: string;
  category?: string;
}

export interface UpdateMarketplaceListingRequest {
  title?: string;
  description?: string;
  category?: string;
  version?: number;
}

export interface ReviewMarketplaceListingRequest {
  decision: 'approved' | 'rejected';
  note?: string;
}

/** D9: sealed deployment credential metadata (never carries the secret). */
export type DeploymentCredentialKind =
  | 'registry_token' | 'webhook_signing_key' | 'api_key' | 'basic_auth' | 'custom';

export interface DeploymentCredentialSummary {
  id: string;
  workspaceId: string;
  label: string;
  kind: DeploymentCredentialKind;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentCredentialsResponse { ok: boolean; credentials: DeploymentCredentialSummary[] }
export interface DeploymentCredentialResponse { ok: boolean; credential: DeploymentCredentialSummary }

export interface CreateDeploymentCredentialRequest {
  label: string;
  kind: DeploymentCredentialKind;
  secret: string;
}

// ---------------------------------------------------------------------------
// Plan 08 deployment control plane (WS-09 mock core). Mirror of the
// migration-012 ledger; adapters are deterministic simulations, so every
// artifact is a descriptor/snippet, never a live install.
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

export interface DeploymentJobSummary {
  id: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentStepSummary {
  id: string;
  jobId: string;
  stepOrder: number;
  kind: DeploymentStepKind;
  state: DeploymentStepState;
  attempt: number;
  externalId: string | null;
  resultDigest: string | null;
  detail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentApprovalSummary {
  id: string;
  jobId: string;
  actorId: string;
  decision: DeploymentApprovalDecision;
  scopeHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface DeploymentInstallationSummary {
  id: string;
  jobId: string;
  agentId: string;
  targetKind: DeploymentTargetKind;
  destinationExternalId: string;
  artifact: string;
  artifactDigest: string;
  manifestDigest: string;
  version: number;
  state: DeploymentInstallationState;
  healthState: DeploymentHealthState;
  lastVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentListItem {
  job: DeploymentJobSummary;
  installation: DeploymentInstallationSummary | null;
}

export interface DeploymentDetailPayload {
  job: DeploymentJobSummary;
  steps: DeploymentStepSummary[];
  approvals: DeploymentApprovalSummary[];
  installation: DeploymentInstallationSummary | null;
}

export interface DeploymentReconcileReport {
  jobId: string;
  installationId: string | null;
  jobState: DeploymentJobState;
  installationState: DeploymentInstallationState | null;
  inSync: boolean;
  drift: string[];
}

export interface DeploymentResponse { ok: boolean; deployment: DeploymentJobSummary }

export interface DeploymentListResponse { ok: boolean; deployments: DeploymentListItem[] }

export interface DeploymentCenterItem extends DeploymentListItem {
  agentId: string;
  agentName: string;
}

export interface DeploymentCenterResponse { ok: boolean; deployments: DeploymentCenterItem[] }

export interface DeploymentDetailResponse { ok: boolean; deployment: DeploymentDetailPayload }

export interface DeploymentApprovalResponse { ok: boolean; approval: DeploymentApprovalSummary }

export interface DeploymentReconcileResponse { ok: boolean; reconcile: DeploymentReconcileReport }

// ---------------------------------------------------------------------------
// Plan 09 observability (WS-10 mock core): metrics, alerts, audit, traces,
// retention, export, erasure. Mirrors server/agents/observability.ts views.
// ---------------------------------------------------------------------------

export interface AgentMetricsSummary {
  generatedAt: string;
  windowHours: number;
  runs: {
    started: number;
    sampled: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    errorRate: number;
    byStatus: Record<string, number>;
  };
  durationMs: { sampledFinished: number; p50: number | null; p95: number | null };
  tools: { calls: number; failed: number; failureRate: number };
  tokens: { total: number; perFinishedRun: number | null };
  saturation: {
    queued: number;
    running: number;
    waitingApproval: number;
    stuck: number;
    queuedStale: number;
    oldestApprovalWaitMs: number | null;
  };
  deployments: { jobs: number; byState: Record<string, number>; failed: number; successRate: number | null };
  evaluations: { runs: number; completed: number; latestPassRate: number | null };
}

export interface MetricsResponse { ok: boolean; metrics: AgentMetricsSummary }

export type AlertSeveritySummary = 'warning' | 'critical';
export type AlertStateSummary = 'firing' | 'acknowledged' | 'resolved';

export interface AlertOccurrenceSummary {
  id: string;
  ruleId: string;
  severity: AlertSeveritySummary;
  state: AlertStateSummary;
  value: number;
  threshold: number;
  evidence: Record<string, unknown>;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AlertsResponse { ok: boolean; alerts: AlertOccurrenceSummary[] }

export interface AlertRuleSummary {
  ruleId: string;
  severity: AlertSeveritySummary;
  firing: boolean;
  value: number;
  threshold: number;
}

export interface AlertEvaluationPayload {
  evaluatedAt: string;
  rules: AlertRuleSummary[];
  created: AlertOccurrenceSummary[];
  resolved: AlertOccurrenceSummary[];
}

export interface AlertEvaluationResponse { ok: boolean; evaluation: AlertEvaluationPayload }

export interface AlertResponse { ok: boolean; alert: AlertOccurrenceSummary }

/** D13: alert notification route (where occurrences are delivered). */
export type AlertNotificationChannelSummary = 'audit' | 'webhook';

export interface AlertNotificationRouteSummary {
  id: string;
  workspaceId: string;
  label: string;
  channel: AlertNotificationChannelSummary;
  destination: string;
  minSeverity: AlertSeveritySummary;
  enabled: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlertNotificationRoutesResponse { ok: boolean; routes: AlertNotificationRouteSummary[] }
export interface AlertNotificationRouteResponse { ok: boolean; route: AlertNotificationRouteSummary }

export interface CreateAlertNotificationRouteRequest {
  label: string;
  channel: AlertNotificationChannelSummary;
  destination?: string;
  minSeverity?: AlertSeveritySummary;
  enabled?: boolean;
}

export interface AgentAuditEventSummary {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  actorId: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface AuditResponse { ok: boolean; audit: AgentAuditEventSummary[] }

export interface OtlpAttributeSummary {
  key: string;
  value: { stringValue?: string; intValue?: string; boolValue?: boolean };
}

export interface OtlpSpanSummary {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: OtlpAttributeSummary[];
  status: { code: number; message?: string };
}

export interface RunTracePayload {
  resourceSpans: Array<{
    resource: { attributes: OtlpAttributeSummary[] };
    scopeSpans: Array<{ scope: { name: string; version: string }; spans: OtlpSpanSummary[] }>;
  }>;
  run: {
    id: string;
    agentId: string;
    status: string;
    mode: string;
    startedAt: string;
    finishedAt: string | null;
  };
}

export interface TraceResponse { ok: boolean; trace: RunTracePayload }

export interface RetentionPurgeSummary {
  cutoff: string;
  runEvents: number;
  runToolCalls: number;
  approvals: number;
}

export interface RetentionResponse { ok: boolean; retention: RetentionPurgeSummary }

export interface AgentExportSummary {
  exportedAt: string;
  agent: {
    id: string;
    name: string;
    workspaceId: string;
    revision: number;
    latestVersion: number | null;
    draft: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
  };
  versions: Array<{ version: number; publishedBy: string; createdAt: string; manifestDigest: string }>;
  runs: Array<{
    id: string; status: string; mode: string; version: number | null;
    steps: number; tokensUsed: number; errorCode: string | null;
    manifestDigest: string | null; profileVersionId: string | null;
    startedAt: string; finishedAt: string | null;
  }>;
  deployments: {
    jobs: Array<{ id: string; version: number; targetKind: string; state: string; planHash: string; manifestDigest: string; createdAt: string }>;
    installations: Array<{ id: string; jobId: string; targetKind: string; state: string; destinationExternalId: string; createdAt: string }>;
  };
  evaluations: Array<{ id: string; status: string; total: number; passed: number; passRate: number | null; criteriaVersion: string; completedAt: string | null }>;
  audit: AgentAuditEventSummary[];
}

export interface ExportResponse { ok: boolean; bundle: AgentExportSummary }

export interface ErasureSummary { archived: boolean; counts: Record<string, number> }

export interface ErasureResponse { ok: boolean; erasure: ErasureSummary }
