-- Connections, OAuth states, MCP gateway tables and per-agent grants
-- (Plan 04, master WS-08 mock core).
-- Additive only: five new tables, no existing table is altered. Safe to
-- run repeatedly (scripts/migrate-db.mjs reruns every file), so every
-- statement is idempotent.
--
-- Credential material is stored ONLY as a sealed envelope (src/crypto
-- AEAD, context-bound per row); plaintext secrets never touch the
-- database. See docs/architecture/connections-decision.md.

CREATE TABLE IF NOT EXISTS public.connections (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('oauth', 'api_key', 'mcp')),
  provider text NOT NULL,
  label varchar(80) NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'connected', 'disconnected', 'error')),
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  secret_sealed jsonb
    CHECK (secret_sealed IS NULL OR jsonb_typeof(secret_sealed) = 'object'),
  external_account text,
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS connections_workspace_created_at_idx
  ON public.connections (workspace_id, created_at DESC);

-- One active (non-disconnected) connection per label per workspace,
-- case-insensitive. SQL is authoritative; the drizzle mirror is noted.
CREATE UNIQUE INDEX IF NOT EXISTS connections_active_label_unique
  ON public.connections (workspace_id, lower(label))
  WHERE status <> 'disconnected';

-- Single-use OAuth state rows: only hashes of state/nonce/verifier are
-- stored raw; the verifier itself is sealed for the token exchange.
-- consumed_at is the single-use CAS stamp; expires_at bounds replay.
CREATE TABLE IF NOT EXISTS public.oauth_states (
  id text PRIMARY KEY,
  connection_id text NOT NULL REFERENCES public.connections (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  user_id text NOT NULL,
  state_hash text NOT NULL,
  nonce_hash text NOT NULL,
  code_challenge text NOT NULL,
  verifier_hash text NOT NULL,
  redirect_uri text NOT NULL,
  verifier_sealed jsonb
    CHECK (verifier_sealed IS NULL OR jsonb_typeof(verifier_sealed) = 'object'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS oauth_states_state_hash_unique
  ON public.oauth_states (state_hash);

CREATE INDEX IF NOT EXISTS oauth_states_connection_created_at_idx
  ON public.oauth_states (connection_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.mcp_servers (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  connection_id text REFERENCES public.connections (id) ON DELETE RESTRICT,
  name varchar(80) NOT NULL,
  endpoint text NOT NULL,
  transport text NOT NULL DEFAULT 'http' CHECK (transport IN ('http', 'stdio')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'trusted', 'disabled')),
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mcp_servers_workspace_created_at_idx
  ON public.mcp_servers (workspace_id, created_at DESC);

-- Discovered MCP tools. schema_hash is the canonical-JSON SHA-256 of the
-- tool schema; a changed hash on re-discovery quarantines the tool
-- instead of silently updating it (drift policy, connections ADR).
CREATE TABLE IF NOT EXISTS public.mcp_tools (
  id text PRIMARY KEY,
  server_id text NOT NULL REFERENCES public.mcp_servers (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  schema jsonb NOT NULL CHECK (jsonb_typeof(schema) = 'object'),
  schema_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'quarantined', 'disabled')),
  last_seen_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mcp_tools_server_name_unique UNIQUE (server_id, name)
);

CREATE INDEX IF NOT EXISTS mcp_tools_workspace_status_idx
  ON public.mcp_tools (workspace_id, status);

-- Per-agent connection grants (deny by default): a connection is usable
-- by an agent only while a grant row exists. tool_ids is an optional
-- allowlist of MCP tool ids; NULL means every tool the connection exposes.
CREATE TABLE IF NOT EXISTS public.agent_connection_grants (
  id text PRIMARY KEY,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  connection_id text NOT NULL REFERENCES public.connections (id) ON DELETE RESTRICT,
  tool_ids jsonb CHECK (tool_ids IS NULL OR jsonb_typeof(tool_ids) = 'array'),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_connection_grants_agent_connection_unique UNIQUE (agent_id, connection_id)
);

CREATE INDEX IF NOT EXISTS agent_connection_grants_agent_created_at_idx
  ON public.agent_connection_grants (agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_connection_grants_connection_idx
  ON public.agent_connection_grants (connection_id);
