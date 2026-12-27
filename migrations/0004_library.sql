-- Deployment targets and artifact-library metadata.
CREATE TABLE IF NOT EXISTS deploy_targets (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL REFERENCES apps(id),
  kind TEXT NOT NULL,
  config TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(app_id, kind)
);

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  parent_id TEXT,
  version INTEGER NOT NULL,
  semver TEXT,
  skeleton TEXT NOT NULL,
  embedding BLOB,
  r2_prefix TEXT NOT NULL,
  status TEXT NOT NULL,
  usage_count INTEGER NOT NULL DEFAULT 0,
  lighthouse INTEGER,
  rewrite_ratio REAL,
  provenance TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS generations (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  prompt_hash TEXT NOT NULL,
  category TEXT,
  subcategory TEXT,
  base_artifact_id TEXT,
  retrieved_ids TEXT,
  patch TEXT,
  token_patch TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  rewrite_ratio REAL,
  gates TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS token_presets (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  tokens TEXT NOT NULL,
  contrast_checked INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_artifacts_retrieve ON artifacts(kind, status, usage_count DESC);
CREATE INDEX IF NOT EXISTS idx_generations_prompt ON generations(prompt_hash);
CREATE INDEX IF NOT EXISTS idx_targets_app ON deploy_targets(app_id);
