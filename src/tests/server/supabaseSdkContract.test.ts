// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const config = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'] as const;

function configured() {
  for (const key of config) vi.stubEnv(key, '');
  vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

describe('real Supabase Auth SDK verification contract', () => {
  it('sends the public API key and overrides the bearer with the user token', async () => {
    configured();
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'verified-user', email: 'user@example.test', is_anonymous: false }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    const { verifySupabaseAccessToken } = await import('../../../src/lib/serverAuth');
    await expect(verifySupabaseAccessToken('user-access-token')).resolves.toEqual({ uid: 'verified-user', email: 'user@example.test' });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe('https://project.supabase.co/auth/v1/user');
    expect(options.method).toBe('GET');
    const headers = new Headers(options.headers);
    expect(headers.get('apikey')).toBe('sb_publishable_example');
    expect(headers.get('authorization')).toBe('Bearer user-access-token');
  });
});
