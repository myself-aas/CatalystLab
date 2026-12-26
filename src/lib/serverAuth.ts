import { GoTrueClient } from '@supabase/auth-js';
import { isPublicSupabaseKey, supabaseProjectUrl } from './supabaseShared';
import { logger } from '../../server/core/logger';

export interface SupabaseIdentity { uid: string; email: string | null }

let cached: { url: string; key: string; client: GoTrueClient } | null = null;

function serverConfig(): { url: string; key: string } | null {
  const url = supabaseProjectUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
  return url && key && isPublicSupabaseKey(key) ? { url, key } : null;
}

/** Verifies a bearer token with Supabase Auth; never trusts a JWT payload from the browser. */
export async function verifySupabaseAccessToken(rawToken: unknown): Promise<SupabaseIdentity | null> {
  if (typeof rawToken !== 'string' || rawToken.length === 0 || rawToken.length > 4096) return null;
  const config = serverConfig();
  if (!config || rawToken === config.key) return null;
  try {
    if (!cached || cached.url !== config.url || cached.key !== config.key) {
      const client = new GoTrueClient({
        url: `${config.url}/auth/v1`, headers: { apikey: config.key, Authorization: `Bearer ${config.key}` },
        storageKey: `sb-${new URL(config.url).hostname.split('.')[0]}-auth-token`,
        autoRefreshToken: false, persistSession: false, detectSessionInUrl: false,
      });
      cached = { ...config, client };
    }
    const { data, error } = await cached.client.getUser(rawToken);
    if (error || !data.user || typeof data.user.id !== 'string' || !data.user.id || data.user.is_anonymous) return null;
    return { uid: data.user.id, email: typeof data.user.email === 'string' ? data.user.email : null };
  } catch (error) {
    logger.warn({ error }, '[supabase] access token verification failed');
    return null;
  }
}

/** New project owners are namespaced so provider identifiers can never collide. */
export function supabaseOwnerId(uid: string): string { return `supabase:${uid}`; }
