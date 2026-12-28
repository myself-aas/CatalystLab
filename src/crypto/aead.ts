import type { Keyring } from './keys';
import { base64ToBytes, bytesToBase64, utf8 } from './encoding';

/** Versioned envelope stored in D1 as JSON. `ct` and `tag` are separate so the tag is explicit, as the plan requires. */
export interface SealedSecret { v: 1; kv: number; iv: string; ct: string; tag: string }

const IV_BYTES = 12;
const TAG_BYTES = 16;
const decoder = new TextDecoder();

/** One generic failure for every open error: tampering, wrong context, or unknown version reveal nothing useful. */
export class SecretOpenError extends Error {
  constructor() { super('Sealed secret could not be opened.'); this.name = 'SecretOpenError'; }
}

/** The context binds ciphertext to its row (for example `app:<id>:token`), so envelopes cannot be moved between rows. */
function additionalData(context: string, version: number): Uint8Array<ArrayBuffer> {
  if (!context || context.length > 256) throw new Error('Seal context must be 1–256 characters.');
  return utf8(`${context}\n${version}`);
}

export async function sealSecret(plaintext: string, keyring: Keyring, context: string): Promise<SealedSecret> {
  const { version, key } = keyring.current();
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(context, version), tagLength: TAG_BYTES * 8 }, key, utf8(plaintext)));
  const ct = sealed.subarray(0, sealed.byteLength - TAG_BYTES);
  const tag = sealed.subarray(sealed.byteLength - TAG_BYTES);
  return { v: 1, kv: version, iv: bytesToBase64(iv), ct: bytesToBase64(ct), tag: bytesToBase64(tag) };
}

function parse(value: unknown): { kv: number; iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer>; tag: Uint8Array<ArrayBuffer> } {
  if (!value || typeof value !== 'object') throw new SecretOpenError();
  const envelope = value as Partial<SealedSecret>;
  const iv = typeof envelope.iv === 'string' ? base64ToBytes(envelope.iv) : null;
  const ct = typeof envelope.ct === 'string' ? base64ToBytes(envelope.ct) : null;
  const tag = typeof envelope.tag === 'string' ? base64ToBytes(envelope.tag) : null;
  if (envelope.v !== 1 || !Number.isSafeInteger(envelope.kv) || (envelope.kv as number) < 1 || !iv || iv.byteLength !== IV_BYTES || !ct || !tag || tag.byteLength !== TAG_BYTES) throw new SecretOpenError();
  return { kv: envelope.kv as number, iv, ct, tag };
}

export async function openSecret(value: unknown, keyring: Keyring, context: string): Promise<string> {
  const { kv, iv, ct, tag } = parse(value);
  const key = keyring.get(kv);
  if (!key) throw new SecretOpenError();
  const sealed = new Uint8Array(ct.byteLength + tag.byteLength);
  sealed.set(ct, 0); sealed.set(tag, ct.byteLength);
  try {
    return decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: additionalData(context, kv), tagLength: TAG_BYTES * 8 }, key, sealed));
  } catch {
    throw new SecretOpenError();
  }
}
