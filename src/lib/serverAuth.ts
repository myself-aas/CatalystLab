import { createRemoteJWKSet, jwtVerify } from 'jose';
import { isPublicSupabaseKey, supabaseProjectUrl } from './supabaseShared';
import { logger } from '../../server/core/logger';

export interface SupabaseIdentity { uid: string; email: string | null }

/**
 * A4: access tokens are verified locally against the project's published
 * JWKS with pinned issuer/audience/algorithms — no per-request call to
 * Supabase Auth, and no trust in client-supplied claims. Verification
 * fails closed whenever it cannot be established.
 */
const EXPECTED_AUDIENCE = 'authenticated';
const ALLOWED_ALGORITHMS = ['ES256', 'RS256'] as const;

let cached: { url: string; jwks: ReturnType<typeof createRemoteJWKSet> } | null = null;

function serverConfig(): { url: string; key: string } | null {
  const url = supabaseProjectUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
  return url && key && isPublicSupabaseKey(key) ? { url, key } : null;
}

function remoteJwks(url: string): ReturnType<typeof createRemoteJWKSet> {
  if (!cached || cached.url !== url) {
    cached = {
      url,
      jwks: createRemoteJWKSet(new URL(`${url}/auth/v1/.well-known/jwks.json`), {
        cacheMaxAge: 600_000,
        timeoutDuration: 5_000,
        cooldownDuration: 30_000,
      }),
    };
  }
  return cached.jwks;
}

/** Verifies a Supabase access token locally via JWKS; never trusts a JWT payload from the browser. */
export async function verifySupabaseAccessToken(rawToken: unknown): Promise<SupabaseIdentity | null> {
  if (typeof rawToken !== 'string' || rawToken.length === 0 || rawToken.length > 4096) return null;
  const config = serverConfig();
  if (!config || rawToken === config.key) return null;
  try {
    const { payload } = await jwtVerify(rawToken, remoteJwks(config.url), {
      issuer: `${config.url}/auth/v1`,
      audience: EXPECTED_AUDIENCE,
      algorithms: [...ALLOWED_ALGORITHMS],
    });
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    if (payload.is_anonymous === true) return null;
    return { uid: payload.sub, email: typeof payload.email === 'string' ? payload.email : null };
  } catch (error) {
    logger.warn({ error }, '[supabase] access token verification failed');
    return null;
  }
}

/** New project owners are namespaced so provider identifiers can never collide. */
export function supabaseOwnerId(uid: string): string { return `supabase:${uid}`; }


