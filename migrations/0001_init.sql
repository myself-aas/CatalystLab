-- CLab control-plane registry. The explicit named unique index is also the
-- subdomain constraint; do not add a second implicit UNIQUE index on the column.
CREATE TABLE IF NOT EXISTS apps (
  id TEXT PRIMARY KEY NOT NULL,
  subdomain TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  status TEXT NOT NULL,
  category TEXT,
  subcategory TEXT,
  current_version TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL REFERENCES apps(id),
  asset_prefix TEXT NOT NULL,
  entry TEXT NOT NULL DEFAULT 'index.html',
  file_count INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reservations (
  subdomain TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  actor TEXT,
  action TEXT,
  target TEXT,
  meta TEXT,
  at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_apps_subdomain ON apps(subdomain);
