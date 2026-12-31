// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey, type JWK } from 'jose';

const envKeys = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

const PROJECT_URL = 'https://project.supabase.co';
const ISSUER = `${PROJECT_URL}/auth/v1`;
const KID = 'test-key-1';

let signingKey: CryptoKey;
let publicJwk: JWK;

beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  signingKey = pair.privateKey;
  publicJwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'ES256', use: 'sig' };
});

function clearConfig(): void { for (const key of envKeys) delete process.env[key]; }
async function loadServerAuth() { vi.resetModules(); return import('../../../src/lib/serverAuth'); }

function stubJwksFetch(jwks: unknown) {
  const fetcher = vi.fn(async (url: unknown) => {
    if (String(url).includes('/.well-known/jwks.json')) {
      return new Response(JSON.stringify(jwks), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

function stubJwksFailure(mode: 'http500' | 'throw') {
  const fetcher = vi.fn(async () => {
    if (mode === 'throw') throw new Error('network unavailable');
    return new Response('boom', { status: 500 });
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

interface SignOptions {
  alg?: string;
  key?: CryptoKey | Uint8Array;
  kid?: string;
  issuer?: string;
  audience?: string;
  subject?: string;
  expiresAt?: number;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

async function signToken(claims: Record<string, unknown> = {}, options: SignOptions = {}): Promise<string> {
  const now = nowSeconds();
  return new SignJWT({ role: 'authenticated', email: 'person@example.test', ...claims })
    .setProtectedHeader({ alg: options.alg ?? 'ES256', kid: options.kid ?? KID })
    .setIssuer(options.issuer ?? ISSUER)
    .setAudience(options.audience ?? 'authenticated')
    .setSubject(options.subject ?? 'supabase-user')
    .setIssuedAt(now)
    .setExpirationTime(options.expiresAt ?? now + 3600)
    .sign(options.key ?? signingKey);
}

function configureValidJwks() {
  process.env.SUPABASE_URL = PROJECT_URL;
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_example';
  return stubJwksFetch({ keys: [publicJwk] });
}

beforeEach(() => {
  clearConfig();
});

afterEach(() => {
  clearConfig();
  vi.unstubAllGlobals();
  for (const key of envKeys) { const value = originalEnv.get(key); if (value !== undefined) process.env[key] = value; }
  vi.resetModules();
});

describe('Supabase server verification (JWKS, A4)', () => {
  it('fails closed without fetching when no project configuration is available', async () => {
    const fetcher = stubJwksFetch({ keys: [publicJwk] });
    const { verifySupabaseAccessToken } = await loadServerAuth();
    expect(await verifySupabaseAccessToken('any-token')).toBeNull();
    expect(await verifySupabaseAccessToken(undefined)).toBeNull();
    expect(await verifySupabaseAccessToken('')).toBeNull();
    expect(await verifySupabaseAccessToken(123)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('requires a project URL and public key and rejects secret keys without fetching', async () => {
    const fetcher = stubJwksFetch({ keys: [publicJwk] });
    process.env.SUPABASE_URL = PROJECT_URL;
    const first = await loadServerAuth();
    expect(await first.verifySupabaseAccessToken('token')).toBeNull();
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_secret_example';
    const second = await loadServerAuth();
    expect(await second.verifySupabaseAccessToken('token')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('verifies a correctly signed token locally via JWKS and returns only the identity', async () => {
    const fetcher = configureValidJwks();
    const { verifySupabaseAccessToken } = await loadServerAuth();
    const token = await signToken();
    await expect(verifySupabaseAccessToken(token)).resolves.toEqual({ uid: 'supabase-user', email: 'person@example.test' });
    const urls = fetcher.mock.calls.map((call) => String(call[0]));
    expect(urls.length).toBeGreaterThanOrEqual(1);
    expect(urls.every((url) => url === `${ISSUER}/.well-known/jwks.json`)).toBe(true);
  });

  it('accepts explicitly available Vite public configuration as a runtime fallback', async () => {
    process.env.VITE_SUPABASE_URL = PROJECT_URL;
    process.env.VITE_SUPABASE_ANON_KEY = 'legacy-anon';
    stubJwksFetch({ keys: [publicJwk] });
    const { verifySupabaseAccessToken } = await loadServerAuth();
    const token = await signToken();
    await expect(verifySupabaseAccessToken(token)).resolves.toMatchObject({ uid: 'supabase-user' });
  });

  it('rejects the public key presented as a bearer token', async () => {
    configureValidJwks();
    const { verifySupabaseAccessToken } = await loadServerAuth();
    expect(await verifySupabaseAccessToken('sb_publishable_example')).toBeNull();
  });

  it('rejects expired, wrong-issuer, and wrong-audience tokens', async () => {
    configureValidJwks();
    const { verifySupabaseAccessToken } = await loadServerAuth();
    expect(await verifySupabaseAccessToken(await signToken({}, { expiresAt: nowSeconds() - 3600 }))).toBeNull();
    expect(await verifySupabaseAccessToken(await signToken({}, { issuer: 'https://evil.supabase.co/auth/v1' }))).toBeNull();
    expect(await verifySupabaseAccessToken(await signToken({}, { audience: 'anon' }))).toBeNull();
  });

  it('rejects tampered payloads and tokens signed by a different key', async () => {
    configureValidJwks();
    const { verifySupabaseAccessToken } = await loadServerAuth();
    const valid = await signToken();
    const [header, , signature] = valid.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({
      sub: 'attacker', role: 'authenticated', iss: ISSUER, aud: 'authenticated',
      exp: nowSeconds() + 3600, iat: nowSeconds(),
    })).toString('base64url');
    expect(await verifySupabaseAccessToken(`${header}.${forgedPayload}.${signature}`)).toBeNull();

    const other = await generateKeyPair('ES256', { extractable: true });
    expect(await verifySupabaseAccessToken(await signToken({}, { key: other.privateKey }))).toBeNull();
  });

  it('rejects HS256 confusion attempts and unsigned alg=none tokens', async () => {
    configureValidJwks();
    const { verifySupabaseAccessToken } = await loadServerAuth();
    const confusionKey = new TextEncoder().encode(String(publicJwk.x));
    const hsToken = await signToken({}, { alg: 'HS256', key: confusionKey });
    expect(await verifySupabaseAccessToken(hsToken)).toBeNull();

    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const noneToken = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: 'supabase-user', iss: ISSUER, aud: 'authenticated', exp: nowSeconds() + 3600 })}.`;
    expect(await verifySupabaseAccessToken(noneToken)).toBeNull();
  });

  it('rejects anonymous identities and tokens without a subject', async () => {
    configureValidJwks();
    const { verifySupabaseAccessToken } = await loadServerAuth();
    expect(await verifySupabaseAccessToken(await signToken({ is_anonymous: true }))).toBeNull();
    expect(await verifySupabaseAccessToken(await signToken({}, { subject: '' }))).toBeNull();
  });

  it('fails closed when JWKS cannot be fetched', async () => {
    process.env.SUPABASE_URL = PROJECT_URL;
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_example';
    const token = await signToken();
    stubJwksFailure('http500');
    const first = await loadServerAuth();
    expect(await first.verifySupabaseAccessToken(token)).toBeNull();

    vi.resetModules();
    stubJwksFailure('throw');
    const second = await import('../../../src/lib/serverAuth');
    expect(await second.verifySupabaseAccessToken(token)).toBeNull();
  });

  it('namespaces Supabase owner IDs without colliding with legacy owners', async () => {
    const { supabaseOwnerId } = await loadServerAuth();
    expect(supabaseOwnerId('uid-123')).toBe('supabase:uid-123');
    expect(supabaseOwnerId('uid-123')).not.toBe('firebase:uid-123');
  });
});
