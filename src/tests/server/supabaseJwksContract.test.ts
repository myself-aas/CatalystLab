// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey, type JWK } from 'jose';

const config = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'] as const;

const PROJECT_URL = 'https://project.supabase.co';
const ISSUER = `${PROJECT_URL}/auth/v1`;
const KID = 'contract-key-1';

let signingKey: CryptoKey;
let publicJwk: JWK;

beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  signingKey = pair.privateKey;
  publicJwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'ES256', use: 'sig' };
});

function configured() {
  for (const key of config) vi.stubEnv(key, '');
  vi.stubEnv('SUPABASE_URL', PROJECT_URL);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
}

async function signToken(kid: string = KID): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role: 'authenticated', email: 'user@example.test' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setIssuer(ISSUER)
    .setAudience('authenticated')
    .setSubject('verified-user')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(signingKey);
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

describe('JWKS verification contract (A4)', () => {
  it('fetches only the public JWKS endpoint and caches it across verifications', async () => {
    configured();
    const fetcher = vi.fn(async (url: unknown) => {
      if (String(url) === `${ISSUER}/.well-known/jwks.json`) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetcher);
    const { verifySupabaseAccessToken } = await import('../../../src/lib/serverAuth');
    const token = await signToken();
    await expect(verifySupabaseAccessToken(token)).resolves.toEqual({ uid: 'verified-user', email: 'user@example.test' });
    await expect(verifySupabaseAccessToken(token)).resolves.toEqual({ uid: 'verified-user', email: 'user@example.test' });
    // One JWKS fetch total; never the getUser endpoint; no credential headers.
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/.well-known/jwks.json`);
    const headers = new Headers(options?.headers as HeadersInit | undefined);
    expect(headers.get('apikey')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
  });

  it('rejects tokens whose kid is not in the published JWKS', async () => {
    configured();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetcher);
    const { verifySupabaseAccessToken } = await import('../../../src/lib/serverAuth');
    expect(await verifySupabaseAccessToken(await signToken('unknown-kid'))).toBeNull();
  });
});
