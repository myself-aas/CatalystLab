-- Deployment control-plane ledger — deployment jobs, plan steps,
-- hash-bound approvals, installations, and the transactional outbox
-- (Plan 08, master WS-09 mock core; spec A9/A10 adapted to Postgres).
-- Additive only: five new tables, no existing table is altered. Safe to
-- run repeatedly (scripts/migrate-db.mjs reruns every file), so every
-- statement is idempotent.
--
-- No job reaches `active` without its verify step succeeding; approvals
-- bind the immutable plan hash; (workspace_id, idempotency_key) makes
-- plan creation replay-safe. Adapters are deterministic simulations in
-- this core — artifacts are descriptors/snippets, never live installs.
-- See docs/architecture/deployment-decision.md.

CREATE TABLE IF NOT EXISTS public.deployment_jobs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  version integer NOT NULL,
  profile_version_id text REFERENCES public.agent_profile_versions (id) ON DELETE RESTRICT,
  target_kind text NOT NULL
    CHECK (target_kind IN ('website_widget', 'rest_webhook', 'docker')),
  target_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  state text NOT NULL DEFAULT 'planned'
    CHECK (state IN ('planned', 'applying', 'verifying', 'active', 'failed', 'rolled_back', 'uninstalled', 'superseded')),
  idempotency_key text NOT NULL,
  plan_hash text NOT NULL,
  manifest_digest text NOT NULL,
  adapter_version text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deployment_jobs_idempotency_unique UNIQUE (workspace_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS deployment_jobs_agent_created_at_idx
  ON public.deployment_jobs (agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS deployment_jobs_workspace_state_idx
  ON public.deployment_jobs (workspace_id, state);

CREATE TABLE IF NOT EXISTS public.deployment_steps (
  id text PRIMARY KEY,
  job_id text NOT NULL REFERENCES public.deployment_jobs (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  step_order integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('preflight', 'apply', 'verify', 'rollback')),
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'running', 'succeeded', 'failed')),
  attempt integer NOT NULL DEFAULT 0,
  external_id text,
  result_digest text,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deployment_steps_job_order_unique UNIQUE (job_id, step_order)
);

CREATE INDEX IF NOT EXISTS deployment_steps_job_order_idx
  ON public.deployment_steps (job_id, step_order);

CREATE TABLE IF NOT EXISTS public.deployment_approvals (
  id text PRIMARY KEY,
  job_id text NOT NULL REFERENCES public.deployment_jobs (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  scope_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deployment_approvals_job_created_at_idx
  ON public.deployment_approvals (job_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.deployment_installations (
  id text PRIMARY KEY,
  job_id text NOT NULL REFERENCES public.deployment_jobs (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  target_kind text NOT NULL
    CHECK (target_kind IN ('website_widget', 'rest_webhook', 'docker')),
  destination_external_id text NOT NULL,
  artifact text NOT NULL,
  artifact_digest text NOT NULL,
  manifest_digest text NOT NULL,
  version integer NOT NULL,
  state text NOT NULL DEFAULT 'verifying'
    CHECK (state IN ('verifying', 'active', 'superseded', 'failed', 'rolled_back', 'uninstalled')),
  health_state text NOT NULL DEFAULT 'unknown'
    CHECK (health_state IN ('unknown', 'healthy', 'unhealthy')),
  last_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deployment_installations_job_unique UNIQUE (job_id)
);

CREATE INDEX IF NOT EXISTS deployment_installations_agent_target_state_idx
  ON public.deployment_installations (workspace_id, agent_id, target_kind, state);

CREATE TABLE IF NOT EXISTS public.deployment_outbox (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  aggregate_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deployment_outbox_aggregate_created_at_idx
  ON public.deployment_outbox (aggregate_id, created_at);
