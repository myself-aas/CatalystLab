-- Connector registry and encrypted-at-rest credentials (ciphertext only).
CREATE TABLE IF NOT EXISTS connectors (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  auth_url TEXT,
  token_url TEXT,
  scopes TEXT,
  min_scopes TEXT,
  tenant_usable INTEGER NOT NULL DEFAULT 0,
  docs_url TEXT
);

CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  connector_id TEXT NOT NULL REFERENCES connectors(id),
  status TEXT NOT NULL,
  scopes TEXT,
  external_account TEXT,
  access_token_ct BLOB,
  refresh_token_ct BLOB,
  token_expires_at INTEGER,
  key_version INTEGER NOT NULL DEFAULT 1,
  failure_count INTEGER NOT NULL DEFAULT 0,
  breaker_state TEXT NOT NULL DEFAULT 'closed',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, connector_id, external_account)
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  connector_id TEXT NOT NULL,
  code_verifier TEXT,
  redirect_after TEXT,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_connections_owner ON connections(owner_id);
CREATE INDEX IF NOT EXISTS idx_connections_expiry ON connections(token_expires_at);
