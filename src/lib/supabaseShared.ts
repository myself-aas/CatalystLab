/** The publishable (or legacy anon) key is safe for browsers; never accept a secret key. */
export function isPublicSupabaseKey(value: string | undefined): boolean {
  if (!value?.trim() || value.trim().startsWith('sb_secret_')) return false;
  const parts = value.trim().split('.');
  if (parts.length === 3) {
    try {
      const encoded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      if (typeof atob !== 'function') return false;
      const payload = JSON.parse(atob(encoded)) as { role?: unknown };
      if (payload.role === 'service_role') return false;
    } catch {
      // A non-JWT public key (including sb_publishable_ keys) is supported.
    }
  }
  return true;
}

export function supabaseProjectUrl(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Same-origin script the servers generate from runtime environment variables. */
export const PUBLIC_CONFIG_SCRIPT_PATH = '/__clab/config.js';

export interface PublicSupabaseConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
}

export interface SupabaseEnvLike {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

/**
 * Builds the public browser configuration from runtime variables (Worker `vars`
 * or the Express process environment) so deployments do not depend on
 * build-time `VITE_SUPABASE_*` values being present. Returns null unless both
 * values are present and the key is a public publishable/anon key; secret and
 * service-role keys are never emitted.
 */
export function publicSupabaseConfigFromEnv(env: SupabaseEnvLike): PublicSupabaseConfig | null {
  const supabaseUrl = supabaseProjectUrl(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  const supabasePublishableKey = (
    env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY
  )?.trim();
  return supabaseUrl && supabasePublishableKey && isPublicSupabaseKey(supabasePublishableKey)
    ? { supabaseUrl, supabasePublishableKey }
    : null;
}

export function publicConfigScript(config: PublicSupabaseConfig | null): string {
  if (!config) return '/* CatalystLab public config is not configured. */\n';
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `window.__CLAB_PUBLIC_CONFIG__=${json};\n`;
}
