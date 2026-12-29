-- Operator verification for supabase/migrations/0001_keepalive.sql.
-- Run in the Supabase SQL editor after applying the migration. Each block raises an error on failure.

-- 1. The function exists, is SECURITY DEFINER, and returns boolean.
DO $$
DECLARE f record;
BEGIN
  SELECT prosecdef, prorettype::regtype::text AS ret INTO f
  FROM pg_proc WHERE proname = 'keepalive' AND pronamespace = 'public'::regnamespace;
  IF NOT FOUND THEN RAISE EXCEPTION 'keepalive() is missing'; END IF;
  IF NOT f.prosecdef THEN RAISE EXCEPTION 'keepalive() must be SECURITY DEFINER'; END IF;
  IF f.ret <> 'boolean' THEN RAISE EXCEPTION 'keepalive() must return boolean, got %', f.ret; END IF;
END $$;

-- 2. anon can execute it (the positive control: the keep-alive call must work).
DO $$
BEGIN
  IF NOT has_function_privilege('anon', 'public.keepalive()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon cannot execute keepalive(): the keep-alive would fail';
  END IF;
END $$;

-- 3. PUBLIC cannot execute it (the negative control).
DO $$
BEGIN
  IF has_function_privilege('public', 'public.keepalive()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PUBLIC can execute keepalive(); revoke it';
  END IF;
END $$;

-- 4. Calling as anon returns true.
SET ROLE anon;
SELECT public.keepalive() AS result;  -- expect: true
RESET ROLE;
