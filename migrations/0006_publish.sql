-- Phase 4: bounded manifests, verified uploads, per-owner quota and durable post-deploy work.
ALTER TABLE versions ADD COLUMN manifest_count INTEGER NOT NULL DEFAULT 0 CHECK (manifest_count >= 0);
ALTER TABLE versions ADD COLUMN manifest_size INTEGER NOT NULL DEFAULT 0 CHECK (manifest_size >= 0);
ALTER TABLE versions ADD COLUMN uploaded_count INTEGER NOT NULL DEFAULT 0 CHECK (uploaded_count >= 0);
ALTER TABLE versions ADD COLUMN activated_at INTEGER;

-- A version ID can consume a quota slot only once, even under concurrent retries.
CREATE TABLE IF NOT EXISTS deploy_attempts (
  version_id TEXT PRIMARY KEY NOT NULL REFERENCES versions(id),
  owner_id TEXT NOT NULL,
  day TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS publish_quota_owner_day ON deploy_attempts(owner_id, day);

CREATE TABLE IF NOT EXISTS manifest_chunks (
  version_id TEXT NOT NULL REFERENCES versions(id),
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  digest TEXT NOT NULL,
  file_count INTEGER NOT NULL CHECK (file_count > 0 AND file_count <= 40),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  applied INTEGER NOT NULL DEFAULT 0 CHECK (applied IN (0, 1)),
  PRIMARY KEY (version_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS version_manifest (
  version_id TEXT NOT NULL REFERENCES versions(id),
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0 AND size_bytes <= 5242880),
  content_type TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  uploaded_at INTEGER,
  PRIMARY KEY (version_id, path),
  FOREIGN KEY (version_id, chunk_index) REFERENCES manifest_chunks(version_id, chunk_index)
);

-- Batch rollback also protects concurrent chunks and retries from over-declaring totals.
CREATE TRIGGER IF NOT EXISTS publish_chunk_conflict BEFORE INSERT ON manifest_chunks
WHEN EXISTS (SELECT 1 FROM manifest_chunks WHERE version_id = NEW.version_id AND chunk_index = NEW.chunk_index AND digest <> NEW.digest)
BEGIN SELECT RAISE(ABORT, 'manifest chunk conflict'); END;

CREATE TRIGGER IF NOT EXISTS publish_chunk_capacity BEFORE INSERT ON manifest_chunks
WHEN NOT EXISTS (SELECT 1 FROM manifest_chunks WHERE version_id = NEW.version_id AND chunk_index = NEW.chunk_index AND digest = NEW.digest)
AND EXISTS (SELECT 1 FROM versions WHERE id = NEW.version_id AND (manifest_count + NEW.file_count > file_count OR manifest_size + NEW.size_bytes > size_bytes))
BEGIN SELECT RAISE(ABORT, 'manifest exceeds declared file_count or size_bytes'); END;

CREATE TRIGGER IF NOT EXISTS publish_manifest_entry BEFORE UPDATE OF manifest_count, manifest_size ON versions
WHEN NEW.file_count > 0 AND NEW.manifest_count = NEW.file_count
AND NOT EXISTS (SELECT 1 FROM version_manifest WHERE version_id = NEW.id AND path = NEW.entry)
BEGIN SELECT RAISE(ABORT, 'entry HTML is missing from manifest'); END;

CREATE TRIGGER IF NOT EXISTS publish_manifest_size BEFORE UPDATE OF manifest_count, manifest_size ON versions
WHEN NEW.file_count > 0 AND NEW.manifest_count = NEW.file_count AND NEW.manifest_size <> NEW.size_bytes
BEGIN SELECT RAISE(ABORT, 'manifest size_bytes does not match declared size_bytes'); END;

CREATE TABLE IF NOT EXISTS postdeploy_jobs (
  version_id TEXT PRIMARY KEY NOT NULL REFERENCES versions(id),
  app_id TEXT NOT NULL REFERENCES apps(id),
  hostname TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  completed_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)
);
CREATE INDEX IF NOT EXISTS publish_outbox_pending ON postdeploy_jobs(sent_at, completed_at);
