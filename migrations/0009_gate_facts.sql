-- Phase 13: per-file gate facts, measured from the bytes at upload and read by activation. NULL means the file was
-- uploaded before measurement existed; activation refuses such a version rather than guessing its weight.
ALTER TABLE version_manifest ADD COLUMN gate_facts TEXT;
