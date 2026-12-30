import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSupabaseConfigured, prefersGoogleRedirect, supabaseBrowserConfig, supabaseProjectUrl } from '@/lib/supabaseConfig';
import { publicConfigScript, publicSupabaseConfigFromEnv } from '@/lib/supabaseShared';

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  delete window.__CLAB_PUBLIC_CONFIG__;
});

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

  it('falls back to the runtime-injected public config when build values are absent', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    window.__CLAB_PUBLIC_CONFIG__ = { supabaseUrl: 'https://runtime-project.supabase.co', supabasePublishableKey: 'sb_publishable_runtime' };
    expect(supabaseBrowserConfig()).toEqual({ url: 'https://runtime-project.supabase.co', key: 'sb_publishable_runtime' });
  });

  it('prefers valid build-time values over the runtime config', () => {
    window.__CLAB_PUBLIC_CONFIG__ = { supabaseUrl: 'https://runtime-project.supabase.co', supabasePublishableKey: 'sb_publishable_runtime' };
    expect(supabaseBrowserConfig()).toEqual({ url: 'https://project.supabase.co', key: 'sb_publishable_example' });
  });

  it('rejects secret runtime keys and malformed runtime URLs', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    window.__CLAB_PUBLIC_CONFIG__ = { supabaseUrl: 'https://runtime-project.supabase.co', supabasePublishableKey: 'sb_secret_runtime' };
    expect(isSupabaseConfigured()).toBe(false);
    window.__CLAB_PUBLIC_CONFIG__ = { supabaseUrl: 'https://runtime-project.supabase.co/auth', supabasePublishableKey: 'sb_publishable_runtime' };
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

describe('runtime public config helpers', () => {
  it('builds config from runtime variables and accepts VITE_ fallbacks', () => {
    expect(publicSupabaseConfigFromEnv({
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
    })).toEqual({ supabaseUrl: 'https://project.supabase.co', supabasePublishableKey: 'sb_publishable_x' });
    expect(publicSupabaseConfigFromEnv({
      VITE_SUPABASE_URL: 'https://project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'legacy-anon',
    })?.supabasePublishableKey).toBe('legacy-anon');
  });

  it('never emits secret or service-role keys', () => {
    expect(publicSupabaseConfigFromEnv({
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_secret_x',
    })).toBeNull();
    const serviceRole = `header.${btoa(JSON.stringify({ role: 'service_role' }))}.signature`;
    expect(publicSupabaseConfigFromEnv({
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: serviceRole,
    })).toBeNull();
    expect(publicSupabaseConfigFromEnv({})).toBeNull();
  });

  it('serializes the config assignment and stays inert when unconfigured', () => {
    const script = publicConfigScript({ supabaseUrl: 'https://project.supabase.co', supabasePublishableKey: 'sb_publishable_x' });
    expect(script).toContain('window.__CLAB_PUBLIC_CONFIG__=');
    expect(script).toContain('sb_publishable_x');
    expect(publicConfigScript(null)).not.toContain('__CLAB_PUBLIC_CONFIG__=');
  });
});
