-- Phase 13: refusals are recorded, not discarded.
--
-- A generation that is refused before publish now writes a generations row with status 'refused' (or 'clarify') and the
-- stage that refused it. The stage counts are the demand signal for which template to build next. The prompt is never
-- stored: prompt_hash is the same normalised key the pipeline uses. Rows from before this migration keep NULL here.
ALTER TABLE generations ADD COLUMN refusal_stage TEXT;
ALTER TABLE generations ADD COLUMN refusal_reason TEXT;
