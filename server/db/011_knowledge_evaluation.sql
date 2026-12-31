-- Knowledge sources/chunks, scoped agent memories, and the evaluation
-- system (datasets, cases, runs, case results, comparisons) — Plan 05,
-- master WS-10 mock core.
-- Additive only: eight new tables, no existing table is altered. Safe to
-- run repeatedly (scripts/migrate-db.mjs reruns every file), so every
-- statement is idempotent.
--
-- Retrieval over knowledge_chunks is lexical (term-frequency ranking) in
-- this core — no embeddings/vector index exists yet, and the UI labels it
-- honestly. Evaluation metrics are always computed from stored run
-- records (never fabricated; WS-10 gate). See
-- docs/architecture/knowledge-evaluation-decision.md.

CREATE TABLE IF NOT EXISTS public.knowledge_sources (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  name varchar(80) NOT NULL,
  kind text NOT NULL CHECK (kind IN ('text', 'markdown', 'html')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'ready', 'failed')),
  byte_size integer NOT NULL DEFAULT 0,
  chunk_count integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS knowledge_sources_workspace_created_at_idx
  ON public.knowledge_sources (workspace_id, created_at DESC);

-- One row per deterministic chunk. content_hash is the SHA-256 of the
-- chunk text (provenance); (source_id, chunk_index) is unique so
-- re-ingestion replaces a source's chunks atomically in one transaction.
CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id text PRIMARY KEY,
  source_id text NOT NULL REFERENCES public.knowledge_sources (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  chunk_index integer NOT NULL,
  text text NOT NULL,
  char_count integer NOT NULL,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_chunks_source_index_unique UNIQUE (source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS knowledge_chunks_source_index_idx
  ON public.knowledge_chunks (source_id, chunk_index);

-- Scoped persistent agent memory (manifest memory.mode = 'scoped'):
-- one row per (workspace, agent, key); expires_at NULL means never
-- expires. Expired rows are treated as absent and purged lazily.
CREATE TABLE IF NOT EXISTS public.agent_memories (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  key varchar(120) NOT NULL,
  value text NOT NULL,
  expires_at timestamptz,
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_memories_workspace_agent_key_unique UNIQUE (workspace_id, agent_id, key)
);

CREATE INDEX IF NOT EXISTS agent_memories_agent_expires_idx
  ON public.agent_memories (agent_id, expires_at);

-- Evaluation datasets are agent-scoped fixture sets. Cases carry the
-- run input and deterministic expectations; both are frozen by the runs
-- that referenced them (results FK RESTRICT).
CREATE TABLE IF NOT EXISTS public.evaluation_datasets (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  name varchar(80) NOT NULL,
  description text NOT NULL DEFAULT '',
  deleted_at timestamptz,
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS evaluation_datasets_agent_created_at_idx
  ON public.evaluation_datasets (agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.evaluation_cases (
  id text PRIMARY KEY,
  dataset_id text NOT NULL REFERENCES public.evaluation_datasets (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  name varchar(120) NOT NULL,
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object'),
  expectations jsonb NOT NULL CHECK (jsonb_typeof(expectations) = 'object'),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS evaluation_cases_dataset_created_at_idx
  ON public.evaluation_cases (dataset_id, created_at);

-- An evaluation run pins one dataset and one exact profile version
-- (A3: never resolve latest during replay). pass_rate stays NULL until
-- the run completes; it is always computed from case results.
CREATE TABLE IF NOT EXISTS public.evaluation_runs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  dataset_id text NOT NULL REFERENCES public.evaluation_datasets (id) ON DELETE RESTRICT,
  profile_version_id text NOT NULL REFERENCES public.agent_profile_versions (id) ON DELETE RESTRICT,
  criteria_version text NOT NULL,
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'failed')),
  total integer NOT NULL DEFAULT 0,
  passed integer NOT NULL DEFAULT 0,
  pass_rate numeric(5, 4),
  started_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS evaluation_runs_agent_created_at_idx
  ON public.evaluation_runs (agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.evaluation_case_results (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES public.evaluation_runs (id) ON DELETE RESTRICT,
  case_id text NOT NULL REFERENCES public.evaluation_cases (id) ON DELETE RESTRICT,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  execution_run_id text REFERENCES public.execution_runs (id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('passed', 'failed', 'error')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS evaluation_case_results_run_idx
  ON public.evaluation_case_results (run_id);

-- Baseline vs candidate profile versions on identical fixtures (A3
-- EvaluationComparison). verdict is computed from the two runs' stored
-- metrics; reviewer_id stays NULL until a human approval workflow lands.
CREATE TABLE IF NOT EXISTS public.evaluation_comparisons (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  dataset_id text NOT NULL REFERENCES public.evaluation_datasets (id) ON DELETE RESTRICT,
  baseline_profile_version_id text NOT NULL REFERENCES public.agent_profile_versions (id) ON DELETE RESTRICT,
  candidate_profile_version_id text NOT NULL REFERENCES public.agent_profile_versions (id) ON DELETE RESTRICT,
  criteria_version text NOT NULL,
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'object'),
  verdict text NOT NULL CHECK (verdict IN ('improved', 'regressed', 'unchanged')),
  reviewer_id text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS evaluation_comparisons_dataset_created_at_idx
  ON public.evaluation_comparisons (dataset_id, created_at DESC);
