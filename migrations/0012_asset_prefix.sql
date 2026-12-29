-- Phase 13: rename artifacts.r2_prefix to asset_prefix.
--
-- The column held the location of an artifact's body. R2 is not in use (no billing profile), so a column named after
-- it would mislead the next reader of the schema. Existing rows keep their values; only the name changes. The body
-- itself is written at capture through the AssetStore interface, under asset_prefix.
ALTER TABLE artifacts RENAME COLUMN r2_prefix TO asset_prefix;
