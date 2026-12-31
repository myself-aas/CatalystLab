-- Alert occurrences — the persisted record of observability rules
-- firing (Plan 09, master WS-10 mock core). Additive only: one new
-- table, idempotent like every migration in this directory.
--
-- Rules are evaluated on read over ledger-derived metrics (no new
-- telemetry pipeline); evaluateAlerts writes one row per firing rule
-- that is not already open, resolves rows when the condition clears,
-- and operators acknowledge via acknowledged_by/at. Evidence carries
-- the metric values that fired the rule — alerts cite their numbers.
-- See docs/architecture/observability-decision.md and
-- docs/operations/observability.md.

CREATE TABLE IF NOT EXISTS public.alert_occurrences (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  rule_id text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('warning', 'critical')),
  state text NOT NULL DEFAULT 'firing'
    CHECK (state IN ('firing', 'acknowledged', 'resolved')),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  value numeric NOT NULL,
  threshold numeric NOT NULL,
  acknowledged_by text,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS alert_occurrences_agent_created_at_idx
  ON public.alert_occurrences (agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS alert_occurrences_workspace_state_idx
  ON public.alert_occurrences (workspace_id, state);
