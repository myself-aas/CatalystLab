const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const utf8Encoder = new TextEncoder();

/** UTF-8 bytes typed for WebCrypto BufferSource arguments. */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return utf8Encoder.encode(text) as Uint8Array<ArrayBuffer>;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Strict standard base64: rejects anything btoa would not produce, so envelopes have one canonical form. */
export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (typeof value !== 'string' || value.length % 4 !== 0 || !B64.test(value)) return null;
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytesToBase64(bytes) === value ? bytes : null;
  } catch { return null; }
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) return null;
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(value.length + ((4 - (value.length % 4)) % 4), '=');
  return base64ToBytes(padded);
}
