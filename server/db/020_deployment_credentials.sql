-- Deployment credential references (D9, Plan 04 sealed-store seam).
-- Additive only; safe to rerun (migrate-db.mjs reruns every file), so
-- every statement is idempotent.
--
-- External deployment applies need credentials (registry tokens,
-- webhook signing keys, provider API keys). Credential *values* never
-- live in deployment target_config: jobs carry credentialRefs (ids)
-- which the plan hash binds, and the apply step resolves ids to
-- sealed material at apply time. Values are sealed with the Plan 04
-- AEAD store, context-bound to the credential row so envelopes cannot
-- be moved between rows. Mock adapters need no credentials; when refs
-- are present but unresolvable (missing row, wrong keyring), the
-- apply fails closed before any adapter call.

CREATE TABLE IF NOT EXISTS public.deployment_credentials (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  label varchar(80) NOT NULL,
  kind varchar(40) NOT NULL
    CHECK (kind IN ('registry_token', 'webhook_signing_key', 'api_key', 'basic_auth', 'custom')),
  secret_sealed jsonb NOT NULL,
  created_by text NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deployment_credentials_workspace_created_at_idx
  ON public.deployment_credentials (workspace_id, created_at DESC)
  WHERE deleted_at IS NULL;
