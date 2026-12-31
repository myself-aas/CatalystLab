-- A verified Supabase user may explicitly retain an existing Firebase project owner.
-- Populate only through a trusted operator process; never infer ownership from email.
-- Stage 2 rename: auth_owner_aliases (was lab_auth_owner_aliases; 008 migrates existing deployments).
CREATE TABLE IF NOT EXISTS public.auth_owner_aliases (
  supabase_user_id text PRIMARY KEY CHECK (supabase_user_id <> ''),
  legacy_owner_id text NOT NULL UNIQUE CHECK (legacy_owner_id ~ '^firebase:.+$')
);
