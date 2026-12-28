import { base64UrlToBytes, bytesToBase64Url, utf8 } from '../crypto/encoding';

/** Control-plane session: an HS256 JWT valid only for api.catalystlab.tech, carried in a Host- cookie. */
export const SESSION_AUDIENCE = 'api.catalystlab.tech';
export const SESSION_ISSUER = 'catalystlab';
export const SESSION_COOKIE = '__Host-clab_session';
export const SESSION_MAX_TTL_SECONDS = 3600;
export const SESSION_DEFAULT_TTL_SECONDS = 900;
const CLOCK_SKEW_SECONDS = 60;
const decoder = new TextDecoder();

export interface SessionClaims { sub: string; iat: number; exp: number }

export async function signSession(subject: string, key: CryptoKey, now: number, ttlSeconds = SESSION_DEFAULT_TTL_SECONDS): Promise<string> {
  if (!subject || subject.length > 256) throw new Error('Session subject must be 1–256 characters.');
  const ttl = Math.min(Math.max(1, Math.floor(ttlSeconds)), SESSION_MAX_TTL_SECONDS);
  const iat = Math.floor(now / 1000);
  const header = bytesToBase64Url(utf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = bytesToBase64Url(utf8(JSON.stringify({ iss: SESSION_ISSUER, aud: SESSION_AUDIENCE, sub: subject, iat, exp: iat + ttl })));
  const data = `${header}.${payload}`;
  const signature = await crypto.subtle.sign('HMAC', key, utf8(data));
  return `${data}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** Returns claims only after the signature, algorithm, audience, issuer and time window all pass. */
export async function verifySession(token: string, key: CryptoKey, now: number): Promise<SessionClaims | null> {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const signed = base64UrlToBytes(signature);
  if (!signed || !(await crypto.subtle.verify('HMAC', key, signed, utf8(`${header}.${payload}`)))) return null;
  const headerBytes = base64UrlToBytes(header); const payloadBytes = base64UrlToBytes(payload);
  if (!headerBytes || !payloadBytes) return null;
  try {
    const parsedHeader = JSON.parse(decoder.decode(headerBytes)) as { alg?: unknown; typ?: unknown };
    if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'JWT') return null;
    const claims = JSON.parse(decoder.decode(payloadBytes)) as Partial<SessionClaims> & { iss?: unknown; aud?: unknown };
    const current = Math.floor(now / 1000);
    if (claims.iss !== SESSION_ISSUER || claims.aud !== SESSION_AUDIENCE) return null;
    if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.iat !== 'number' || typeof claims.exp !== 'number') return null;
    if (claims.iat > current + CLOCK_SKEW_SECONDS || claims.exp <= current) return null;
    if (claims.exp - claims.iat > SESSION_MAX_TTL_SECONDS) return null;
    return { sub: claims.sub, iat: claims.iat, exp: claims.exp };
  } catch { return null; }
}

/** Host- prefix: Secure, Path=/, and no Domain attribute, so the cookie stays on exactly this host. */
export function sessionSetCookie(token: string, maxAgeSeconds = SESSION_DEFAULT_TTL_SECONDS): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${Math.min(Math.max(0, Math.floor(maxAgeSeconds)), SESSION_MAX_TTL_SECONDS)}`;
}

export function sessionClearCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export function readSessionCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === SESSION_COOKIE) return part.slice(index + 1).trim() || null;
  }
  return null;
}
