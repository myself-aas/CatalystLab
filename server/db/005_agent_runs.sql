-- Agent platform simulation runs, events, tool calls and approvals (Plan 01, Task 9).
-- Additive only: no existing table is altered or dropped. Safe to run repeatedly
-- (scripts/migrate-db.mjs reruns every file), so every statement is idempotent.

CREATE TABLE IF NOT EXISTS public.execution_runs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  version integer CHECK (version IS NULL OR version > 0),
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object'),
  mode text NOT NULL CHECK (mode = 'simulation'),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'waiting_approval', 'succeeded', 'failed', 'cancelled')),
  current_node_id text,
  state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(state) = 'object'),
  steps integer NOT NULL DEFAULT 0 CHECK (steps >= 0),
  tokens_used integer NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  error_code text CHECK (error_code IS NULL OR error_code IN (
    'missing_value', 'tool_failed', 'model_failed', 'outcome_unknown',
    'step_limit', 'token_limit', 'approval_expired', 'approval_mismatch'
  )),
  error_message text,
  output text,
  lease_token text,
  lease_until timestamptz,
  started_by text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS execution_runs_workspace_status_idx
  ON public.execution_runs (workspace_id, status);

CREATE INDEX IF NOT EXISTS execution_runs_agent_started_at_idx
  ON public.execution_runs (agent_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.run_events (
  run_id text NOT NULL REFERENCES public.execution_runs (id) ON DELETE RESTRICT,
  seq integer NOT NULL CHECK (seq > 0),
  type text NOT NULL CHECK (type IN (
    'step_started', 'step_finished', 'tool_retry',
    'approval_requested', 'approval_decided', 'run_finished'
  )),
  node_id text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE IF NOT EXISTS public.run_tool_calls (
  idempotency_key text PRIMARY KEY,
  run_id text NOT NULL REFERENCES public.execution_runs (id) ON DELETE RESTRICT,
  node_id text NOT NULL,
  tool_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('started', 'succeeded', 'failed')),
  result text,
  input_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS run_tool_calls_run_id_idx
  ON public.run_tool_calls (run_id);

CREATE TABLE IF NOT EXISTS public.approvals (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES public.execution_runs (id) ON DELETE RESTRICT,
  node_id text NOT NULL,
  input_hash text NOT NULL,
  summary text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')),
  expires_at timestamptz NOT NULL,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approvals_run_node_unique UNIQUE (run_id, node_id)
);
