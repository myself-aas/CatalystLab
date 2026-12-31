-- Stage 2 rename: project_revisions (was lab_project_revisions; 007 migrates existing deployments).
CREATE TABLE IF NOT EXISTS public.project_revisions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name varchar(80) NOT NULL,
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'object'),
  source text NOT NULL CHECK (source IN ('manual', 'ai', 'restore', 'import')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_revisions_project_revision_unique UNIQUE (project_id, revision)
);

CREATE INDEX IF NOT EXISTS project_revisions_owner_project_revision_idx
  ON public.project_revisions (owner_id, project_id, revision DESC);
