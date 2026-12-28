// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSecret, sealSecret, SecretOpenError, type SealedSecret } from '../../crypto/aead';
import { base64ToBytes, bytesToBase64, bytesToBase64Url } from '../../crypto/encoding';
import { KeyConfigError, keyringFromEntries, keyringFromEnv, sessionSigningKey } from '../../crypto/keys';
import { readSessionCookie, sessionClearCookie, sessionSetCookie, signSession, verifySession, SESSION_AUDIENCE, SESSION_COOKIE } from '../../auth/session';

const randomKey = () => bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
const CTX = 'app:app-1:token';
const PLAINTEXT = 'sk_live_correct_horse_battery_staple';

function logSpies() {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
  return { output: () => spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join('\n'), restore: () => spies.forEach((spy) => spy.mockRestore()) };
}

let v1: string; let v2: string;
beforeEach(() => { v1 = randomKey(); v2 = randomKey(); });
afterEach(() => vi.restoreAllMocks());

describe('AES-256-GCM envelopes', () => {
  it('round-trips and writes the v1 envelope shape with a 12-byte IV and 16-byte tag', async () => {
    const keyring = await keyringFromEntries({ 1: v1 }, 1);
    const sealed = await sealSecret(PLAINTEXT, keyring, CTX);
    expect(sealed).toMatchObject({ v: 1, kv: 1 });
    expect(Buffer.from(sealed.iv, 'base64').byteLength).toBe(12);
    expect(Buffer.from(sealed.tag, 'base64').byteLength).toBe(16);
    expect(sealed.ct).not.toContain(Buffer.from(PLAINTEXT).toString('base64'));
    expect(await openSecret(sealed, keyring, CTX)).toBe(PLAINTEXT);
  });

  it('uses a fresh IV for every seal of the same plaintext', async () => {
    const keyring = await keyringFromEntries({ 1: v1 }, 1);
    const a = await sealSecret(PLAINTEXT, keyring, CTX); const b = await sealSecret(PLAINTEXT, keyring, CTX);
    expect(a.iv).not.toBe(b.iv); expect(a.ct).not.toBe(b.ct);
  });

  it('rejects tampered ciphertext, tag, IV, a wrong context, and a moved version number', async () => {
    const keyring = await keyringFromEntries({ 1: v1, 2: v2 }, 1);
    const sealed = await sealSecret(PLAINTEXT, keyring, CTX);
    const flip = (b64: string) => { const bytes = Buffer.from(b64, 'base64'); bytes[0] ^= 0x01; return bytes.toString('base64'); };
    const cases: SealedSecret[] = [{ ...sealed, ct: flip(sealed.ct) }, { ...sealed, tag: flip(sealed.tag) }, { ...sealed, iv: flip(sealed.iv) }, { ...sealed, kv: 2 }];
    for (const tampered of cases) await expect(openSecret(tampered, keyring, CTX)).rejects.toBeInstanceOf(SecretOpenError);
    await expect(openSecret(sealed, keyring, 'app:app-2:token')).rejects.toBeInstanceOf(SecretOpenError);
  });

  it('rejects malformed, non-canonical and unknown-version envelopes with one generic error', async () => {
    const keyring = await keyringFromEntries({ 1: v1 }, 1);
    const sealed = await sealSecret(PLAINTEXT, keyring, CTX);
    const malformed = [null, 'text', { ...sealed, v: 2 }, { ...sealed, iv: 'not base64!' }, { ...sealed, ct: `${sealed.ct}=` }, { ...sealed, kv: 9 }, { ...sealed, kv: 0 }];
    for (const value of malformed) await expect(openSecret(value, keyring, CTX)).rejects.toThrow('Sealed secret could not be opened.');
  });
});

describe('canonical base64', () => {
  it('accepts only the one encoding btoa produces: non-zero padding bits and missing padding are rejected', () => {
    expect(base64ToBytes('AQI=')).toEqual(new Uint8Array([1, 2]));
    expect(base64ToBytes('AQJ=')).toBeNull();
    expect(base64ToBytes('AQI')).toBeNull();
  });
});

describe('key rotation (key_version)', () => {
  it('keeps v1 ciphertext readable after rotating to v2, and new writes use v2', async () => {
    const beforeRotation = await keyringFromEntries({ 1: v1 }, 1);
    const legacy = await sealSecret(PLAINTEXT, beforeRotation, CTX);
    expect(legacy.kv).toBe(1);

    // Rotation: DATA_KEY_2 is added and DATA_KEY_CURRENT moves to 2. DATA_KEY_1 stays loaded.
    const rotated = await keyringFromEnv({ DATA_KEY_1: v1, DATA_KEY_2: v2, DATA_KEY_CURRENT: '2' });
    expect(await openSecret(legacy, rotated, CTX)).toBe(PLAINTEXT);
    const written = await sealSecret(PLAINTEXT, rotated, CTX);
    expect(written.kv).toBe(2);
    expect(await openSecret(written, rotated, CTX)).toBe(PLAINTEXT);
  });

  it('cannot open v2 ciphertext with a keyring that lacks v2, and cannot open v1 after v1 is removed', async () => {
    const rotated = await keyringFromEnv({ DATA_KEY_1: v1, DATA_KEY_2: v2, DATA_KEY_CURRENT: '2' });
    const v2Only = await sealSecret(PLAINTEXT, rotated, CTX);
    const v1Only = await sealSecret(PLAINTEXT, await keyringFromEntries({ 1: v1 }, 1), CTX);
    await expect(openSecret(v2Only, await keyringFromEntries({ 1: v1 }, 1), CTX)).rejects.toBeInstanceOf(SecretOpenError);
    // Removing v1 before re-sealing breaks v1 rows: the rotation doc requires re-sealing first.
    await expect(openSecret(v1Only, await keyringFromEntries({ 2: v2 }, 2), CTX)).rejects.toBeInstanceOf(SecretOpenError);
  });

  it('fails closed on key configuration: bad length, missing current version, bad version number', async () => {
    await expect(keyringFromEntries({ 1: bytesToBase64(new Uint8Array(16)) }, 1)).rejects.toBeInstanceOf(KeyConfigError);
    await expect(keyringFromEntries({ 1: v1 }, 2)).rejects.toThrow('Current data key version 2 is not configured.');
    await expect(keyringFromEnv({ DATA_KEY_1: v1 })).rejects.toBeInstanceOf(KeyConfigError);
    await expect(keyringFromEntries({ 0: v1 }, 0)).rejects.toBeInstanceOf(KeyConfigError);
  });

  it('never echoes key material in configuration errors', async () => {
    const bad = bytesToBase64(new Uint8Array(16));
    const error = await keyringFromEntries({ 1: bad }, 1).then(() => new Error('no error'), (caught: Error) => caught);
    expect(String(error.message)).not.toContain(bad);
  });
});

