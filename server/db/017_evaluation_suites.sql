-- Evaluation suites + comparison review workflow (D10/D11, Plan 05
-- remainder). Additive only; safe to rerun (migrate-db.mjs reruns every
-- file), so every statement is idempotent.
--
-- A suite binds one or more datasets of an agent under a single
-- pass-rate threshold. Runs/comparisons executed under a suite snapshot
-- the threshold and whether it was met, so later suite edits never
-- rewrite history. Comparisons gain the reserved reviewer workflow:
-- reviewer_id existed since 011; review_decision/review_note/
-- reviewed_at complete it.

CREATE TABLE IF NOT EXISTS public.evaluation_suites (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  name varchar(80) NOT NULL,
  description text NOT NULL DEFAULT '',
  pass_threshold numeric(5,4) NOT NULL
    CHECK (pass_threshold >= 0 AND pass_threshold <= 1),
  deleted_at timestamptz,
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS evaluation_suites_agent_created_at_idx
  ON public.evaluation_suites (agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.evaluation_suite_datasets (
  suite_id text NOT NULL REFERENCES public.evaluation_suites (id) ON DELETE RESTRICT,
  dataset_id text NOT NULL REFERENCES public.evaluation_datasets (id) ON DELETE RESTRICT,
  PRIMARY KEY (suite_id, dataset_id)
);

CREATE INDEX IF NOT EXISTS evaluation_suite_datasets_dataset_idx
  ON public.evaluation_suite_datasets (dataset_id);

ALTER TABLE public.evaluation_runs
  ADD COLUMN IF NOT EXISTS suite_id text
    REFERENCES public.evaluation_suites (id) ON DELETE RESTRICT;

-- Threshold snapshot at run time: later suite edits must not rewrite
-- what was required when the run executed.
ALTER TABLE public.evaluation_runs
  ADD COLUMN IF NOT EXISTS threshold numeric(5,4)
    CHECK (threshold IS NULL OR (threshold >= 0 AND threshold <= 1));

ALTER TABLE public.evaluation_runs
  ADD COLUMN IF NOT EXISTS threshold_met boolean;

ALTER TABLE public.evaluation_comparisons
  ADD COLUMN IF NOT EXISTS suite_id text
    REFERENCES public.evaluation_suites (id) ON DELETE RESTRICT;

ALTER TABLE public.evaluation_comparisons
  ADD COLUMN IF NOT EXISTS review_decision text
    CHECK (review_decision IS NULL OR review_decision IN ('accepted', 'rejected', 'changes_requested'));

ALTER TABLE public.evaluation_comparisons
  ADD COLUMN IF NOT EXISTS review_note text NOT NULL DEFAULT '';

ALTER TABLE public.evaluation_comparisons
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
