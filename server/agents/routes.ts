import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireVerifiedOwner, workspaceGuards, type ResolveUser } from '../core/requestGuards';
import { getDb as workspaceGetDb } from '../db';
import { logger } from '../core/logger';
import { checkManifest } from '../../src/agents/checkManifest';
import { deterministicCompiler, type AgentCompiler } from '../../src/agents/compiler';
import { encodeSseFrame } from '../../src/agents/streaming';
import { streamingCompiler as defaultStreamingCompiler, type StreamingCompiler } from './streamingCompiler';
import { parseManifest, type AgentManifest, type AgentNode } from '../../src/agents/manifest';
import { AGENT_TEMPLATES } from '../../src/agents/templates';
import type {
  AgentDetail, AgentSummary, AgentVersionSummary, EvaluationCaseResponse,
  EvaluationCasesResponse, EvaluationComparisonResponse, EvaluationDatasetResponse,
  EvaluationDatasetsResponse, EvaluationRunResponse, EvaluationResultsResponse,
  EvaluationSuiteResponse, EvaluationSuitesResponse,
  MarketplaceListingResponse, MarketplaceListingsResponse,
  KnowledgeSourceResponse, KnowledgeSourcesResponse, MemoriesResponse, MemoryResponse,
  RunDetail, RunSummary,
  DeploymentApprovalResponse, DeploymentApprovalSummary, DeploymentDetailPayload,
  DeploymentDetailResponse, DeploymentInstallationSummary, DeploymentJobSummary,
  DeploymentCenterResponse, DeploymentListItem, DeploymentListResponse, DeploymentReconcileReport,
  DeploymentReconcileResponse, DeploymentResponse, DeploymentStepSummary,
  DeploymentTargetKind, DeploymentCredentialResponse, DeploymentCredentialsResponse,
  AlertEvaluationResponse, AlertNotificationRouteResponse, AlertNotificationRoutesResponse,
  AlertResponse, AlertsResponse, AuditResponse,
  ErasureResponse, ExportResponse, MetricsResponse, RetentionResponse,
  TraceResponse, UsageMetersResponse, WorkspaceMemberResponse, WorkspaceMembersResponse,
  WorkspaceSummaryResponse, WorkspacesResponse,
  AttachmentScanResponse,
} from '../../src/agents/apiTypes';
import { scanAttachment } from './attachmentScan';
import {
  archiveAgent, createAgent, getAgent, listAgents, listUserWorkspaces, listVersions, publishAgent,
  restoreVersion, saveDraft, type AgentRow, type Outcome,
} from './repository';
import { stubModel } from './models';
import { mockTools } from './tools';
import { advanceRun, cancelRun, decideApproval, startRun, type RuntimeDeps } from './runtime';
import {
  countActiveRuns, findPendingApprovalForRun, findRunByIdempotencyKey, getApprovalById, getRunRecord,
  getVersionManifest, insertRunAudit, listRunEvents, listRunsForAgent,
  type ApprovalRecord, type RunEvent, type RunRecord,
} from './runRepository';
import {
  createPin, createProfile, deletePin, listPins, listProfiles, listProfileVersions,
  renameProfile, resolveProfileVersionForAgent, snapshotProfileVersion, softDeleteProfile,
  type ProfilePinRow, type ProfileRow, type ProfileVersionRow,
} from './profiles';
import type {
  AgentProfileSummary, ConnectionResponse, ConnectionSummary, ConnectionsResponse, GrantResponse,
  GrantsResponse, McpDiscoveryResponse, McpServerResponse, McpServerUrlSummary, McpServersResponse,
  McpToolResponse, McpToolsResponse, McpToolUrlSummary, OAuthBeginResponse, PinResponse, PinsResponse,
  ProfileListResponse, ProfilePinSummary, ProfileResponse, ProfileVersionResponse,
  ProfileVersionsResponse, ProfileVersionSummary,
} from '../../src/agents/apiTypes';
import {
  beginOAuthConnect, completeOAuthCallback, createConnection, createGrant, discoverMcpServer,
  disconnectConnection, getConnection, listConnections, listGrants, listMcpServers, listMcpTools,
  mcpPinResolver, OAuthError, reacceptMcpTool, registerMcpServer, revokeGrant,
  type GrantSummary,
} from './connections';
import {
  createDbMemoryLoader, createKnowledgeSource, createLexicalRetriever, deleteKnowledgeSource,
  deleteMemory, getKnowledgeSource, ingestSource, KnowledgeExtractionError, listKnowledgeSources,
  listMemories, putMemory, UnsupportedKnowledgeKindError,
} from './knowledge';
import {
  compareProfileVersions, createCase, createDataset, createSuite, deleteDataset, deleteSuite,
  getEvaluationRun, getSuite, listCaseResults, listCases, listDatasets, listSuites,
  reviewComparison, runEvaluation, updateSuite,
  type EvaluationCaseResultSummary as EvaluationResultRow,
  type EvaluationCaseSummary as EvaluationCaseRow,
  type EvaluationComparisonSummary as EvaluationComparisonRow,
  type EvaluationDatasetSummary as EvaluationDatasetRow,
  type EvaluationRunSummary as EvaluationRunRow,
  type EvaluationSuiteSummary as EvaluationSuiteRow,
} from './evaluations';
import {
  cloneListing, createListing, deleteListing, getListing, listListings, reviewListing,
  submitListing, updateListing, withdrawListing,
  type MarketplaceListingSummary as MarketplaceListingRow,
} from './marketplace';
import {
  createDeploymentCredential, deleteDeploymentCredential, listDeploymentCredentials,
  type DeploymentCredentialSummary as DeploymentCredentialRow,
} from './deploymentCredentials';
import { OutboundUrlError } from './outboundUrl';
import {
  getProviderAdapter, ProviderCallbackError, ProviderNotConfiguredError, type ProviderAdapter,
} from './providerAdapters';
import { secretStoreFromEnv, SecretsUnavailableError, type SecretStore } from './secrets';
import {
  applyDeployment, approveDeployment, getDeployment, listDeployments, listWorkspaceDeployments,
  planDeployment, reconcileDeployment, rollbackDeployment, uninstallDeployment,
  type DeploymentApprovalRow, type DeploymentDeps, type DeploymentDetail,
  type DeploymentInstallationRow, type DeploymentJobRow, type DeploymentOutcome,
  type DeploymentStepRow, type DeploymentListItem as DeploymentListRow,
  type DeploymentCenterRow,
} from './deployments';
import type { DeploymentAdapter, WebhookProbe } from './deploymentAdapters';
import {
  acknowledgeAlert, eraseAgent, evaluateAlerts, exportAgent, getAgentMetrics,
  getRunTrace, listAgentAudit, listAlerts, purgeRetention,
  type ObservabilityDeps, type ObservabilityOutcome,
} from './observability';
import {
  createAlertNotificationRoute, deleteAlertNotificationRoute, listAlertNotificationRoutes,
  type AlertRouteSummary as AlertRouteRow,
} from './alertNotifications';
import {
  addWorkspaceMember, getUsageMeters, getWorkspaceRole, getWorkspaceSummary,
  listWorkspaceMembers, removeWorkspaceMember, roleAtLeast, setMemberRole,
  usageMetersToCsv,
  type WorkspaceMemberSummary as WorkspaceMemberRow,
} from './workspaceObservability';
import {
  a2aPilotEnabled, buildAgentCard, countA2ARunsLastHour, parseA2AMessageSend,
  A2A_MAX_RUNS_PER_HOUR,
} from './a2aPilot';
import type { AgentDb } from './db';

export interface AgentRouterDependencies {
  resolveUser?: ResolveUser;
  getDb?: () => AgentDb;
  enabled?: () => boolean;
  runtime?: Pick<RuntimeDeps, 'model' | 'tools' | 'now' | 'retriever' | 'memoryLoader'>;
  /** Prompt-to-agent compiler; deterministic by default, injectable for a live provider later. */
  compiler?: AgentCompiler;
  /** Streaming compiler port for POST /compile/stream (defaults to the deterministic port). */
  streamingCompiler?: StreamingCompiler;
  /** Run-events tail poll interval for GET .../events/stream (default 500ms). */
  runStreamPollMs?: number;
  /** Run-events tail hard cap; the stream ends after this (default 120s). */
  runStreamMaxMs?: number;
  /** Sealed-secret store factory (defaults to the env keyring; fail-closed without one). */
  secrets?: () => Promise<SecretStore>;
  /** Provider adapter factory; the mock adapter is the only configured one. */
  providerAdapter?: () => ProviderAdapter;
  /** Deployment adapters (Plan 08); defaults to the three mock adapters. */
  deploymentAdapters?: Record<DeploymentTargetKind, DeploymentAdapter>;
  /** Webhook probe for deployment verification (default: simulated-ok, labelled). */
  deploymentProbe?: WebhookProbe;
  /** Clock for deployment approval expiry (default: runtime now, else system time). */
  deploymentNow?: () => Date;
  /** Clock for observability windows/cutoffs (Plan 09; default system time). */
  observabilityNow?: () => Date;
}

const createBodySchema = z.strictObject({
  templateId: z.string().min(1).optional(),
  manifest: z.unknown().optional(),
}).refine((body) => (body.templateId === undefined) !== (body.manifest === undefined), {
  message: 'Send exactly one of templateId or manifest.',
});

const saveBodySchema = z.strictObject({
  manifest: z.unknown(),
  revision: z.number().int().positive(),
});

const publishBodySchema = z.strictObject({
  revision: z.number().int().positive(),
});

const restoreBodySchema = z.strictObject({
  expectedRevision: z.number().int().positive(),
});

const archiveBodySchema = z.strictObject({});

const createDeploymentBodySchema = z.strictObject({
  targetKind: z.enum(['website_widget', 'rest_webhook', 'docker']),
  targetConfig: z.record(z.string(), z.unknown()).optional(),
  version: z.number().int().positive().optional(),
  profileVersionId: z.string().min(1).max(64).nullable().optional(),
  idempotencyKey: z.string().min(1).max(128),
});

const deploymentDecisionBodySchema = z.strictObject({
  decision: z.enum(['approved', 'rejected']),
});

const retentionBodySchema = z.strictObject({
  retentionDays: z.number().int().min(1).max(3650).optional(),
});

const addMemberBodySchema = z.strictObject({
  userId: z.string().trim().min(1).max(128),
  role: z.enum(['owner', 'editor', 'viewer']),
});

const setMemberRoleBodySchema = z.strictObject({
  role: z.enum(['owner', 'editor', 'viewer']),
});

const createAlertRouteBodySchema = z.strictObject({
  label: z.string().trim().min(1).max(80),
  channel: z.enum(['audit', 'webhook']),
  destination: z.string().max(2000).optional(),
  minSeverity: z.enum(['warning', 'critical']).optional(),
  enabled: z.boolean().optional(),
});

const eraseBodySchema = z.strictObject({
  confirm: z.string(),
});

const MAX_ACTIVE_RUNS_PER_WORKSPACE = 10;

const createRunBodySchema = z.strictObject({
  input: z.record(z.string(), z.string().max(2000)),
  version: z.number().int().positive().optional(),
  profileVersionId: z.string().min(1).max(64).optional(),
  // Slice B: optional client idempotency key — a retry with the same key
  // replays the original run instead of starting a second one.
  idempotencyKey: z.string().min(1).max(128).optional(),
});

const decisionBodySchema = z.strictObject({
  decision: z.enum(['approved', 'rejected']),
});

