-- Alert notification routing (D13, Plan 09 deferral) — paired with the
-- D12 maintenance sweeps. Additive only; safe to rerun (migrate-db.mjs
-- reruns every file), so every statement is idempotent.
--
-- evaluateAlerts (013) records occurrences; until now nothing routed
-- them anywhere. A route says "occurrences at or above this severity
-- in this workspace go to this destination". When an occurrence fires
-- or resolves, one delivery row per matching route is written in the
-- same transaction; the maintenance worker delivers them with the
-- same claim/retry/dead-letter discipline as the deployment outbox
-- (D8): attempts + exponential backoff via next_attempt_at, then
-- dead-letter. Channels: 'audit' (ledger record) and 'webhook'
-- (SSRF-guarded POST to the destination URL).

CREATE TABLE IF NOT EXISTS public.alert_notification_routes (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  label varchar(80) NOT NULL,
  channel varchar(20) NOT NULL
    CHECK (channel IN ('audit', 'webhook')),
  destination text NOT NULL DEFAULT '',
  min_severity varchar(20) NOT NULL DEFAULT 'warning'
    CHECK (min_severity IN ('warning', 'critical')),
  enabled boolean NOT NULL DEFAULT true,
  created_by text NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS alert_notification_routes_workspace_idx
  ON public.alert_notification_routes (workspace_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.alert_notification_deliveries (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  occurrence_id text NOT NULL REFERENCES public.alert_occurrences (id) ON DELETE RESTRICT,
  route_id text NOT NULL REFERENCES public.alert_notification_routes (id) ON DELETE RESTRICT,
  event varchar(20) NOT NULL
    CHECK (event IN ('firing', 'resolved')),
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivered', 'failed', 'dead')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS alert_notification_deliveries_due_idx
  ON public.alert_notification_deliveries (next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed');
