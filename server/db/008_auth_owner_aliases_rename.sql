-- Stage 2: rename lab_auth_owner_aliases -> auth_owner_aliases on existing deployments.
-- Fresh installs get auth_owner_aliases directly from 003 (edited in Stage 2).
-- Idempotent: safe to replay on every migrate run (see 007 for the two shapes).
DO $$
DECLARE
  constraint_name text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'lab_auth_owner_aliases'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'auth_owner_aliases'
    ) THEN
      ALTER TABLE public.lab_auth_owner_aliases RENAME TO auth_owner_aliases;
      FOREACH constraint_name IN ARRAY ARRAY['lab_auth_owner_aliases_pkey', 'lab_auth_owner_aliases_legacy_owner_id_key'] LOOP
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = constraint_name) THEN
          EXECUTE format('ALTER TABLE public.auth_owner_aliases RENAME CONSTRAINT %I TO %I',
            constraint_name, replace(constraint_name, 'lab_auth_owner_aliases', 'auth_owner_aliases'));
        END IF;
      END LOOP;
    ELSE
      INSERT INTO public.auth_owner_aliases (supabase_user_id, legacy_owner_id)
      SELECT supabase_user_id, legacy_owner_id
      FROM public.lab_auth_owner_aliases
      ON CONFLICT DO NOTHING;
      DROP TABLE public.lab_auth_owner_aliases;
    END IF;
  END IF;
END $$;
