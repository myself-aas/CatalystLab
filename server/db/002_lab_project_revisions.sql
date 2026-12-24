CREATE TABLE IF NOT EXISTS public.lab_project_revisions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.lab_projects(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name varchar(80) NOT NULL,
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'object'),
  source text NOT NULL CHECK (source IN ('manual', 'ai', 'restore', 'import')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lab_project_revisions_project_revision_unique UNIQUE (project_id, revision)
);

CREATE INDEX IF NOT EXISTS lab_project_revisions_owner_project_revision_idx
  ON public.lab_project_revisions (owner_id, project_id, revision DESC);
