-- Stage 2: rename lab_project_revisions -> project_revisions on existing deployments.
-- Fresh installs get project_revisions directly from 002 (edited in Stage 2).
-- Idempotent: safe to replay on every migrate run. Handles both shapes:
-- pure rename (007 applied alone) and merge (002 already created the empty
-- new table earlier in the same replay-all run).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'lab_project_revisions'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'project_revisions'
    ) THEN
      ALTER TABLE public.lab_project_revisions RENAME TO project_revisions;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'lab_project_revisions_project_revision_unique') THEN
        EXECUTE 'ALTER INDEX public.lab_project_revisions_project_revision_unique RENAME TO project_revisions_project_revision_unique';
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'lab_project_revisions_pkey') THEN
        EXECUTE 'ALTER INDEX public.lab_project_revisions_pkey RENAME TO project_revisions_pkey';
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'lab_project_revisions_owner_project_revision_idx') THEN
        EXECUTE 'ALTER INDEX public.lab_project_revisions_owner_project_revision_idx RENAME TO project_revisions_owner_project_revision_idx';
      END IF;
    ELSE
      INSERT INTO public.project_revisions (id, project_id, owner_id, revision, name, files, source, created_at)
      SELECT id, project_id, owner_id, revision, name, files, source, created_at
      FROM public.lab_project_revisions
      ON CONFLICT DO NOTHING;
      DROP TABLE public.lab_project_revisions;
    END IF;
  END IF;
END $$;
