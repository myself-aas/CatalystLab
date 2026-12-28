-- Per-app Supabase origin accounting. HTML is separate; cap checks combine both.
-- Cache hits are not D1 writes. Phase 19 can aggregate the decorator telemetry separately.
CREATE TABLE IF NOT EXISTS asset_usage (
  app_id TEXT NOT NULL,
  period TEXT NOT NULL,
  origin_misses INTEGER NOT NULL DEFAULT 0 CHECK (origin_misses >= 0),
  egress_bytes INTEGER NOT NULL DEFAULT 0 CHECK (egress_bytes >= 0),
  html_origin_misses INTEGER NOT NULL DEFAULT 0 CHECK (html_origin_misses >= 0),
  html_egress_bytes INTEGER NOT NULL DEFAULT 0 CHECK (html_egress_bytes >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (app_id, period)
);
