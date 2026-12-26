import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSupabaseConfigured, prefersGoogleRedirect, supabaseBrowserConfig, supabaseProjectUrl } from '@/lib/supabaseConfig';

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('Supabase browser configuration', () => {
  it('accepts the public project URL and publishable key', () => {
    expect(isSupabaseConfigured()).toBe(true);
    expect(supabaseBrowserConfig()).toEqual({ url: 'https://project.supabase.co', key: 'sb_publishable_example' });
  });

  it('supports the legacy anon key', () => {
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'legacy-anon');
    expect(supabaseBrowserConfig()?.key).toBe('legacy-anon');
  });

  it('fails closed when the URL or all public keys are absent', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    expect(isSupabaseConfigured()).toBe(false);
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    expect(isSupabaseConfigured()).toBe(false);
  });

  it('rejects a secret key and malformed project origins', () => {
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_secret_example');
    expect(isSupabaseConfigured()).toBe(false);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', `header.${btoa(JSON.stringify({ role: 'service_role' }))}.signature`);
    expect(isSupabaseConfigured()).toBe(false);
    for (const value of ['http://remote.test', 'https://user:password@project.test', 'https://project.test/auth', 'https://project.test?key=1', 'not-a-url']) expect(supabaseProjectUrl(value)).toBeNull();
    expect(supabaseProjectUrl('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321');
  });

  it.each([
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36', 0, true],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', 5, true],
    ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', 5, true],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/604.1', 5, true],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/604.1', 0, false],
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0 Safari/537.36', 0, false],
    ['', 0, false],
  ])('selects the appropriate Google flow for %s', (agent, points, expected) => {
    expect(prefersGoogleRedirect(agent, points)).toBe(expected);
  });
});
