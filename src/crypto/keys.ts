import { base64ToBytes } from './encoding';

/**
 * Data keys live only in Wrangler secrets: DATA_KEY_<n> holds base64 of 32 random bytes, and DATA_KEY_CURRENT names the
 * version used for new writes. Older versions stay loaded so existing ciphertext can still be opened during rotation.
 */
export interface Keyring {
  current(): { version: number; key: CryptoKey };
  get(version: number): CryptoKey | undefined;
}

export class KeyConfigError extends Error {
  constructor(message: string) { super(message); this.name = 'KeyConfigError'; }
}

const KEY_BYTES = 32;

async function importAesKey(base64: string): Promise<CryptoKey> {
  const bytes = base64ToBytes(base64);
  if (!bytes || bytes.byteLength !== KEY_BYTES) throw new KeyConfigError('Data key must be base64 of exactly 32 bytes.');
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Builds a keyring from explicit base64 keys. Error messages never include key material. */
export async function keyringFromEntries(entries: Record<number, string>, currentVersion: number): Promise<Keyring> {
  const keys = new Map<number, CryptoKey>();
  for (const [version, base64] of Object.entries(entries)) {
    const number = Number(version);
    if (!Number.isSafeInteger(number) || number < 1) throw new KeyConfigError('Key versions are positive integers.');
    keys.set(number, await importAesKey(base64));
  }
  const current = keys.get(currentVersion);
  if (!current) throw new KeyConfigError(`Current data key version ${currentVersion} is not configured.`);
  return {
    current: () => ({ version: currentVersion, key: current }),
    get: (version) => keys.get(version),
  };
}

/** Reads DATA_KEY_<n> secrets and DATA_KEY_CURRENT from a Worker environment. */
export async function keyringFromEnv(env: Record<string, unknown>): Promise<Keyring> {
  const entries: Record<number, string> = {};
  for (const [name, value] of Object.entries(env)) {
    const match = /^DATA_KEY_(\d+)$/.exec(name);
    if (match && typeof value === 'string') entries[Number(match[1])] = value;
  }
  const current = Number(env.DATA_KEY_CURRENT);
  if (!Number.isSafeInteger(current) || current < 1) throw new KeyConfigError('DATA_KEY_CURRENT must name a configured version.');
  return keyringFromEntries(entries, current);
}

/** HMAC key for control-plane session tokens; separate from data keys so one rotation never affects the other. */
export async function sessionSigningKey(base64: string | undefined): Promise<CryptoKey> {
  const bytes = base64 ? base64ToBytes(base64) : null;
  if (!bytes || bytes.byteLength < KEY_BYTES) throw new KeyConfigError('SESSION_SIGNING_KEY must be base64 of at least 32 bytes.');
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
