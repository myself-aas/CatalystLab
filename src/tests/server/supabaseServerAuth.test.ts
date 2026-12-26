// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ GoTrueClient: vi.fn(), getUser: vi.fn() }));
vi.mock('@supabase/auth-js', () => ({ GoTrueClient: sdk.GoTrueClient }));

const envKeys = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

function clearConfig(): void { for (const key of envKeys) delete process.env[key]; }
async function loadServerAuth() { vi.resetModules(); return import('../../../src/lib/serverAuth'); }

beforeEach(() => {
  clearConfig();
  vi.clearAllMocks();
  sdk.GoTrueClient.mockImplementation(function () { return { getUser: sdk.getUser }; });
  sdk.getUser.mockResolvedValue({ data: { user: { id: 'supabase-user', email: 'person@example.test' } }, error: null });
});
afterEach(() => {
  clearConfig();
  for (const key of envKeys) { const value = originalEnv.get(key); if (value !== undefined) process.env[key] = value; }
  vi.resetModules();
});

describe('Supabase server verification', () => {
  it('fails closed when no project configuration is available', async () => {
    const { verifySupabaseAccessToken } = await loadServerAuth();
    expect(await verifySupabaseAccessToken('any-token')).toBeNull();
    expect(await verifySupabaseAccessToken(undefined)).toBeNull();
    expect(await verifySupabaseAccessToken('')).toBeNull();
    expect(await verifySupabaseAccessToken(123)).toBeNull();
    expect(sdk.GoTrueClient).not.toHaveBeenCalled();
  });

  it('requires a project URL and public key and rejects secret keys', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    const first = await loadServerAuth();
    expect(await first.verifySupabaseAccessToken('token')).toBeNull();
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_secret_example';
    const second = await loadServerAuth();
    expect(await second.verifySupabaseAccessToken('token')).toBeNull();
    expect(sdk.GoTrueClient).not.toHaveBeenCalled();
  });

  it('uses Supabase Auth to verify a token and returns only the verified identity', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_example';
    const { verifySupabaseAccessToken } = await loadServerAuth();
    await expect(verifySupabaseAccessToken('valid-token')).resolves.toEqual({ uid: 'supabase-user', email: 'person@example.test' });
    expect(sdk.GoTrueClient).toHaveBeenCalledWith({ url: 'https://project.supabase.co/auth/v1', headers: { apikey: 'sb_publishable_example', Authorization: 'Bearer sb_publishable_example' }, storageKey: 'sb-project-auth-token', autoRefreshToken: false, persistSession: false, detectSessionInUrl: false });
    expect(sdk.getUser).toHaveBeenCalledWith('valid-token');
  });

  it('accepts explicitly available Vite public configuration as a runtime fallback', async () => {
    process.env.VITE_SUPABASE_URL = 'https://project.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'legacy-anon';
    const { verifySupabaseAccessToken } = await loadServerAuth();
    await expect(verifySupabaseAccessToken('valid-token')).resolves.toMatchObject({ uid: 'supabase-user' });
    expect(sdk.GoTrueClient).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://project.supabase.co/auth/v1', headers: { apikey: 'legacy-anon', Authorization: 'Bearer legacy-anon' } }));
  });

  it('rejects invalid, anonymous and public-key-as-bearer tokens', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_example';
    const { verifySupabaseAccessToken } = await loadServerAuth();
    expect(await verifySupabaseAccessToken('sb_publishable_example')).toBeNull();
    sdk.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid' } });
    expect(await verifySupabaseAccessToken('invalid')).toBeNull();
    sdk.getUser.mockResolvedValue({ data: { user: { id: 'anonymous', is_anonymous: true } }, error: null });
    expect(await verifySupabaseAccessToken('anonymous')).toBeNull();
    sdk.getUser.mockRejectedValue(new Error('network unavailable'));
    expect(await verifySupabaseAccessToken('network')).toBeNull();
  });

  it('namespaces Supabase owner IDs without colliding with legacy owners', async () => {
    const { supabaseOwnerId } = await loadServerAuth();
    expect(supabaseOwnerId('uid-123')).toBe('supabase:uid-123');
    expect(supabaseOwnerId('uid-123')).not.toBe('firebase:uid-123');
  });
});