const compileBodySchema = z.strictObject({
  prompt: z.string().min(1).max(2000),
  base: z.unknown().optional(),
  answers: z.record(z.string(), z.string().max(200)).optional(),
  selectionNodeId: z.string().min(1).max(80).optional(),
});

// D5: one composer attachment per request. The 2MB decoded cap mirrors
// attachmentScan; base64 inflates by 4/3, hence the parser's 4mb ceiling.
const attachmentScanBodySchema = z.strictObject({
  name: z.string().min(1).max(255),
  type: z.string().max(200).optional(),
  dataBase64: z.string().min(1).max(3_000_000),
});

const profileBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500),
});

const pinBodySchema = z.strictObject({
  versionId: z.string().min(1).max(64),
  purpose: z.enum(['development', 'release', 'rollback', 'recovery']),
});

// Plan 04 connection/MCP/grant bodies. Strict objects: unknown or
// secret-shaped keys (token echoes, tenant overrides) are rejected, never
// stored or echoed back. `secret` is write-only input for api_key
// connections; it is sealed server-side and never returned.
const createConnectionBodySchema = z.strictObject({
  kind: z.enum(['oauth', 'api_key', 'mcp']),
  provider: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(80),
  secret: z.string().min(1).max(4096).optional(),
});

const oauthBeginBodySchema = z.strictObject({
  redirectUri: z.string().trim().min(1).max(2048),
});

const oauthCallbackBodySchema = z.strictObject({
  code: z.string().trim().min(1).max(4096),
  state: z.string().trim().min(1).max(4096),
  redirectUri: z.string().trim().min(1).max(2048),
});

/** Mock-only bridge: turns a mock authorize URL into code+state for the demo panel. */
const oauthMockRedirectBodySchema = z.strictObject({
  authorizeUrl: z.string().trim().min(1).max(4096),
});

const registerMcpBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  endpoint: z.string().trim().min(1).max(2048),
  transport: z.enum(['http', 'stdio']).optional(),
  connectionId: z.string().min(1).max(64).optional(),
});

const createGrantBodySchema = z.strictObject({
  connectionId: z.string().min(1).max(64),
  toolIds: z.array(z.string().min(1).max(64)).max(200).optional(),
});

// Plan 05 knowledge/memory/evaluation bodies. Strict objects throughout:
// unknown keys (tenant overrides, kind smuggling) are rejected with 400;
// per-source byte quotas are then enforced again server-side (429).
const knowledgeKindSchema = z.enum(['text', 'markdown', 'html', 'pdf', 'docx']);

const createKnowledgeSourceBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  kind: knowledgeKindSchema,
});

// Discriminated on kind: text kinds carry `text`; pdf/docx carry base64
// (decoded size is quota-checked service-side; the 1.5M-char cap here keeps
// the JSON envelope inside the route's 2mb parser limit).
const ingestKnowledgeBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['text', 'markdown', 'html']),
    text: z.string().min(1).max(4_000_000),
  }),
  z.strictObject({
    kind: z.enum(['pdf', 'docx']),
    contentBase64: z.string().min(1).max(1_500_000),
  }),
]);

const putMemoryBodySchema = z.strictObject({
  key: z.string().regex(/^[A-Za-z0-9_.-]{1,120}$/),
  value: z.string().max(10000),
  ttlSeconds: z.number().int().min(1).max(2592000).optional(),
});

const createDatasetBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
});

const expectationsBodySchema = z.strictObject({
  statusIs: z.string().min(1).max(32).optional(),
  outputContains: z.string().max(2000).optional(),
  outputEquals: z.string().max(2000).optional(),
  stateEquals: z.record(z.string(), z.string().max(2000)).optional(),
  toolCalled: z.string().min(1).max(64).optional(),
});

const createCaseBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  input: z.record(z.string(), z.string().max(2000)),
  expectations: expectationsBodySchema,
});

const runEvaluationBodySchema = z.strictObject({
  datasetId: z.string().min(1).max(64),
  profileVersionId: z.string().min(1).max(64),
  suiteId: z.string().min(1).max(64).optional(),
});

const compareEvaluationsBodySchema = z.strictObject({
  datasetId: z.string().min(1).max(64),
  baselineProfileVersionId: z.string().min(1).max(64),
  candidateProfileVersionId: z.string().min(1).max(64),
  suiteId: z.string().min(1).max(64).optional(),
});

const createSuiteBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  passThreshold: z.number().min(0).max(1),
  datasetIds: z.array(z.string().min(1).max(64)).min(1).max(50),
});

const updateSuiteBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  passThreshold: z.number().min(0).max(1).optional(),
  datasetIds: z.array(z.string().min(1).max(64)).min(1).max(50).optional(),
});

const reviewComparisonBodySchema = z.strictObject({
  decision: z.enum(['accepted', 'rejected', 'changes_requested']),
  note: z.string().max(2000).optional(),
});

const createListingBodySchema = z.strictObject({
  version: z.number().int().min(1).optional(),
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000).optional(),
  category: z.string().trim().min(1).max(60).optional(),
});

const updateListingBodySchema = z.strictObject({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  version: z.number().int().min(1).optional(),
});

const reviewListingBodySchema = z.strictObject({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().max(2000).optional(),
});

const createDeploymentCredentialBodySchema = z.strictObject({
  label: z.string().trim().min(1).max(80),
  kind: z.enum(['registry_token', 'webhook_signing_key', 'api_key', 'basic_auth', 'custom']),
  secret: z.string().min(1).max(4096),
});

/** URL-shaped connection summary (never carries sealed material). */
function toConnectionUrl(row: import('./connections').ConnectionSummary): ConnectionSummary {
  return {
    id: row.id,
    kind: row.kind,
    provider: row.provider,
    label: row.label,
    status: row.status,
    scopes: row.scopes,
    externalAccount: row.externalAccount,
    hasSecret: row.hasSecret,
    createdAt: row.createdAt.toISOString(),
  };
}