describe('plaintext never reaches logs or errors', () => {
  it('keeps secrets, keys and tokens out of console output on success and failure', async () => {
    const spies = logSpies();
    try {
      const keyring = await keyringFromEntries({ 1: v1 }, 1);
      const sealed = await sealSecret(PLAINTEXT, keyring, CTX);
      expect(await openSecret(sealed, keyring, CTX)).toBe(PLAINTEXT);
      const failure = await openSecret({ ...sealed, tag: bytesToBase64(new Uint8Array(16)) }, keyring, CTX).catch((error: Error) => error);
      const key = await sessionSigningKey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
      const token = await signSession('supabase:user-1', key, Date.now());
      await verifySession(token, key, Date.now());
      const output = spies.output();
      expect(output).not.toContain(PLAINTEXT);
      expect(output).not.toContain(v1);
      expect(output).not.toContain(token);
      expect(String((failure as Error).message)).not.toContain(PLAINTEXT);
    } finally { spies.restore(); }
  });
});

describe('control-plane session', () => {
  const now = 1_800_000_000_000;

  it('verifies a fresh token and returns its subject', async () => {
    const key = await sessionSigningKey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
    const token = await signSession('supabase:user-1', key, now, 600);
    expect(await verifySession(token, key, now + 1000)).toEqual({ sub: 'supabase:user-1', iat: now / 1000, exp: now / 1000 + 600 });
  });

  it('rejects expired, future-dated, wrong-key, tampered and wrong-audience tokens', async () => {
    const key = await sessionSigningKey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
    const other = await sessionSigningKey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
    const token = await signSession('supabase:user-1', key, now, 600);
    expect(await verifySession(token, key, now + 601_000)).toBeNull();
    expect(await verifySession(token, key, now - 3_600_000)).toBeNull();
    expect(await verifySession(token, other, now)).toBeNull();
    const [h, , s] = token.split('.');
    const forgedPayload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ iss: 'catalystlab', aud: SESSION_AUDIENCE, sub: 'supabase:admin', iat: now / 1000, exp: now / 1000 + 600 })));
    expect(await verifySession(`${h}.${forgedPayload}.${s}`, key, now)).toBeNull();
    const wrongAud = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${h}.${bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ iss: 'catalystlab', aud: 'evil.example', sub: 'x', iat: now / 1000, exp: now / 1000 + 60 })))}`));
    const wrongAudToken = `${h}.${bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ iss: 'catalystlab', aud: 'evil.example', sub: 'x', iat: now / 1000, exp: now / 1000 + 60 })))}.${bytesToBase64Url(new Uint8Array(wrongAud))}`;
    expect(await verifySession(wrongAudToken, key, now)).toBeNull();
  });

  it('rejects alg none and any algorithm other than HS256', async () => {
    const key = await sessionSigningKey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
    const body = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ iss: 'catalystlab', aud: SESSION_AUDIENCE, sub: 'x', iat: now / 1000, exp: now / 1000 + 60 })));
    const none = `${bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'none', typ: 'JWT' })))}.${body}.`;
    expect(await verifySession(none, key, now)).toBeNull();
    expect(await verifySession('a.b', key, now)).toBeNull();
  });

  it('caps the lifetime at one hour regardless of the requested TTL', async () => {
    const key = await sessionSigningKey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
    const claims = await verifySession(await signSession('supabase:user-1', key, now, 86_400), key, now);
    expect(claims!.exp - claims!.iat).toBe(3600);
  });

  it('uses a Host- cookie with no Domain attribute, Secure, HttpOnly and SameSite=Strict', () => {
    const cookie = sessionSetCookie('abc.def.ghi', 900);
    expect(cookie.startsWith(`${SESSION_COOKIE}=abc.def.ghi;`)).toBe(true);
    for (const attribute of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict', 'Max-Age=900']) expect(cookie).toContain(attribute);
    expect(cookie.toLowerCase()).not.toContain('domain=');
    expect(sessionClearCookie()).toContain('Max-Age=0');
  });

  it('reads only the exact Host- cookie name from a header', () => {
    expect(readSessionCookie('theme=dark; __Host-clab_session=tok123; other=1')).toBe('tok123');
    expect(readSessionCookie('clab_session=evil')).toBeNull();
    expect(readSessionCookie(null)).toBeNull();
  });
});
