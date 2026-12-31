-- Immutable execution profiles (Plan 03b, master annex A3).
-- Additive only: new profile tables plus two nullable pin columns on
-- execution_runs. Safe to run repeatedly (scripts/migrate-db.mjs reruns
-- every file), so every statement is idempotent.
--
-- A profile identity is mutable (rename, soft-delete); each profile
-- version is an immutable snapshot of the agent's latest published
-- version + manifest digest + capability-grant snapshot + config hash.
-- profile_version_id on runs stays nullable until a backfill migration
-- can tighten it (see docs/architecture/execution-profiles-decision.md).

CREATE TABLE IF NOT EXISTS public.agent_profiles (
  id text PRIMARY KEY,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  name varchar(80) NOT NULL,
  description text NOT NULL DEFAULT '',
  latest_version_id text,
  created_by text NOT NULL,
  deleted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_profiles_agent_created_at_idx
  ON public.agent_profiles (agent_id, created_at DESC);

-- One active (non-deleted) profile name per agent, case-insensitive.
CREATE UNIQUE INDEX IF NOT EXISTS agent_profiles_active_name_unique
  ON public.agent_profiles (agent_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.agent_profile_versions (
  id text PRIMARY KEY,
  profile_id text NOT NULL REFERENCES public.agent_profiles (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  worker_type text NOT NULL,
  model_provider text NOT NULL,
  model_id text NOT NULL,
  agent_version integer NOT NULL CHECK (agent_version > 0),
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object'),
  manifest_digest text NOT NULL,
  grants jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(grants) = 'array'),
  config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  config_sha256 text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_profile_versions_profile_version_unique UNIQUE (profile_id, version)
);

CREATE INDEX IF NOT EXISTS agent_profile_versions_profile_created_at_idx
  ON public.agent_profile_versions (profile_id, created_at DESC);

-- Profile versions are immutable: UPDATE and DELETE always fail. Pins are
-- deletable and never cascade into versions (their FK restricts deletes).
DROP TRIGGER IF EXISTS agent_profile_versions_immutable ON public.agent_profile_versions;
CREATE TRIGGER agent_profile_versions_immutable
  BEFORE UPDATE OR DELETE ON public.agent_profile_versions
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_change();

CREATE TABLE IF NOT EXISTS public.profile_pins (
  id text PRIMARY KEY,
  profile_id text NOT NULL REFERENCES public.agent_profiles (id) ON DELETE RESTRICT,
  version_id text NOT NULL REFERENCES public.agent_profile_versions (id) ON DELETE RESTRICT,
  purpose text NOT NULL CHECK (purpose IN ('development', 'release', 'rollback', 'recovery')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_pins_profile_purpose_version_unique UNIQUE (profile_id, purpose, version_id)
);

CREATE INDEX IF NOT EXISTS profile_pins_profile_purpose_idx
  ON public.profile_pins (profile_id, purpose);

ALTER TABLE public.execution_runs
  ADD COLUMN IF NOT EXISTS profile_version_id text REFERENCES public.agent_profile_versions (id) ON DELETE RESTRICT;
ALTER TABLE public.execution_runs
  ADD COLUMN IF NOT EXISTS manifest_digest text;
