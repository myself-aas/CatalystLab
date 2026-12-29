-- Keep-alive for the Supabase Free project (auth provider for catalystlab.tech).
-- Supabase pauses Free projects after about a week of low database activity.
-- This function does one real read of the database on every call and returns only true.
-- It exposes no rows: the read result is discarded, and the function returns a boolean.
--
-- Operator applies this by hand in the Supabase SQL editor on project kkmexaevkpwdobxbzbff.
-- The repo does not run it. See docs/operator-runbook.md ("Supabase project pausing").

CREATE OR REPLACE FUNCTION public.keepalive()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Real database read. The result is discarded, so no user data leaves the function.
  PERFORM 1 FROM auth.users LIMIT 1;
  RETURN true;
END;
$$;

-- Callable only by the API roles that the publishable key maps to, never by PUBLIC.
REVOKE ALL ON FUNCTION public.keepalive() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.keepalive() TO anon, authenticated;
