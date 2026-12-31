-- Slice B (follow-on slices): generic server-side idempotency keys for run
-- creation (IDEMP gate). A client-supplied key is stored on the run it
-- created; the partial unique index makes (workspace, key) unique among
-- keyed runs so a replayed start returns the original run instead of
-- creating a duplicate. Unkeyed runs (NULL) are unconstrained.

ALTER TABLE public.execution_runs
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS execution_runs_workspace_idempotency_key_idx
  ON public.execution_runs (workspace_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
