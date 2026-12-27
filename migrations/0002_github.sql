-- Repository bindings and webhook delivery idempotency.
CREATE TABLE IF NOT EXISTS repo_bindings (
  app_id TEXT PRIMARY KEY NOT NULL REFERENCES apps(id),
  installation_id TEXT NOT NULL,
  repo_full_name TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'main',
  root_path TEXT NOT NULL DEFAULT '/',
  build_command TEXT,
  output_dir TEXT,
  auto_deploy INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  delivery_id TEXT PRIMARY KEY NOT NULL,
  event TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  status TEXT NOT NULL
);