function toMcpServerUrl(row: import('./connections').McpServerSummary): McpServerUrlSummary {
  return {
    id: row.id,
    name: row.name,
    endpoint: row.endpoint,
    transport: row.transport,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

function toMcpToolUrl(row: import('./connections').McpToolSummary): McpToolUrlSummary {
  return {
    id: row.id,
    serverId: row.serverId,
    name: row.name,
    description: row.description,
    schemaHash: row.schemaHash,
    status: row.status,
  };
}

function toGrantUrl(row: GrantSummary): import('../../src/agents/apiTypes').GrantSummary {
  return {
    id: row.id,
    agentId: row.agentId,
    connectionId: row.connectionId,
    toolIds: row.toolIds,
    createdAt: row.createdAt.toISOString(),
  };
}

function toKnowledgeSourceUrl(row: import('./knowledge').KnowledgeSourceSummary) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    kind: row.kind,
    status: row.status,
    byteSize: row.byteSize,
    chunkCount: row.chunkCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMemoryUrl(row: import('./knowledge').MemorySummary) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    key: row.key,
    value: row.value,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDatasetUrl(row: EvaluationDatasetRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toCaseUrl(row: EvaluationCaseRow) {
  return {
    id: row.id,
    datasetId: row.datasetId,
    workspaceId: row.workspaceId,
    name: row.name,
    input: row.input,
    expectations: row.expectations as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  };
}

function toEvaluationRunUrl(row: EvaluationRunRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    datasetId: row.datasetId,
    profileVersionId: row.profileVersionId,
    suiteId: row.suiteId,
    threshold: row.threshold,
    thresholdMet: row.thresholdMet,
    criteriaVersion: row.criteriaVersion,
    status: row.status,
    total: row.total,
    passed: row.passed,
    passRate: row.passRate,
    mode: row.mode,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

function toEvaluationResultUrl(row: EvaluationResultRow) {
  return {
    id: row.id,
    runId: row.runId,
    caseId: row.caseId,
    executionRunId: row.executionRunId,
    status: row.status,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
  };
}

function toComparisonUrl(row: EvaluationComparisonRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    datasetId: row.datasetId,
    baselineProfileVersionId: row.baselineProfileVersionId,
    candidateProfileVersionId: row.candidateProfileVersionId,
    criteriaVersion: row.criteriaVersion,
    metrics: row.metrics,
    verdict: row.verdict,
    suiteId: row.suiteId,
    reviewerId: row.reviewerId,
    reviewDecision: row.reviewDecision,
    reviewNote: row.reviewNote,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    mode: row.mode,
    createdAt: row.createdAt.toISOString(),
  };
}

function toSuiteUrl(row: EvaluationSuiteRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    name: row.name,
    description: row.description,
    passThreshold: row.passThreshold,
    datasetIds: row.datasetIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toListingUrl(row: MarketplaceListingRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    publisherId: row.publisherId,
    sourceAgentId: row.sourceAgentId,
    sourceVersion: row.sourceVersion,
    title: row.title,
    description: row.description,
    category: row.category,
    status: row.status,
    costTier: row.costTier,
    usesConsequentialTools: row.usesConsequentialTools,
    costDisclosure: row.costDisclosure,
    reviewerId: row.reviewerId,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAlertRouteUrl(row: AlertRouteRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    label: row.label,
    channel: row.channel,
    destination: row.destination,
    minSeverity: row.minSeverity,
    enabled: row.enabled,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMemberUrl(row: WorkspaceMemberRow) {
  return {
    userId: row.userId,
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
  };
}

/** Credential metadata only — sealed envelopes and values never leave the server. */
function toCredentialUrl(row: DeploymentCredentialRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    label: row.label,
    kind: row.kind,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function summary(row: AgentRow): AgentSummary {
  return {
    id: row.id,
    name: row.manifest.name,
    workspaceId: row.workspaceId,
    revision: row.revision,
    latestVersion: row.latestVersion,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function detail(row: AgentRow): AgentDetail {
  return {
    ...summary(row),
    manifest: row.manifest,
    role: row.role,
    issues: checkManifest(row.manifest),
  };
}

function profileSummary(row: ProfileRow): AgentProfileSummary {
  return {
    id: row.id,
    agentId: row.agentId,
    name: row.name,
    description: row.description,
    latestVersionId: row.latestVersionId,
    createdAt: row.createdAt.toISOString(),
  };
}

function profileVersionSummary(row: ProfileVersionRow): ProfileVersionSummary {
  return {
    id: row.id,
    profileId: row.profileId,
    version: row.version,
    workerType: row.workerType,
    modelProvider: row.modelProvider,
    modelId: row.modelId,
    agentVersion: row.agentVersion,
    manifestDigest: row.manifestDigest,
    configSha256: row.configSha256,
    config: row.config,
    createdAt: row.createdAt.toISOString(),
  };
}

function pinSummary(row: ProfilePinRow): ProfilePinSummary {
  return {
    id: row.id,
    profileId: row.profileId,
    versionId: row.versionId,
    purpose: row.purpose,
    createdAt: row.createdAt.toISOString(),
  };
}

function deploymentJobSummary(row: DeploymentJobRow): DeploymentJobSummary {
  return {
    id: row.id,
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
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function deploymentStepSummary(row: DeploymentStepRow): DeploymentStepSummary {
  return {
    id: row.id,
    jobId: row.jobId,
    stepOrder: row.stepOrder,
    kind: row.kind,
    state: row.state,
    attempt: row.attempt,
    externalId: row.externalId,
    resultDigest: row.resultDigest,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function deploymentApprovalSummary(row: DeploymentApprovalRow): DeploymentApprovalSummary {
  return {
    id: row.id,
    jobId: row.jobId,
    actorId: row.actorId,
    decision: row.decision,
    scopeHash: row.scopeHash,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function deploymentInstallationSummary(
  row: DeploymentInstallationRow,
): DeploymentInstallationSummary {
  return {
    id: row.id,
    jobId: row.jobId,
    agentId: row.agentId,
    targetKind: row.targetKind,
    destinationExternalId: row.destinationExternalId,
    artifact: row.artifact,
    artifactDigest: row.artifactDigest,
    manifestDigest: row.manifestDigest,
    version: row.version,
    state: row.state,
    healthState: row.healthState,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function deploymentDetailPayload(detail: DeploymentDetail): DeploymentDetailPayload {
  return {
    job: deploymentJobSummary(detail.job),
    steps: detail.steps.map(deploymentStepSummary),
    approvals: detail.approvals.map(deploymentApprovalSummary),
    installation: detail.installation ? deploymentInstallationSummary(detail.installation) : null,
  };
}

function errorMessage(outcome: Exclude<Outcome<unknown>, { kind: 'ok' }>): { status: number; error: string } {
  switch (outcome.kind) {
    case 'missing': return { status: 404, error: 'Agent not found.' };
    case 'forbidden': return { status: 403, error: 'Your role cannot change this agent.' };
    case 'conflict': return { status: 409, error: 'This agent changed elsewhere. Reload the latest revision before saving.' };
    case 'limit': return { status: 429, error: 'This workspace has reached its agent limit.' };
    case 'invalid': return { status: 422, error: 'This agent cannot be published yet.' };
  }
}

function sendOutcome<T>(res: Response, outcome: Outcome<T>, ok: (value: T) => void): void {
  if (outcome.kind === 'ok') {
    ok(outcome.value);
    return;
  }
  const { status, error } = errorMessage(outcome);
  res.status(status).json(outcome.kind === 'invalid'
    ? { ok: false, error, issues: outcome.issues }
    : { ok: false, error });
}

/**
 * Profile-endpoint outcomes with profile-accurate copy: the shared
 * `errorMessage` speaks about draft revisions and agent limits, which
 * would mislead here. Statuses match the shared mapping exactly.
 */
function sendProfileOutcome<T>(
  res: Response,
  outcome: Outcome<T>,
  ok: (value: T) => void,
  messages: { conflict?: string } = {},
): void {
  if (outcome.kind === 'ok') {
    ok(outcome.value);
    return;
  }
  if (outcome.kind === 'limit') {
    res.status(429).json({ ok: false, error: 'This agent has reached its profile limit.' });
    return;
  }
  if (outcome.kind === 'conflict') {
    res.status(409).json({ ok: false, error: messages.conflict ?? 'This profile changed elsewhere. Reload and try again.' });
    return;
  }
  if (outcome.kind === 'invalid') {
    res.status(422).json({ ok: false, error: 'Publish the agent before snapshotting a profile.' });
    return;
  }
  const { status, error } = errorMessage(outcome);
  res.status(status).json({ ok: false, error });
}

/**
 * Deployment-endpoint outcomes (Plan 08): deployment-accurate copy and
 * statuses — 404 missing (never reveals cross-tenant existence), 403
 * viewer mutations, 409 state conflicts with the service reason, 422
 * preflight/plan invalidity with issues.
 */
function sendDeploymentOutcome<T>(
  res: Response,
  outcome: DeploymentOutcome<T>,
  ok: (value: T) => void,
): void {
  if (outcome.kind === 'ok') {
    ok(outcome.value);
    return;
  }
  switch (outcome.kind) {
    case 'missing':
      res.status(404).json({ ok: false, error: 'Deployment not found.' });
      return;
    case 'forbidden':
      res.status(403).json({ ok: false, error: 'Your role cannot change deployments for this agent.' });
      return;
    case 'conflict':
      res.status(409).json({ ok: false, error: outcome.reason });
      return;
    case 'invalid':
      res.status(422).json({ ok: false, error: 'Deployment plan is invalid.', issues: outcome.issues });
      return;
  }
}

/**
 * Observability-endpoint outcomes (Plan 09): 404 missing (never reveals
 * cross-tenant existence), 403 role refusals, 409 state conflicts with
 * the service reason, 422 invalid requests with issues.
 */
function sendObservabilityOutcome<T>(
  res: Response,
  outcome: ObservabilityOutcome<T>,
  ok: (value: T) => void,
): void {
  if (outcome.kind === 'ok') {
    ok(outcome.value);
    return;
  }
  switch (outcome.kind) {
    case 'missing':
      res.status(404).json({ ok: false, error: 'Not found.' });
      return;
    case 'forbidden':
      res.status(403).json({ ok: false, error: 'Your role cannot perform this observability action.' });
      return;
    case 'conflict':
      res.status(409).json({ ok: false, error: outcome.reason });
      return;
    case 'invalid':
      res.status(422).json({ ok: false, error: 'Observability request is invalid.', issues: outcome.issues });
      return;
  }
}

function badBody(res: Response, error: string): void {
  // Deliberately no validation-issue echo: schema issues name the client's own
  // rejected keys (e.g. a stray `workspaceId`), which must never surface.
  res.status(400).json({ ok: false, error });
}

function serverError(res: Response, error: unknown, where: string): void {
  logger.error({ error }, `[agents] ${where} failed`);
  if (!res.headersSent) res.status(500).json({ ok: false, error: 'Agent request could not be completed.' });
}

function toRunDetail(record: RunRecord, events: RunEvent[], approval: ApprovalRecord | null): RunDetail {
  return {
    id: record.id,
    agentId: record.agentId,
    version: record.version,
    profileVersionId: record.profileVersionId,
    manifestDigest: record.manifestDigest,
    mode: 'simulation',
    status: record.status,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    output: record.output,
    startedAt: record.startedAt.toISOString(),
    finishedAt: record.finishedAt?.toISOString() ?? null,
    events: events.map((event) => ({
      seq: event.seq,
      type: event.type,
      nodeId: event.nodeId,
      detail: event.detail,
      at: event.at.toISOString(),
    })),
    approval: approval ? {
      id: approval.id,
      nodeId: approval.nodeId,
      summary: approval.summary,
      expiresAt: approval.expiresAt.toISOString(),
    } : null,
  };
}

async function loadRunDetail(db: AgentDb, runId: string): Promise<RunDetail | null> {
  const record = await getRunRecord(db, runId);
  if (!record) return null;
  const [events, approval] = await Promise.all([
    listRunEvents(db, runId),
    findPendingApprovalForRun(db, runId),
  ]);
  return toRunDetail(record, events, approval);
}

function stripRunEvents(detail: RunDetail): RunSummary {
  return {
    id: detail.id,
    agentId: detail.agentId,
    version: detail.version,
    profileVersionId: detail.profileVersionId,
    manifestDigest: detail.manifestDigest,
    mode: detail.mode,
    status: detail.status,
    errorCode: detail.errorCode,
    errorMessage: detail.errorMessage,
    output: detail.output,
    startedAt: detail.startedAt,
    finishedAt: detail.finishedAt,
    approval: detail.approval,
  };
}

/** The agent (through membership) and a run of that agent; null answers 404 for both tenancy failures. */
async function loadAgentAndRun(
  db: AgentDb,
  userId: string,
  agentId: string,
  runId: string,
): Promise<{ agent: AgentRow; record: RunRecord } | null> {
  const agentOutcome = await getAgent(db, userId, agentId);
  if (agentOutcome.kind !== 'ok') return null;
  const record = await getRunRecord(db, runId);
  if (!record || record.agentId !== agentId) return null;
  return { agent: agentOutcome.value, record };
}

const TERMINAL_RUN_STATUSES = new Set(['succeeded', 'failed', 'cancelled']);

/** Opens an SSE response. Call only after auth/validation/404s have resolved as JSON. */
function beginSse(res: Response): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
}

const sleepMs = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

function parseBodyManifest(res: Response, input: unknown): AgentManifest | null {
  const parsed = parseManifest(input);
  if (!parsed.ok) {
    badBody(res, 'Agent manifest is invalid.');
    return null;
  }
  return parsed.manifest;
}

export function createAgentRouter(dependencies: AgentRouterDependencies = {}): Router {
  const router = Router();
  const database = dependencies.getDb ?? ((): AgentDb => workspaceGetDb() as unknown as AgentDb);
  const resolveUser: ResolveUser = dependencies.resolveUser
    ?? ((req: Request, res: Response) => requireVerifiedOwner(req, res, workspaceGetDb));
  const isEnabled = dependencies.enabled ?? (() => process.env.AGENT_STUDIO_ENABLED === '1');
  const runtimeFor = (db: AgentDb): RuntimeDeps => ({
    db,
    model: dependencies.runtime?.model ?? stubModel,
    tools: dependencies.runtime?.tools ?? mockTools,
    now: dependencies.runtime?.now,
    // Plan 05 defaults: lexical retrieval + scoped-memory preload wired to
    // the same DB; tests may explicitly disable via runtime overrides.
    retriever: dependencies.runtime?.retriever ?? createLexicalRetriever(db),
    memoryLoader: dependencies.runtime?.memoryLoader ?? createDbMemoryLoader(db),
  });
  const currentTime = (): Date => (dependencies.runtime?.now ?? (() => new Date()))();
  const compiler = dependencies.compiler ?? deterministicCompiler;
  const streamCompiler = dependencies.streamingCompiler ?? defaultStreamingCompiler;
  const runStreamPollMs = dependencies.runStreamPollMs ?? 500;
  const runStreamMaxMs = dependencies.runStreamMaxMs ?? 120_000;
  const secretsFor = dependencies.secrets ?? (async () => secretStoreFromEnv(process.env as Record<string, unknown>));
  const adapterFor = dependencies.providerAdapter ?? (() => getProviderAdapter('mock', process.env as Record<string, unknown>));
  const deploymentDeps = (): DeploymentDeps => ({
    adapters: dependencies.deploymentAdapters,
    probe: dependencies.deploymentProbe,
    now: dependencies.deploymentNow ?? dependencies.runtime?.now,
    secretStore: () => secretsFor(),
  });
  const observabilityDeps = (): ObservabilityDeps => ({
    now: dependencies.observabilityNow ?? dependencies.runtime?.now,
  });

  // The kill switch comes before authentication and body handling: with the
  // flag off, every agents path is a plain 404 as if the feature did not exist.
  router.use((_req: Request, res: Response, next: NextFunction) => {
    if (!isEnabled()) {
      res.status(404).json({ ok: false, error: 'Not found.' });
      return;
    }
    next();
  });
  router.use(...workspaceGuards());

  router.get('/capabilities', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    res.json({ ok: true, mode: 'simulation', compiler: 'deterministic' });
  });

  router.get('/workspaces', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const rows = await listUserWorkspaces(database(), userId);
      const payload: WorkspacesResponse = { ok: true, workspaces: rows };
      res.json(payload);
    } catch (error) {
      serverError(res, error, 'workspace list');
    }
  });

  router.get('/deployments', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendDeploymentOutcome(res, await listWorkspaceDeployments(database(), userId), (rows) => {
        const deployments = rows.map((row: DeploymentCenterRow) => ({
          job: deploymentJobSummary(row.job),
          installation: row.installation ? deploymentInstallationSummary(row.installation) : null,
          agentId: row.agentId,
          agentName: row.agentName,
        }));
        const payload: DeploymentCenterResponse = { ok: true, deployments };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment center');
    }
  });

  router.get('/', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const rows = await listAgents(database(), userId);
      res.json({ ok: true, agents: rows.map(summary) });
    } catch (error) {
      serverError(res, error, 'agent list');
    }
  });

  router.post('/', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Agent creation details are invalid.');
      return;
    }
    let manifest: AgentManifest;
    if (body.data.templateId !== undefined) {
      const template = AGENT_TEMPLATES.find((t) => t.id === body.data.templateId);
      if (!template) {
        badBody(res, 'Unknown agent template.');
        return;
      }
      manifest = structuredClone(template.manifest);
    } else {
      const parsed = parseBodyManifest(res, body.data.manifest);
      if (!parsed) return;
      manifest = parsed;
    }
    try {
      sendOutcome(res, await createAgent(database(), userId, manifest), (row) => {
        res.status(201).json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent creation');
    }
  });

  // Composer attachment scan (D5, WS-03): deterministic server-side
  // validation of one file (type/size/content sniffing + SHA-256). The
  // bytes are never stored and this is not antivirus. Mounts its own
  // capped parser (the guards skip this path — see requestGuards).
  // Registered before '/:id' alongside '/compile'.
  router.post('/composer/attachment-scan', express.json({ limit: '4mb' }), async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = attachmentScanBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Attachment check details are invalid.');
      return;
    }
    try {
      const scan = scanAttachment(body.data);
      const payload: AttachmentScanResponse = { ok: true, scan };
      res.json(payload);
    } catch (error) {
      serverError(res, error, 'attachment scan');
    }
  });

  // Prompt-to-agent compilation. Proposals only: this route reads no agent
  // rows and writes nothing; applying a proposal stays with POST / (create)
  // and the revision-checked draft PUT (edit). Registered before '/:id' so
  // 'compile' can never be captured as an agent id.
  router.post('/compile', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = compileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Compile request details are invalid.');
      return;
    }
    let base: AgentManifest | undefined;
    if (body.data.base !== undefined) {
      const parsed = parseBodyManifest(res, body.data.base);
      if (!parsed) return;
      base = parsed;
    }
    try {
      const result = compiler.compile({
        prompt: body.data.prompt,
        base,
        answers: body.data.answers,
        selectionNodeId: body.data.selectionNodeId,
      });
      res.json({ ok: true, result });
    } catch (error) {
      serverError(res, error, 'agent compile');
    }
  });

  // Streaming variant of /compile (Plan 06, WS-06): same auth, strict body,
  // and base-manifest validation — all resolved as JSON before SSE headers —
  // then the typed compile-stream envelope (started → segments → result →
  // completed). Fetch-based because EventSource cannot POST or set auth
  // headers. The terminal `result` is exactly what /compile returns; the
  // segments are status text derived from it, never a second source of truth.
  router.post('/compile/stream', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = compileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Compile request details are invalid.');
      return;
    }
    let base: AgentManifest | undefined;
    if (body.data.base !== undefined) {
      const parsed = parseBodyManifest(res, body.data.base);
      if (!parsed) return;
      base = parsed;
    }
    beginSse(res);
    try {
      streamCompiler.stream(
        {
          prompt: body.data.prompt,
          base,
          answers: body.data.answers,
          selectionNodeId: body.data.selectionNodeId,
        },
        (event) => {
          res.write(encodeSseFrame(event));
        },
      );
    } catch (error) {
      logger.error({ error }, '[agents] compile stream failed');
      res.write(encodeSseFrame({ type: 'error', message: 'Compilation failed.' }));
    }
    res.end();
  });

  // ---------------------------------------------------------------------------
  // Plan 04: connections, MCP servers, per-agent grants.
  // Workspace is always the caller's personal workspace (requireVerifiedOwner
  // has already established identity; memberships in that workspace are
  // seeded by ensurePersonalWorkspace on first agent creation).
  // ---------------------------------------------------------------------------

  const personalWorkspaceId = async (db: AgentDb, userId: string): Promise<string | null> => {
    try {
      const { ensurePersonalWorkspace } = await import('./repository');
      return await ensurePersonalWorkspace(db, userId);
    } catch {
      return null;
    }
  };

  const personalWorkspaceForAgent = async (
    db: AgentDb, userId: string, agentId: string,
  ): Promise<string | null> => {
    const loaded = await getAgent(db, userId, agentId);
    if (loaded.kind !== 'ok') return null;
    return loaded.value.workspaceId;
  };

  const sendConnectionOutcome = <T>(
    res: Response, outcome: Outcome<T>, ok: (value: T) => void,
    messages: { conflict?: string } = {},
  ): void => {
    if (outcome.kind === 'ok') {
      ok(outcome.value);
      return;
    }
    if (outcome.kind === 'conflict') {
      res.status(409).json({ ok: false, error: messages.conflict ?? 'This conflicts with an existing record.' });
      return;
    }
    if (outcome.kind === 'invalid') {
      res.status(422).json({ ok: false, error: 'This request is invalid.' });
      return;
    }
    if (outcome.kind === 'limit') {
      res.status(429).json({ ok: false, error: 'This workspace has reached its limit.' });
      return;
    }
    const { status, error } = errorMessage(outcome);
    res.status(status).json({ ok: false, error });
  };

  router.get('/workspaces/:workspaceId/observability', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const windowRaw = Number(req.query.windowHours);
      const outcome = await getWorkspaceSummary(
        db, userId, pathParam(req, 'workspaceId'),
        Number.isFinite(windowRaw) && windowRaw > 0 ? { windowHours: windowRaw } : {},
      );
      sendConnectionOutcome(res, outcome, (summary) => {
        const payload: WorkspaceSummaryResponse = {
          ok: true,
          summary: {
            ...summary,
            generatedAt: summary.generatedAt.toISOString(),
          },
        };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'workspace observability');
    }
  });

  router.get('/workspaces/:workspaceId/usage-meters', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = pathParam(req, 'workspaceId');
      const windowRaw = Number(req.query.windowDays);
      const deps = Number.isFinite(windowRaw) && windowRaw > 0 ? { windowDays: windowRaw } : {};
      if (req.query.format === 'csv') {
        const role = await getWorkspaceRole(db, userId, workspaceId);
        if (!role) {
          res.status(404).json({ ok: false, error: 'Not found.' });
          return;
        }
        if (!roleAtLeast(role, 'editor')) {
          res.status(403).json({ ok: false, error: 'Your role cannot export usage meters.' });
          return;
        }
        const outcome = await getUsageMeters(db, userId, workspaceId, deps);
        if (outcome.kind !== 'ok') {
          res.status(404).json({ ok: false, error: 'Not found.' });
          return;
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="usage-meters.csv"');
        res.send(usageMetersToCsv(outcome.value));
        return;
      }
      sendConnectionOutcome(res, await getUsageMeters(db, userId, workspaceId, deps), (meters) => {
        const payload: UsageMetersResponse = {
          ok: true,
          meters: {
            ...meters,
            generatedAt: meters.generatedAt.toISOString(),
            windowStart: meters.windowStart.toISOString(),
          },
        };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'usage meters');
    }
  });

  router.get('/workspaces/:workspaceId/members', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendConnectionOutcome(
        res,
        await listWorkspaceMembers(database(), userId, pathParam(req, 'workspaceId')),
        (rows) => {
          const payload: WorkspaceMembersResponse = { ok: true, members: rows.map(toMemberUrl) };
          res.json(payload);
        },
      );
    } catch (error) {
      serverError(res, error, 'workspace member list');
    }
  });

  router.post('/workspaces/:workspaceId/members', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = addMemberBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Member details are invalid.');
      return;
    }
    try {
      const outcome = await addWorkspaceMember(database(), userId, pathParam(req, 'workspaceId'), {
        targetUserId: body.data.userId,
        role: body.data.role,
      });
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: WorkspaceMemberResponse = { ok: true, member: toMemberUrl(row) };
        res.status(201).json(payload);
      }, { conflict: 'That user is already a member of this workspace.' });
    } catch (error) {
      serverError(res, error, 'workspace member add');
    }
  });

  router.patch('/workspaces/:workspaceId/members/:memberUserId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = setMemberRoleBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Member role is invalid.');
      return;
    }
    try {
      const outcome = await setMemberRole(
        database(), userId, pathParam(req, 'workspaceId'), pathParam(req, 'memberUserId'), body.data.role,
      );
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: WorkspaceMemberResponse = { ok: true, member: toMemberUrl(row) };
        res.json(payload);
      }, { conflict: 'The last workspace owner cannot be demoted.' });
    } catch (error) {
      serverError(res, error, 'workspace member role');
    }
  });

  router.delete('/workspaces/:workspaceId/members/:memberUserId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Member removal details are invalid.');
      return;
    }
    try {
      const outcome = await removeWorkspaceMember(
        database(), userId, pathParam(req, 'workspaceId'), pathParam(req, 'memberUserId'),
      );
      sendConnectionOutcome(res, outcome, () => {
        res.json({ ok: true });
      }, { conflict: 'The last workspace owner cannot be removed.' });
    } catch (error) {
      serverError(res, error, 'workspace member remove');
    }
  });

  router.get('/connections', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'connection list');
      sendConnectionOutcome(res, await listConnections(db, userId, workspaceId), (rows) => {
        const payload: ConnectionsResponse = { ok: true, connections: rows.map(toConnectionUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'connection list');
    }
  });

  router.post('/connections', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createConnectionBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Connection details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'connection create');
      const outcome = await createConnection(db, await secretsFor(), userId, workspaceId, {
        kind: body.data.kind,
        provider: body.data.provider,
        label: body.data.label,
        secret: body.data.secret,
      });
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: ConnectionResponse = { ok: true, connection: toConnectionUrl(row) };
        res.status(201).json(payload);
      }, { conflict: 'A connection with this label already exists.' });
    } catch (error) {
      serverError(res, error, 'connection create');
    }
  });

  router.get('/connections/:id', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'connection get');
      sendConnectionOutcome(res, await getConnection(db, userId, workspaceId, pathParam(req, 'id')), (row) => {
        const payload: ConnectionResponse = { ok: true, connection: toConnectionUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'connection get');
    }
  });

  router.post('/connections/:id/oauth/begin', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = oauthBeginBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'OAuth begin details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'oauth begin');
      const outcome = await beginOAuthConnect(
        db, await secretsFor(), adapterFor(), userId, workspaceId, pathParam(req, 'id'), body.data.redirectUri,
      );
      sendConnectionOutcome(res, outcome, (value) => {
        const payload: OAuthBeginResponse = { ok: true, authorizeUrl: value.authorizeUrl };
        res.json(payload);
      });
    } catch (error) {
      if (error instanceof OAuthError) {
        res.status(400).json({ ok: false, error: 'OAuth connect could not be started.', code: error.code });
        return;
      }
      if (error instanceof ProviderNotConfiguredError) {
        res.status(503).json({ ok: false, error: 'This provider is not configured.' });
        return;
      }
      serverError(res, error, 'oauth begin');
    }
  });

  router.post('/connections/:id/oauth/callback', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = oauthCallbackBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'OAuth callback details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'oauth callback');
      const outcome = await completeOAuthCallback(
        db, await secretsFor(), adapterFor(), userId, workspaceId, pathParam(req, 'id'),
        body.data,
      );
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: ConnectionResponse = { ok: true, connection: toConnectionUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      if (error instanceof OAuthError) {
        res.status(400).json({ ok: false, error: 'OAuth callback could not be completed.', code: error.code });
        return;
      }
      if (error instanceof ProviderNotConfiguredError) {
        res.status(503).json({ ok: false, error: 'This provider is not configured.' });
        return;
      }
      serverError(res, error, 'oauth callback');
    }
  });

  // Mock-only bridge for the demo panel: resolves a mock authorize URL to
  // the code+state the mock provider would redirect back with. Refuses
  // non-mock providers and non-mock adapters (fail closed, never simulated
  // as live).
  router.post('/connections/:id/oauth/mock-redirect', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = oauthMockRedirectBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Mock redirect details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'oauth mock redirect');
      const loaded = await getConnection(db, userId, workspaceId, pathParam(req, 'id'));
      if (loaded.kind !== 'ok') {
        sendConnectionOutcome(res, loaded, () => undefined);
        return;
      }
      const adapter = adapterFor() as ProviderAdapter & {
        simulateRedirect?: (authorizeUrl: string) => { code: string; state: string };
      };
      if (loaded.value.provider !== 'mock' || typeof adapter.simulateRedirect !== 'function') {
        res.status(503).json({ ok: false, error: 'This provider is not configured.' });
        return;
      }
      const { code, state } = adapter.simulateRedirect(body.data.authorizeUrl);
      res.json({ ok: true, code, state });
    } catch (error) {
      if (error instanceof ProviderCallbackError) {
        res.status(400).json({ ok: false, error: 'Mock redirect could not be resolved.', code: 'adapter' });
        return;
      }
      serverError(res, error, 'oauth mock redirect');
    }
  });

  router.post('/connections/:id/disconnect', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Disconnect details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'connection disconnect');
      const outcome = await disconnectConnection(
        db, userId, workspaceId, pathParam(req, 'id'), { adapter: adapterFor() },
      );
      sendConnectionOutcome(res, outcome, () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'connection disconnect');
    }
  });

  router.get('/deployment-credentials', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'deployment credential list');
      sendConnectionOutcome(res, await listDeploymentCredentials(db, userId, workspaceId), (rows) => {
        const payload: DeploymentCredentialsResponse = { ok: true, credentials: rows.map(toCredentialUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment credential list');
    }
  });

  router.post('/deployment-credentials', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createDeploymentCredentialBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Credential details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'deployment credential create');
      sendConnectionOutcome(res, await createDeploymentCredential(
        db, await secretsFor(), userId, workspaceId, body.data,
      ), (row) => {
        const payload: DeploymentCredentialResponse = { ok: true, credential: toCredentialUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      if (error instanceof SecretsUnavailableError) {
        res.status(503).json({ ok: false, error: 'Secret storage is not configured.' });
        return;
      }
      serverError(res, error, 'deployment credential create');
    }
  });

  router.delete('/deployment-credentials/:credentialId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'deployment credential delete');
      sendConnectionOutcome(res, await deleteDeploymentCredential(
        db, userId, workspaceId, pathParam(req, 'credentialId'),
      ), () => {
        res.json({ ok: true });
      });
    } catch (error) {
      serverError(res, error, 'deployment credential delete');
    }
  });

  router.get('/mcp-servers', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'mcp server list');
      sendConnectionOutcome(res, await listMcpServers(db, userId, workspaceId), (rows) => {
        const payload: McpServersResponse = { ok: true, servers: rows.map(toMcpServerUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'mcp server list');
    }
  });

  router.post('/mcp-servers', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = registerMcpBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'MCP server details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'mcp server register');
      const outcome = await registerMcpServer(db, userId, workspaceId, body.data);
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: McpServerResponse = { ok: true, server: toMcpServerUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      if (error instanceof OutboundUrlError) {
        badBody(res, 'MCP server details are invalid.');
        return;
      }
      serverError(res, error, 'mcp server register');
    }
  });

  router.get('/mcp-servers/:id/tools', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'mcp tool list');
      sendConnectionOutcome(res, await listMcpTools(db, userId, workspaceId, pathParam(req, 'id')), (rows) => {
        const payload: McpToolsResponse = { ok: true, tools: rows.map(toMcpToolUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'mcp tool list');
    }
  });

  router.post('/mcp-servers/:id/discover', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Discovery details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'mcp discovery');
      const outcome = await discoverMcpServer(db, adapterFor(), userId, workspaceId, pathParam(req, 'id'));
      sendConnectionOutcome(res, outcome, (value) => {
        const payload: McpDiscoveryResponse = {
          ok: true,
          server: toMcpServerUrl(value.server),
          tools: value.tools.map(toMcpToolUrl),
          quarantined: value.tools.filter((tool) => tool.status === 'quarantined').length,
        };
        res.json(payload);
      });
    } catch (error) {
      if (error instanceof ProviderNotConfiguredError) {
        res.status(503).json({ ok: false, error: 'This provider is not configured.' });
        return;
      }
      serverError(res, error, 'mcp discovery');
    }
  });

  router.post('/mcp-servers/:id/tools/:toolId/reaccept', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Re-accept details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'mcp tool reaccept');
      const outcome = await reacceptMcpTool(
        db, userId, workspaceId, pathParam(req, 'id'), pathParam(req, 'toolId'),
      );
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: McpToolResponse = { ok: true, tool: toMcpToolUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'mcp tool reaccept');
    }
  });

  router.get('/:id/connection-grants', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceForAgent(db, userId, pathParam(req, 'id'));
      if (!workspaceId) {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      sendConnectionOutcome(res, await listGrants(db, userId, workspaceId, pathParam(req, 'id')), (rows) => {
        const payload: GrantsResponse = { ok: true, grants: rows.map(toGrantUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'grant list');
    }
  });

  router.post('/:id/connection-grants', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createGrantBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Grant details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceForAgent(db, userId, pathParam(req, 'id'));
      if (!workspaceId) {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      const outcome = await createGrant(db, userId, workspaceId, pathParam(req, 'id'), body.data);
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: GrantResponse = { ok: true, grant: toGrantUrl(row) };
        res.status(201).json(payload);
      }, { conflict: 'This agent already has a grant for that connection.' });
    } catch (error) {
      serverError(res, error, 'grant create');
    }
  });

  router.delete('/:id/connection-grants/:grantId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Grant revoke details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceForAgent(db, userId, pathParam(req, 'id'));
      if (!workspaceId) {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      const outcome = await revokeGrant(db, userId, workspaceId, pathParam(req, 'id'), pathParam(req, 'grantId'));
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: GrantResponse = { ok: true, grant: toGrantUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'grant revoke');
    }
  });

  // ---------------------------------------------------------------------------
  // Plan 05: knowledge sources, scoped memories, evaluation.
  // Literal collection routes precede the parametric /:id routes below.
  // Knowledge is workspace-scoped (personal workspace); memories and
  // evaluations hang off agents and resolve the workspace through the agent.
  // ---------------------------------------------------------------------------

  const workspaceForAgent = async (
    db: AgentDb, userId: string, agentId: string, res: Response,
  ): Promise<string | null> => {
    const workspaceId = await personalWorkspaceForAgent(db, userId, agentId);
    if (!workspaceId) {
      res.status(404).json({ ok: false, error: 'Agent not found.' });
      return null;
    }
    return workspaceId;
  };

  router.get('/knowledge-sources', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'knowledge list');
      sendConnectionOutcome(res, await listKnowledgeSources(db, userId, workspaceId), (rows) => {
        const payload: KnowledgeSourcesResponse = { ok: true, sources: rows.map(toKnowledgeSourceUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'knowledge list');
    }
  });

  router.post('/knowledge-sources', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createKnowledgeSourceBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Knowledge source details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'knowledge create');
      sendConnectionOutcome(res, await createKnowledgeSource(db, userId, workspaceId, body.data), (row) => {
        const payload: KnowledgeSourceResponse = { ok: true, source: toKnowledgeSourceUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'knowledge create');
    }
  });

  router.get('/knowledge-sources/:sourceId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'knowledge get');
      sendConnectionOutcome(res, await getKnowledgeSource(db, userId, workspaceId, pathParam(req, 'sourceId')), (row) => {
        const payload: KnowledgeSourceResponse = { ok: true, source: toKnowledgeSourceUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'knowledge get');
    }
  });

  // Binary payloads exceed the guards' 256kb JSON cap, so this route mounts
  // its own 2mb parser (the guards skip this path — see requestGuards).
  // Auth still runs first inside the handler before any body is trusted.
  router.post('/knowledge-sources/:sourceId/ingest', express.json({ limit: '2mb' }), async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = ingestKnowledgeBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Ingestion details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'knowledge ingest');
      const outcome = await ingestSource(db, userId, workspaceId, pathParam(req, 'sourceId'), body.data);
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: KnowledgeSourceResponse = { ok: true, source: toKnowledgeSourceUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      if (error instanceof UnsupportedKnowledgeKindError) {
        badBody(res, 'That document format is not supported.');
        return;
      }
      if (error instanceof KnowledgeExtractionError) {
        res.status(422).json({ ok: false, error: 'That document could not be read.' });
        return;
      }
      serverError(res, error, 'knowledge ingest');
    }
  });

  router.delete('/knowledge-sources/:sourceId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Knowledge delete details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await personalWorkspaceId(db, userId);
      if (!workspaceId) return serverError(res, new Error('workspace unavailable'), 'knowledge delete');
      sendConnectionOutcome(res, await deleteKnowledgeSource(db, userId, workspaceId, pathParam(req, 'sourceId')), (row) => {
        const payload: KnowledgeSourceResponse = { ok: true, source: toKnowledgeSourceUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'knowledge delete');
    }
  });

  router.get('/:agentId/memories', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listMemories(db, userId, workspaceId, pathParam(req, 'agentId')), (rows) => {
        const payload: MemoriesResponse = { ok: true, memories: rows.map(toMemoryUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'memory list');
    }
  });

  router.put('/:agentId/memories', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = putMemoryBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Memory details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await putMemory(db, userId, workspaceId, pathParam(req, 'agentId'), body.data), (row) => {
        const payload: MemoryResponse = { ok: true, memory: toMemoryUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'memory put');
    }
  });

  router.delete('/:agentId/memories/:key', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Memory delete details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await deleteMemory(db, userId, workspaceId, pathParam(req, 'agentId'), pathParam(req, 'key')), (row) => {
        const payload: MemoryResponse = { ok: true, memory: toMemoryUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'memory delete');
    }
  });

  router.get('/:agentId/evaluation-datasets', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listDatasets(db, userId, workspaceId, pathParam(req, 'agentId')), (rows) => {
        const payload: EvaluationDatasetsResponse = { ok: true, datasets: rows.map(toDatasetUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'dataset list');
    }
  });

  router.post('/:agentId/evaluation-datasets', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createDatasetBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Dataset details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await createDataset(db, userId, workspaceId, pathParam(req, 'agentId'), body.data), (row) => {
        const payload: EvaluationDatasetResponse = { ok: true, dataset: toDatasetUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'dataset create');
    }
  });

  router.delete('/:agentId/evaluation-datasets/:datasetId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Dataset delete details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await deleteDataset(db, userId, workspaceId, pathParam(req, 'datasetId')), (row) => {
        const payload: EvaluationDatasetResponse = { ok: true, dataset: toDatasetUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'dataset delete');
    }
  });

  router.get('/:agentId/evaluation-datasets/:datasetId/cases', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listCases(db, userId, workspaceId, pathParam(req, 'datasetId')), (rows) => {
        const payload: EvaluationCasesResponse = { ok: true, cases: rows.map(toCaseUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'case list');
    }
  });

  router.post('/:agentId/evaluation-datasets/:datasetId/cases', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createCaseBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Case details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await createCase(db, userId, workspaceId, pathParam(req, 'datasetId'), body.data), (row) => {
        const payload: EvaluationCaseResponse = { ok: true, case: toCaseUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'case create');
    }
  });

  router.post('/:agentId/evaluation-runs', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = runEvaluationBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Evaluation run details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      const outcome = await runEvaluation(db, runtimeFor(db), userId, workspaceId, {
        agentId: pathParam(req, 'agentId'),
        datasetId: body.data.datasetId,
        profileVersionId: body.data.profileVersionId,
        suiteId: body.data.suiteId,
      });
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: EvaluationRunResponse = { ok: true, run: toEvaluationRunUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'evaluation run');
    }
  });

  router.get('/:agentId/evaluation-runs/:runId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await getEvaluationRun(db, userId, workspaceId, pathParam(req, 'runId')), (row) => {
        const payload: EvaluationRunResponse = { ok: true, run: toEvaluationRunUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'evaluation run get');
    }
  });

  router.get('/:agentId/evaluation-runs/:runId/results', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listCaseResults(db, userId, workspaceId, pathParam(req, 'runId')), (rows) => {
        const payload: EvaluationResultsResponse = { ok: true, results: rows.map(toEvaluationResultUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'evaluation results');
    }
  });

  router.post('/:agentId/evaluation-comparisons', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = compareEvaluationsBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Comparison details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      const outcome = await compareProfileVersions(db, runtimeFor(db), userId, workspaceId, body.data);
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: EvaluationComparisonResponse = { ok: true, comparison: toComparisonUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'evaluation comparison');
    }
  });

  // D11: human review of a comparison's machine verdict.
  router.post('/:agentId/evaluation-comparisons/:comparisonId/review', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = reviewComparisonBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Review details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await reviewComparison(
        db, userId, workspaceId, pathParam(req, 'comparisonId'), body.data,
      ), (row) => {
        const payload: EvaluationComparisonResponse = { ok: true, comparison: toComparisonUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'comparison review');
    }
  });

  // D10: evaluation suites (dataset bindings under one pass threshold).
  router.get('/:agentId/evaluation-suites', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listSuites(db, userId, workspaceId, pathParam(req, 'agentId')), (rows) => {
        const payload: EvaluationSuitesResponse = { ok: true, suites: rows.map(toSuiteUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'suite list');
    }
  });

  router.post('/:agentId/evaluation-suites', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createSuiteBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Suite details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await createSuite(
        db, userId, workspaceId, pathParam(req, 'agentId'), body.data,
      ), (row) => {
        const payload: EvaluationSuiteResponse = { ok: true, suite: toSuiteUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'suite create');
    }
  });

  router.get('/:agentId/evaluation-suites/:suiteId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await getSuite(db, userId, workspaceId, pathParam(req, 'suiteId')), (row) => {
        const payload: EvaluationSuiteResponse = { ok: true, suite: toSuiteUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'suite load');
    }
  });

  router.put('/:agentId/evaluation-suites/:suiteId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = updateSuiteBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Suite details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await updateSuite(
        db, userId, workspaceId, pathParam(req, 'suiteId'), body.data,
      ), (row) => {
        const payload: EvaluationSuiteResponse = { ok: true, suite: toSuiteUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'suite update');
    }
  });

  router.delete('/:agentId/evaluation-suites/:suiteId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Suite delete details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await deleteSuite(db, userId, workspaceId, pathParam(req, 'suiteId')), (row) => {
        const payload: EvaluationSuiteResponse = { ok: true, suite: toSuiteUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'suite delete');
    }
  });

  router.get('/:agentId/marketplace-listings', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listListings(db, userId, workspaceId, pathParam(req, 'agentId')), (rows) => {
        const payload: MarketplaceListingsResponse = { ok: true, listings: rows.map(toListingUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace list');
    }
  });

  router.post('/:agentId/marketplace-listings', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createListingBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Listing details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await createListing(
        db, userId, workspaceId, { agentId: pathParam(req, 'agentId'), ...body.data },
      ), (row) => {
        const payload: MarketplaceListingResponse = { ok: true, listing: toListingUrl(row) };
        res.status(201).json(payload);
      }, { conflict: 'This version already has a marketplace listing.' });
    } catch (error) {
      serverError(res, error, 'marketplace create');
    }
  });

  router.get('/:agentId/marketplace-listings/:listingId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await getListing(db, userId, workspaceId, pathParam(req, 'listingId')), (row) => {
        const payload: MarketplaceListingResponse = { ok: true, listing: toListingUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace load');
    }
  });

  router.put('/:agentId/marketplace-listings/:listingId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = updateListingBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Listing details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await updateListing(
        db, userId, workspaceId, pathParam(req, 'listingId'), body.data,
      ), (row) => {
        const payload: MarketplaceListingResponse = { ok: true, listing: toListingUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace update');
    }
  });

  router.delete('/:agentId/marketplace-listings/:listingId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Listing delete details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await deleteListing(db, userId, workspaceId, pathParam(req, 'listingId')), () => {
        res.json({ ok: true });
      });
    } catch (error) {
      serverError(res, error, 'marketplace delete');
    }
  });

  router.post('/:agentId/marketplace-listings/:listingId/submit', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await submitListing(db, userId, workspaceId, pathParam(req, 'listingId')), (row) => {
        const payload: MarketplaceListingResponse = { ok: true, listing: toListingUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace submit');
    }
  });

  router.post('/:agentId/marketplace-listings/:listingId/withdraw', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await withdrawListing(db, userId, workspaceId, pathParam(req, 'listingId')), (row) => {
        const payload: MarketplaceListingResponse = { ok: true, listing: toListingUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace withdraw');
    }
  });

  router.post('/:agentId/marketplace-listings/:listingId/review', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = reviewListingBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Review details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await reviewListing(
        db, userId, workspaceId, pathParam(req, 'listingId'), body.data,
      ), (row) => {
        const payload: MarketplaceListingResponse = { ok: true, listing: toListingUrl(row) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace review');
    }
  });

  router.post('/:agentId/marketplace-listings/:listingId/clone', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'agentId'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await cloneListing(db, userId, workspaceId, pathParam(req, 'listingId')), (row) => {
        const payload: { ok: boolean; agent: AgentDetail } = { ok: true, agent: detail(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'marketplace clone');
    }
  });

  router.get('/:id', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await getAgent(database(), userId, pathParam(req, 'id')), (row) => {
        res.json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent load');
    }
  });

  router.put('/:id', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = saveBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Agent changes are invalid.');
      return;
    }
    const manifest = parseBodyManifest(res, body.data.manifest);
    if (!manifest) return;
    try {
      // A manifest whose `name` disagrees with the stored identity is still
      // saved as the draft; the route never trusts client-supplied tenancy.
      sendOutcome(res, await saveDraft(database(), userId, pathParam(req, 'id'), manifest, body.data.revision), (row) => {
        res.json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent save');
    }
  });

  router.post('/:id/publish', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = publishBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Publish details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await publishAgent(database(), userId, pathParam(req, 'id'), body.data.revision), ({ version }) => {
        res.status(201).json({ ok: true, version });
      });
    } catch (error) {
      serverError(res, error, 'agent publish');
    }
  });

  router.get('/:id/versions', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listVersions(database(), userId, pathParam(req, 'id')), (versions) => {
        const summaries: AgentVersionSummary[] = versions.map((v) => ({
          version: v.version,
          manifest: v.manifest,
          publishedAt: v.publishedAt.toISOString(),
        }));
        res.json({ ok: true, versions: summaries });
      });
    } catch (error) {
      serverError(res, error, 'agent versions');
    }
  });

  router.post('/:id/versions/:version/restore', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = restoreBodySchema.safeParse(req.body);
    const version = Number(pathParam(req, 'version'));
    if (!body.success || !Number.isInteger(version) || version <= 0) {
      badBody(res, 'Restore details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await restoreVersion(database(), userId, pathParam(req, 'id'), version, body.data.expectedRevision), (row) => {
        res.json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent restore');
    }
  });

  router.post('/:id/archive', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Archive details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await archiveAgent(database(), userId, pathParam(req, 'id')), () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'agent archive');
    }
  });

  // Deployment control plane (Plan 08, WS-09 mock core): plan → approve →
  // apply (verify-gated) → rollback / uninstall / reconcile. Literal
  // 'deployments' segment under /:id; actions are POSTs with strict bodies.
  router.post('/:id/deployments', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createDeploymentBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Deployment plan details are invalid.');
      return;
    }
    try {
      sendDeploymentOutcome(res, await planDeployment(database(), userId, pathParam(req, 'id'), {
        targetKind: body.data.targetKind,
        targetConfig: body.data.targetConfig ?? {},
        version: body.data.version,
        profileVersionId: body.data.profileVersionId ?? null,
        idempotencyKey: body.data.idempotencyKey,
      }, deploymentDeps()), (row) => {
        const payload: DeploymentResponse = { ok: true, deployment: deploymentJobSummary(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment plan');
    }
  });

  router.get('/:id/deployments', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendDeploymentOutcome(res, await listDeployments(database(), userId, pathParam(req, 'id')), (rows) => {
        const deployments: DeploymentListItem[] = rows.map((row: DeploymentListRow) => ({
          job: deploymentJobSummary(row.job),
          installation: row.installation ? deploymentInstallationSummary(row.installation) : null,
        }));
        const payload: DeploymentListResponse = { ok: true, deployments };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment list');
    }
  });

  router.get('/:id/deployments/:jobId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendDeploymentOutcome(res, await getDeployment(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'jobId'),
      ), (detail) => {
        const payload: DeploymentDetailResponse = { ok: true, deployment: deploymentDetailPayload(detail) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment load');
    }
  });

  router.post('/:id/deployments/:jobId/approve', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = deploymentDecisionBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Approval details are invalid.');
      return;
    }
    try {
      sendDeploymentOutcome(res, await approveDeployment(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'jobId'), body.data, deploymentDeps(),
      ), (row) => {
        const payload: DeploymentApprovalResponse = { ok: true, approval: deploymentApprovalSummary(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment approve');
    }
  });

  router.post('/:id/deployments/:jobId/apply', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Deployment apply details are invalid.');
      return;
    }
    try {
      sendDeploymentOutcome(res, await applyDeployment(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'jobId'), deploymentDeps(),
      ), (detail) => {
        const payload: DeploymentDetailResponse = { ok: true, deployment: deploymentDetailPayload(detail) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment apply');
    }
  });

  router.post('/:id/deployments/:jobId/rollback', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Deployment rollback details are invalid.');
      return;
    }
    try {
      sendDeploymentOutcome(res, await rollbackDeployment(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'jobId'), deploymentDeps(),
      ), (detail) => {
        const payload: DeploymentDetailResponse = { ok: true, deployment: deploymentDetailPayload(detail) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment rollback');
    }
  });

  router.post('/:id/deployments/:jobId/uninstall', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Deployment uninstall details are invalid.');
      return;
    }
    try {
      sendDeploymentOutcome(res, await uninstallDeployment(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'jobId'), deploymentDeps(),
      ), (detail) => {
        const payload: DeploymentDetailResponse = { ok: true, deployment: deploymentDetailPayload(detail) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment uninstall');
    }
  });

  router.post('/:id/deployments/:jobId/reconcile', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Deployment reconcile details are invalid.');
      return;
    }
    try {
      sendDeploymentOutcome(res, await reconcileDeployment(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'jobId'), deploymentDeps(),
      ), (report) => {
        const summary: DeploymentReconcileReport = {
          jobId: report.jobId,
          installationId: report.installationId,
          jobState: report.jobState,
          installationState: report.installationState,
          inSync: report.inSync,
          drift: report.drift,
        };
        const payload: DeploymentReconcileResponse = { ok: true, reconcile: summary };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'deployment reconcile');
    }
  });

  // Observability & governance (Plan 09, WS-10 mock core): derived
  // traces, ledger-computed metrics, threshold alerts, audit view,
  // retention purge, export bundle, owner-only erasure. Literal
  // 'observability' segment under /:id; mutations are POSTs with
  // strict bodies.
  router.get('/:id/observability/metrics', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const rawWindow = Number.parseInt(String(req.query['windowHours'] ?? ''), 10);
      const outcome = await getAgentMetrics(database(), userId, pathParam(req, 'id'), {
        ...observabilityDeps(),
        windowHours: Number.isFinite(rawWindow) ? rawWindow : undefined,
      });
      sendObservabilityOutcome(res, outcome, (metrics) => {
        const payload: MetricsResponse = { ok: true, metrics };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability metrics');
    }
  });

  router.get('/:id/observability/traces/:runId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendObservabilityOutcome(res, await getRunTrace(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'runId'),
      ), (trace) => {
        const payload: TraceResponse = { ok: true, trace };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability trace');
    }
  });

  router.get('/:id/observability/audit', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const rawLimit = Number.parseInt(String(req.query['limit'] ?? ''), 10);
      sendObservabilityOutcome(res, await listAgentAudit(
        database(), userId, pathParam(req, 'id'),
        { limit: Number.isFinite(rawLimit) ? rawLimit : undefined },
      ), (audit) => {
        const payload: AuditResponse = { ok: true, audit };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability audit');
    }
  });

  router.get('/:id/observability/alerts', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendObservabilityOutcome(res, await listAlerts(database(), userId, pathParam(req, 'id')), (alerts) => {
        const payload: AlertsResponse = { ok: true, alerts };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability alerts');
    }
  });

  router.post('/:id/observability/alerts/evaluate', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Alert evaluation details are invalid.');
      return;
    }
    try {
      const rawWindow = Number.parseInt(String(req.query['windowHours'] ?? ''), 10);
      sendObservabilityOutcome(res, await evaluateAlerts(database(), userId, pathParam(req, 'id'), {
        ...observabilityDeps(),
        windowHours: Number.isFinite(rawWindow) ? rawWindow : undefined,
      }), (evaluation) => {
        const payload: AlertEvaluationResponse = { ok: true, evaluation };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability alert evaluation');
    }
  });

  router.post('/:id/observability/alerts/:alertId/ack', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Alert acknowledgement details are invalid.');
      return;
    }
    try {
      sendObservabilityOutcome(res, await acknowledgeAlert(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'alertId'), observabilityDeps(),
      ), (alert) => {
        const payload: AlertResponse = { ok: true, alert };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability alert acknowledgement');
    }
  });

  router.post('/:id/observability/retention/purge', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = retentionBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Retention details are invalid.');
      return;
    }
    try {
      sendObservabilityOutcome(res, await purgeRetention(
        database(), userId, pathParam(req, 'id'),
        { ...observabilityDeps(), retentionDays: body.data.retentionDays },
      ), (retention) => {
        const payload: RetentionResponse = { ok: true, retention };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability retention purge');
    }
  });

  router.get('/:id/observability/alert-routes', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'id'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await listAlertNotificationRoutes(db, userId, workspaceId), (rows) => {
        const payload: AlertNotificationRoutesResponse = { ok: true, routes: rows.map(toAlertRouteUrl) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'alert route list');
    }
  });

  router.post('/:id/observability/alert-routes', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createAlertRouteBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Alert route details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'id'), res);
      if (!workspaceId) return;
      const outcome = await createAlertNotificationRoute(db, userId, workspaceId, body.data);
      if (outcome.kind === 'invalid') {
        res.status(422).json({
          ok: false,
          error: outcome.issues.map((issue) => issue.message).join('; ') || 'Alert route is invalid.',
        });
        return;
      }
      sendConnectionOutcome(res, outcome, (row) => {
        const payload: AlertNotificationRouteResponse = { ok: true, route: toAlertRouteUrl(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'alert route create');
    }
  });

  router.delete('/:id/observability/alert-routes/:routeId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Alert route delete details are invalid.');
      return;
    }
    try {
      const db = database();
      const workspaceId = await workspaceForAgent(db, userId, pathParam(req, 'id'), res);
      if (!workspaceId) return;
      sendConnectionOutcome(res, await deleteAlertNotificationRoute(
        db, userId, workspaceId, pathParam(req, 'routeId'),
      ), () => {
        res.json({ ok: true });
      });
    } catch (error) {
      serverError(res, error, 'alert route delete');
    }
  });

  router.get('/:id/observability/export', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendObservabilityOutcome(res, await exportAgent(
        database(), userId, pathParam(req, 'id'), observabilityDeps(),
      ), (bundle) => {
        const payload: ExportResponse = { ok: true, bundle };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability export');
    }
  });

  router.post('/:id/observability/erase', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = eraseBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Erasure confirmation is invalid.');
      return;
    }
    try {
      sendObservabilityOutcome(res, await eraseAgent(
        database(), userId, pathParam(req, 'id'), body.data.confirm, observabilityDeps(),
      ), (erasure) => {
        const payload: ErasureResponse = { ok: true, erasure };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'observability erasure');
    }
  });

  router.post('/:id/profiles', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = profileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Profile details are invalid.');
      return;
    }
    try {
      const outcome = await createProfile(database(), userId, pathParam(req, 'id'), body.data);
      sendProfileOutcome(res, outcome, (row) => {
        const payload: ProfileResponse = { ok: true, profile: profileSummary(row) };
        res.status(201).json(payload);
      }, { conflict: 'A profile with this name already exists.' });
    } catch (error) {
      serverError(res, error, 'profile create');
    }
  });

  router.get('/:id/profiles', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listProfiles(database(), userId, pathParam(req, 'id')), (rows) => {
        const payload: ProfileListResponse = { ok: true, profiles: rows.map(profileSummary) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile list');
    }
  });

  router.put('/:id/profiles/:profileId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = profileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Profile details are invalid.');
      return;
    }
    try {
      sendProfileOutcome(res, await renameProfile(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), body.data), (row) => {
        const payload: ProfileResponse = { ok: true, profile: profileSummary(row) };
        res.json(payload);
      }, { conflict: 'A profile with this name already exists.' });
    } catch (error) {
      serverError(res, error, 'profile rename');
    }
  });

  router.delete('/:id/profiles/:profileId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Profile details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await softDeleteProfile(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId')), () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'profile delete');
    }
  });

  router.post('/:id/profiles/:profileId/versions', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Profile snapshot details are invalid.');
      return;
    }
    try {
      const outcome = await snapshotProfileVersion(
        database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), mcpPinResolver(),
      );
      sendProfileOutcome(res, outcome, (row) => {
        const payload: ProfileVersionResponse = { ok: true, profileVersion: profileVersionSummary(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile snapshot');
    }
  });

  router.get('/:id/profiles/:profileId/versions', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listProfileVersions(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId')), (rows) => {
        const payload: ProfileVersionsResponse = { ok: true, versions: rows.map(profileVersionSummary) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile versions');
    }
  });

  router.post('/:id/profiles/:profileId/pins', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = pinBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Pin details are invalid.');
      return;
    }
    try {
      sendProfileOutcome(res, await createPin(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), body.data.versionId, body.data.purpose), (row) => {
        const payload: PinResponse = { ok: true, pin: pinSummary(row) };
        res.status(201).json(payload);
      }, { conflict: 'This version is already pinned for that purpose.' });
    } catch (error) {
      serverError(res, error, 'profile pin create');
    }
  });

  router.get('/:id/profiles/:profileId/pins', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listPins(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId')), (rows) => {
        const payload: PinsResponse = { ok: true, pins: rows.map(pinSummary) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile pin list');
    }
  });

  router.delete('/:id/profiles/:profileId/pins/:pinId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Pin details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await deletePin(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), pathParam(req, 'pinId')), () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'profile pin delete');
    }
  });

  // D16: A2A pilot — allowlisted Agent Card + message/send onto the run
  // machinery. Disabled unless A2A_PILOT=1; see a2a-pilot-decision.md.
  router.get('/:id/agent-card.json', async (req: Request, res: Response) => {
    if (!a2aPilotEnabled()) {
      res.status(404).json({ ok: false, error: 'Not found.' });
      return;
    }
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const dbh = database();
      const agentId = pathParam(req, 'id');
      const agentOutcome = await getAgent(dbh, userId, agentId);
      if (agentOutcome.kind !== 'ok') {
        res.status(404).json({ ok: false, error: 'Not found.' });
        return;
      }
      const agent = agentOutcome.value;
      if (agent.latestVersion === null) {
        res.status(404).json({ ok: false, error: 'Not found.' });
        return;
      }
      const latestVersion = agent.latestVersion;
      const manifest = await getVersionManifest(dbh, agentId, latestVersion);
      if (!manifest) {
        res.status(404).json({ ok: false, error: 'Not found.' });
        return;
      }
      res.json(buildAgentCard({
        agentId, name: manifest.name, latestVersion, manifest,
      }));
    } catch (error) {
      serverError(res, error, 'agent card');
    }
  });

  router.post('/:id/a2a/messages', async (req: Request, res: Response) => {
    if (!a2aPilotEnabled()) {
      res.status(404).json({ ok: false, error: 'Not found.' });
      return;
    }
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const rpcId = (req.body as { id?: unknown } | null)?.id ?? null;
    const rpcError = (code: number, message: string) => {
      res.json({ jsonrpc: '2.0', id: rpcId, error: { code, message } });
    };
    const parsed = parseA2AMessageSend(req.body);
    if (parsed.kind === 'invalid') {
      const method = (req.body as { method?: unknown } | null)?.method;
      rpcError(method !== 'message/send' ? -32601 : -32602, parsed.message);
      return;
    }
    const agentId = pathParam(req, 'id');
    try {
      const dbh = database();
      const agentOutcome = await getAgent(dbh, userId, agentId);
      if (agentOutcome.kind !== 'ok') {
        rpcError(-32004, 'Agent not available.');
        return;
      }
      const agent = agentOutcome.value;
      if (agent.latestVersion === null) {
        rpcError(-32004, 'Agent not available.');
        return;
      }
      const latestVersion = agent.latestVersion;
      if (agent.role === 'viewer') {
        res.status(403).json({ ok: false, error: 'Your role cannot run this agent.' });
        return;
      }
      const manifest = await getVersionManifest(dbh, agentId, latestVersion);
      if (!manifest || checkManifest(manifest).length > 0) {
        rpcError(-32004, 'Agent not available.');
        return;
      }
      const trigger = manifest.workflow.nodes.find(
        (node): node is Extract<AgentNode, { kind: 'trigger' }> => node.kind === 'trigger',
      );
      if (!trigger) {
        rpcError(-32004, 'Agent not available.');
        return;
      }
      if (trigger.config.inputKeys.length > 1) {
        rpcError(-32602, 'The A2A pilot supports agents with a single text input.');
        return;
      }
      const input: Record<string, string> = trigger.config.inputKeys.length === 1
        ? { [trigger.config.inputKeys[0]]: parsed.value.text }
        : {};
      const started = await dbh.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${agent.workspaceId}))`);
        if ((await countA2ARunsLastHour(tx, agent.workspaceId, new Date())) >= A2A_MAX_RUNS_PER_HOUR) {
          return { kind: 'budget' as const };
        }
        const active = await countActiveRuns(tx, agent.workspaceId);
        if (active >= MAX_ACTIVE_RUNS_PER_WORKSPACE) return { kind: 'limit' as const };
        const runId = await startRun(runtimeFor(tx), {
          workspaceId: agent.workspaceId,
          agentId,
          version: latestVersion,
          manifest,
          startedBy: `a2a:${userId}`,
          input,
        });
        await insertRunAudit(tx, {
          workspaceId: agent.workspaceId,
          actorId: `a2a:${userId}`,
          action: 'a2a.message_received',
          runId,
          detail: {
            agentId,
            traceparent: parsed.value.traceparent,
            messageId: parsed.value.messageId,
          },
        });
        return { kind: 'ok' as const, runId };
      });
      if (started.kind === 'budget') {
        rpcError(-32029, 'A2A pilot budget exceeded for this workspace.');
        return;
      }
      if (started.kind === 'limit') {
        rpcError(-32029, 'This workspace has reached its active run limit.');
        return;
      }
      await advanceRun(runtimeFor(dbh), started.runId);
      res.json({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          kind: 'task',
          id: started.runId,
          contextId: agentId,
          status: { state: 'submitted' },
        },
      });
    } catch (error) {
      serverError(res, error, 'a2a message');
    }
  });

  router.post('/:id/runs', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createRunBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Run details are invalid.');
      return;
    }
    const agentId = pathParam(req, 'id');
    try {
      const dbh = database();
      const agentOutcome = await getAgent(dbh, userId, agentId);
      if (agentOutcome.kind !== 'ok') {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      const agent = agentOutcome.value;
      if (agent.role === 'viewer') {
        res.status(403).json({ ok: false, error: 'Your role cannot run this agent.' });
        return;
      }
      // Slice B idempotency fast path: a keyed retry replays the original
      // run (200) without re-validating the manifest or starting a second
      // run. The authoritative check repeats inside the advisory-locked
      // transaction below, so concurrent retries still create exactly one.
      const idempotencyKey = body.data.idempotencyKey ?? null;
      if (idempotencyKey) {
        const existing = await findRunByIdempotencyKey(dbh, agent.workspaceId, idempotencyKey);
        if (existing && existing.agentId !== agentId) {
          res.status(409).json({ ok: false, error: 'That idempotency key was already used for a different request.' });
          return;
        }
        if (existing) {
          const run = await loadRunDetail(dbh, existing.id);
          res.status(200).json({ ok: true, run });
          return;
        }
      }
      let manifest = agent.manifest;
      let version: number | null = null;
      if (body.data.version !== undefined) {
        const snapshot = await getVersionManifest(dbh, agentId, body.data.version);
        if (!snapshot) {
          res.status(404).json({ ok: false, error: 'Version not found.' });
          return;
        }
        manifest = snapshot;
        version = body.data.version;
      }
      let profilePin: { id: string; manifestDigest: string } | null = null;
      if (body.data.profileVersionId !== undefined) {
        profilePin = await resolveProfileVersionForAgent(dbh, agentId, body.data.profileVersionId);
        if (!profilePin) {
          res.status(404).json({ ok: false, error: 'Profile version not found.' });
          return;
        }
      }
      const issues = checkManifest(manifest);
      if (issues.length > 0) {
        res.status(422).json({ ok: false, error: 'This agent cannot be run yet.', issues });
        return;
      }
      const trigger = manifest.workflow.nodes.find(
        (node): node is Extract<AgentNode, { kind: 'trigger' }> => node.kind === 'trigger',
      );
      if (!trigger) {
        res.status(422).json({ ok: false, error: 'This agent cannot be run yet.' });
        return;
      }
      const expectedKeys = new Set(trigger.config.inputKeys);
      const providedKeys = Object.keys(body.data.input);
      if (providedKeys.length !== expectedKeys.size || providedKeys.some((key) => !expectedKeys.has(key))) {
        badBody(res, 'Run input must match the agent trigger fields.');
        return;
      }
      // The active-run count and the insert share one advisory-locked
      // transaction, so parallel starts cannot overshoot the limit.
      const started = await dbh.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${agent.workspaceId}))`);
        if (idempotencyKey) {
          const existing = await findRunByIdempotencyKey(tx, agent.workspaceId, idempotencyKey);
          if (existing?.agentId === agentId) return { kind: 'replay' as const, runId: existing.id };
          if (existing) return { kind: 'conflict' as const };
        }
        const active = await countActiveRuns(tx, agent.workspaceId);
        if (active >= MAX_ACTIVE_RUNS_PER_WORKSPACE) return { kind: 'limit' as const };
        const runId = await startRun(runtimeFor(tx), {
          workspaceId: agent.workspaceId,
          agentId,
          version,
          manifest,
          startedBy: userId,
          input: body.data.input,
          profileVersionId: profilePin?.id ?? null,
          manifestDigest: profilePin?.manifestDigest ?? null,
          idempotencyKey,
        });
        // Read back the pin runtime actually stored: without an explicit
        // profileVersionId it auto-pins latest/auto-creates Default (D4).
        const created = await getRunRecord(tx, runId);
        await insertRunAudit(tx, {
          workspaceId: agent.workspaceId,
          actorId: userId,
          action: 'run.started',
          runId,
          detail: { agentId, version, profileVersionId: created?.profileVersionId ?? profilePin?.id ?? null },
        });
        return { kind: 'ok' as const, runId };
      });
      if (started.kind === 'limit') {
        res.status(429).json({ ok: false, error: 'This workspace has reached its active run limit.' });
        return;
      }
      if (started.kind === 'conflict') {
        res.status(409).json({ ok: false, error: 'That idempotency key was already used for a different request.' });
        return;
      }
      // The stub finishes in milliseconds, so the run advances inside the request.
      await advanceRun(runtimeFor(dbh), started.runId);
      const run = await loadRunDetail(dbh, started.runId);
      res.status(started.kind === 'replay' ? 200 : 201).json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'run start');
    }
  });

  router.get('/:id/runs', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const dbh = database();
      const agentId = pathParam(req, 'id');
      const agentOutcome = await getAgent(dbh, userId, agentId);
      if (agentOutcome.kind !== 'ok') {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      const records = await listRunsForAgent(dbh, agentId, 20);
      const runs: RunSummary[] = [];
      for (const record of records) {
        const detail = await loadRunDetail(dbh, record.id);
        if (detail) runs.push(stripRunEvents(detail));
      }
      res.json({ ok: true, runs });
    } catch (error) {
      serverError(res, error, 'run list');
    }
  });

  router.get('/:id/runs/:runId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    try {
      const dbh = database();
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
      const { record } = loaded;
      if (
        record.status === 'running'
        && record.leaseUntil
        && record.leaseUntil.getTime() <= currentTime().getTime()
      ) {
        await advanceRun(runtimeFor(dbh), runId);
      }
      const run = await loadRunDetail(dbh, runId);
      res.json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'run load');
    }
  });

  // Run-events tail (Plan 06, WS-06): replays events in seq order, then
  // keeps polling while the run is live (`waiting_approval` included) until
  // the run reaches a terminal status, the client disconnects, or the hard
  // cap elapses. Tenancy/auth failures resolve as JSON 404 *before* SSE
  // headers, exactly like the detail route. Lease-expired running runs are
  // advanced first, mirroring the detail route's lazy advance.
  router.get('/:id/runs/:runId/events/stream', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    const dbh = database();
    try {
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
    } catch (error) {
      serverError(res, error, 'run events stream load');
      return;
    }

    beginSse(res);
    let cancelled = false;
    req.on('close', () => {
      cancelled = true;
    });
    const deadline = Date.now() + runStreamMaxMs;
    let lastSeq = 0;
    try {
      for (;;) {
        let record = await getRunRecord(dbh, runId);
        if (!record) {
          res.write(encodeSseFrame({ type: 'error', message: 'Run not found.' }));
          break;
        }
        if (
          record.status === 'running'
          && record.leaseUntil
          && record.leaseUntil.getTime() <= currentTime().getTime()
        ) {
          await advanceRun(runtimeFor(dbh), runId);
          record = (await getRunRecord(dbh, runId)) ?? record;
        }
        const events = await listRunEvents(dbh, runId);
        for (const event of events) {
          if (event.seq <= lastSeq) continue;
          lastSeq = event.seq;
          res.write(encodeSseFrame({
            type: 'event',
            event: {
              seq: event.seq,
              type: event.type,
              nodeId: event.nodeId,
              detail: event.detail,
              at: event.at.toISOString(),
            },
          }));
        }
        if (TERMINAL_RUN_STATUSES.has(record.status)) {
          res.write(encodeSseFrame({ type: 'complete', status: record.status }));
          break;
        }
        if (cancelled || res.writableEnded || Date.now() >= deadline) break;
        await sleepMs(runStreamPollMs);
        if (cancelled || res.writableEnded) break;
      }
    } catch (error) {
      if (!cancelled) {
        logger.error({ error }, '[agents] run events stream failed');
        if (!res.writableEnded) {
          res.write(encodeSseFrame({ type: 'error', message: 'Run event stream failed.' }));
        }
      }
    }
    if (!res.writableEnded) res.end();
  });

  router.post('/:id/runs/:runId/approvals/:approvalId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = decisionBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Decision details are invalid.');
      return;
    }
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    const approvalId = pathParam(req, 'approvalId');
    try {
      const dbh = database();
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
      const approval = await getApprovalById(dbh, approvalId);
      if (!approval || approval.runId !== runId) {
        res.status(404).json({ ok: false, error: 'Approval not found.' });
        return;
      }
      const approverRoles: readonly string[] = loaded.record.manifest.permissions.approverRoles;
      if (!approverRoles.includes(loaded.agent.role)) {
        res.status(403).json({ ok: false, error: 'Your role cannot decide approvals for this agent.' });
        return;
      }
      const outcome = await decideApproval(runtimeFor(dbh), {
        runId, approvalId, userId, decision: body.data.decision,
      });
      if (outcome !== 'ok') {
        res.status(409).json({ ok: false, error: 'This approval can no longer be decided.' });
        return;
      }
      await insertRunAudit(dbh, {
        workspaceId: loaded.agent.workspaceId,
        actorId: userId,
        action: 'run.approval_decided',
        runId,
        detail: { agentId, approvalId, decision: body.data.decision },
      });
      await advanceRun(runtimeFor(dbh), runId);
      const run = await loadRunDetail(dbh, runId);
      res.json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'approval decision');
    }
  });

  router.post('/:id/runs/:runId/cancel', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Cancel details are invalid.');
      return;
    }
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    try {
      const dbh = database();
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
      const outcome = await cancelRun(runtimeFor(dbh), runId);
      if (outcome !== 'ok') {
        res.status(409).json({ ok: false, error: 'This run can no longer be cancelled.' });
        return;
      }
      await insertRunAudit(dbh, {
        workspaceId: loaded.agent.workspaceId,
        actorId: userId,
        action: 'run.cancelled',
        runId,
        detail: { agentId },
      });
      const run = await loadRunDetail(dbh, runId);
      res.json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'run cancel');
    }
  });


  return router;
}
