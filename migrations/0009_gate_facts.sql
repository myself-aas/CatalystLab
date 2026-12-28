-- Phase 13: per-file gate facts, measured from the bytes at upload and read by activation.
--
-- ONE-WAY DOOR, ONE-TIME COST. Versions uploaded before this migration have gate_facts = NULL. They were never
-- measured, so activation refuses them with 409 and they can NEVER be activated. Nothing backfills them. Their owners
-- must upload again; the new upload is measured and stored. This was chosen over a backfill because a backfill would
-- need to read every historical object from storage, and the point of stored facts is that activation reads nothing.
--
-- The column stays nullable so that existing rows remain valid. Activation treats NULL as "unmeasured", never as zero.
ALTER TABLE version_manifest ADD COLUMN gate_facts TEXT;
