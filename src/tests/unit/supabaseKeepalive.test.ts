import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync('supabase/migrations/0001_keepalive.sql', 'utf8');
const verification = readFileSync('supabase/tests/keepalive.sql', 'utf8');
const workflow = readFileSync('.github/workflows/supabase-keepalive.yml', 'utf8');

describe('Supabase keep-alive migration', () => {
  it('is SECURITY DEFINER with an empty search_path and returns boolean', () => {
    expect(migration).toMatch(/RETURNS boolean/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path = ''/);
  });

  it('never returns a subquery result, which is NULL on an empty auth.users', () => {
    // RETURN (SELECT true FROM auth.users LIMIT 1) yields NULL on a fresh project, and the workflow fails.
    expect(migration).not.toMatch(/RETURN\s*\(\s*SELECT/i);
  });

  it('does a real read and returns only true', () => {
    expect(migration).toMatch(/PERFORM 1 FROM auth\.users LIMIT 1;/);
    expect(migration).toMatch(/RETURN true;/);
  });

  it('revokes PUBLIC and grants only anon and authenticated', () => {
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.keepalive\(\) FROM PUBLIC;/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.keepalive\(\) TO anon, authenticated;/);
    expect(migration).not.toMatch(/GRANT EXECUTE[^;]*TO PUBLIC/i);
  });

  it('ships a verification script with a positive control and a negative control', () => {
    expect(verification).toMatch(/has_function_privilege\('anon'/);
    expect(verification).toMatch(/has_function_privilege\('public'/);
    expect(verification).toMatch(/SET ROLE anon;/);
  });
});

describe('Supabase keep-alive workflow', () => {
  it('runs on a schedule and by hand', () => {
    expect(workflow).toMatch(/schedule:/);
    expect(workflow).toMatch(/workflow_dispatch:/);
  });

  it('calls the RPC through REST with the publishable key only', () => {
    expect(workflow).toMatch(/\$SUPABASE_URL\/rest\/v1\/rpc\/keepalive/);
    expect(workflow).toMatch(/SUPABASE_PUBLISHABLE_KEY/);
    expect(workflow).not.toMatch(/SERVICE_ROLE|service_role|DATABASE_URL|SUPABASE_DB/i);
  });

  it('fails unless the function answers true', () => {
    expect(workflow).toMatch(/if \[ "\$body" != "true" \]; then/);
    expect(workflow).toMatch(/exit 1/);
  });
});
