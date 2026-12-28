import { isPublicSupabaseKey, supabaseProjectUrl } from '../lib/supabaseShared';

export interface DeployAuthEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  [key: string]: unknown;
}

export type DeployTokenVerifier = (token: string) => Promise<string | null>;

export function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization')?.trim() ?? '');
  if (!match || match[1].length > 4096) return null;
  return match[1];
}

/** Verifies with Supabase Auth; no JWT decoding or client-supplied owner is trusted. */
export async function verifyDeployToken(token: string, env: DeployAuthEnv, fetchImpl: typeof fetch = globalThis.fetch): Promise<string | null> {
  const url = supabaseProjectUrl(env.SUPABASE_URL);
  const key = (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY)?.trim();
  if (!url || !key || !isPublicSupabaseKey(key) || token === key || token.length > 4096) return null;
  try {
    const response = await fetchImpl(`${url}/auth/v1/user`, { method: 'GET', headers: { apikey: key, Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (!response.ok) return null;
    const payload = await response.json() as { id?: unknown; is_anonymous?: unknown; user?: { id?: unknown; is_anonymous?: unknown } };
    const user = payload.user ?? payload;
    if (typeof user.id !== 'string' || !user.id || user.is_anonymous === true) return null;
    return `supabase:${user.id}`;
  } catch { return null; }
}
