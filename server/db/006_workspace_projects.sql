-- Stage 1: rename lab_projects -> projects on existing deployments.
-- Fresh installs get `projects` directly from 001 (edited in Stage 1), so this
-- file is a no-op there. Idempotent: safe to replay on every migrate run.
-- Copies rows, repoints the lab_project_revisions FK, then drops the old table.
DO $$
DECLARE
  fk_name text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'lab_projects'
  ) THEN
    INSERT INTO public.projects (id, user_id, name, framework, files, revision, created_at, updated_at)
    SELECT id, user_id, name, framework, files, revision, created_at, updated_at
    FROM public.lab_projects
    ON CONFLICT (id) DO NOTHING;

    SELECT con.conname INTO fk_name
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_class refd ON refd.oid = con.confrelid
    WHERE rel.relname = 'lab_project_revisions'
      AND con.contype = 'f'
      AND refd.relname = 'lab_projects';
    IF fk_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.lab_project_revisions DROP CONSTRAINT %I', fk_name);
      ALTER TABLE public.lab_project_revisions
        ADD CONSTRAINT lab_project_revisions_project_id_fkey
        FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
    END IF;

    DROP TABLE public.lab_projects;
  END IF;
END $$;
