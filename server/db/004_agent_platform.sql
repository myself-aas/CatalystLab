-- Agent platform tenancy, agents, immutable versions and audit events (Plan 01, Task 7).
-- Additive only: no existing table is altered or dropped. Safe to run repeatedly
-- (scripts/migrate-db.mjs reruns every file), so every statement is idempotent.

CREATE TABLE IF NOT EXISTS public.organizations (
  id text PRIMARY KEY,
  name text NOT NULL,
  personal_owner_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspaces (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations (id) ON DELETE RESTRICT,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.memberships (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT memberships_workspace_user_unique UNIQUE (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS memberships_user_id_idx
  ON public.memberships (user_id);

CREATE TABLE IF NOT EXISTS public.agents (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  name varchar(80) NOT NULL,
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  latest_version integer CHECK (latest_version IS NULL OR latest_version > 0),
  archived_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agents_workspace_updated_at_idx
  ON public.agents (workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_versions (
  id text PRIMARY KEY,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object'),
  published_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_versions_agent_version_unique UNIQUE (agent_id, version)
);

CREATE TABLE IF NOT EXISTS public.audit_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_workspace_created_at_idx
  ON public.audit_events (workspace_id, created_at DESC);

-- Published versions and audit rows are immutable: UPDATE and DELETE always fail.
CREATE OR REPLACE FUNCTION public.reject_immutable_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS agent_versions_immutable ON public.agent_versions;
CREATE TRIGGER agent_versions_immutable
  BEFORE UPDATE OR DELETE ON public.agent_versions
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_change();

DROP TRIGGER IF EXISTS audit_events_immutable ON public.audit_events;
CREATE TRIGGER audit_events_immutable
  BEFORE UPDATE OR DELETE ON public.audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_change();
