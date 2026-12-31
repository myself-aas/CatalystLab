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
