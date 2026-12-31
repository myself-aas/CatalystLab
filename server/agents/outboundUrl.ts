/**
 * SSRF-hardened validation for every outbound endpoint URL (Plan 04).
 * Contract: https only, no embedded credentials, no fragments, no
 * localhost/trailing-dot/underscore hostnames, no `.invalid` endpoints
 * (reserved for the mock provider), and no private/loopback/link-local/
 * reserved IP literals — including decimal/octal/hex integer forms that
 * URL parsers would otherwise normalize into reachability.
 *
 * DNS-resolution pinning is deferred (no API host owns resolution yet);
 * these literal/name checks are the tested contract. Callers performing
 * real fetches must additionally refuse redirects (`redirect: 'error'`).
 */

export type OutboundUrlErrorCode = 'invalid-url' | 'scheme' | 'credentials' | 'fragment' | 'host' | 'ip';

export class OutboundUrlError extends Error {
  readonly code: OutboundUrlErrorCode;
  constructor(code: OutboundUrlErrorCode, message: string) {
    super(message);
    this.name = 'OutboundUrlError';
    this.code = code;
  }
}

export interface OutboundUrlOptions {
  /**
   * Test-only allowance predicate (e.g. admits `https://mock.invalid`).
   * Production wiring must never set this.
   */
  allowMockHost?: (url: URL) => boolean;
}

function parseIpv4Part(part: string): number | null {
  if (part === '') return null;
  if (/^0x[0-9a-f]+$/i.test(part)) {
    const value = Number.parseInt(part, 16);
    return Number.isSafeInteger(value) ? value : null;
  }
  if (/^\d+$/.test(part)) {
    if (part.length > 1 && part.startsWith('0')) {
      if (!/^[0-7]+$/.test(part)) return null;
      const value = Number.parseInt(part, 8);
      return Number.isSafeInteger(value) ? value : null;
    }
    const value = Number.parseInt(part, 10);
    return Number.isSafeInteger(value) ? value : null;
  }
  return null;
}

/** inet_aton-style numeric IPv4 forms (1–4 parts, hex/octal/decimal) → 32-bit address. */
function parseNumericIpv4(hostname: string): number | null {
  const parts = hostname.split('.');
  if (parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    const value = parseIpv4Part(part);
    if (value === null) return null;
    nums.push(value);
  }
  for (let i = 0; i < nums.length - 1; i += 1) {
    if (nums[i] > 255) return null;
  }
  const last = nums[nums.length - 1];
  if (last >= 256 ** (5 - nums.length)) return null;
  let addr = last;
  for (let i = 0; i < nums.length - 1; i += 1) {
    addr += nums[i] * 256 ** (3 - i);
  }
  return addr >>> 0;
}

function isBlockedIpv4(addr: number): boolean {
  const a = (addr >>> 24) & 0xff;
  const b = (addr >>> 16) & 0xff;
  const c = (addr >>> 8) & 0xff;
  if (a === 0) return true; // 0.0.0.0/8 "this host"
  if (a === 10) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 incl. TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

function isBlockedIpv6(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === '::1' || h === '::') return true;
  const first = h.split(':')[0];
  const firstValue = first === '' ? 0 : Number.parseInt(first, 16);
  if (Number.isSafeInteger(firstValue)) {
    if (firstValue >= 0xfe80 && firstValue <= 0xfebf) return true; // fe80::/10 link-local
    if (firstValue >= 0xfc00 && firstValue <= 0xfdff) return true; // fc00::/7 unique-local
  }
  if (h.startsWith('::ffff:')) {
    const tail = h.slice('::ffff:'.length);
    const dotted = parseNumericIpv4(tail);
    if (dotted !== null) return isBlockedIpv4(dotted);
    const hextets = tail.split(':');
    if (hextets.length === 2) {
      const hi = Number.parseInt(hextets[0], 16);
      const lo = Number.parseInt(hextets[1], 16);
      if (Number.isSafeInteger(hi) && Number.isSafeInteger(lo)) {
        return isBlockedIpv4(((hi << 16) | lo) >>> 0);
      }
    }
  }
  return false;
}

export function validateOutboundUrl(raw: string, options: OutboundUrlOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OutboundUrlError('invalid-url', 'Outbound URL is not a valid URL.');
  }
  if (url.protocol !== 'https:') {
    throw new OutboundUrlError('scheme', 'Outbound endpoints must use https.');
  }
  if (url.username || url.password) {
    throw new OutboundUrlError('credentials', 'Outbound URLs must not embed credentials.');
  }
  if (url.hash) {
    throw new OutboundUrlError('fragment', 'Outbound endpoint URLs must not contain a fragment.');
  }
  if (options.allowMockHost?.(url)) return url;

  const host = url.hostname;
  if (!host) {
    throw new OutboundUrlError('host', 'Outbound URL must name a host.');
  }
  if (host.endsWith('.invalid')) {
    throw new OutboundUrlError('host', 'The .invalid suffix is reserved for the mock provider.');
  }
  if (host.endsWith('.')) {
    throw new OutboundUrlError('host', 'Trailing-dot hostnames are not allowed.');
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new OutboundUrlError('host', 'Localhost endpoints are not allowed.');
  }
  if (host.includes('%')) {
    throw new OutboundUrlError('host', 'Zone identifiers are not allowed in outbound endpoints.');
  }
  if (host.includes(':')) {
    // Node's URL keeps the brackets on IPv6 hostnames (`[::1]`).
    const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
    if (isBlockedIpv6(bare)) {
      throw new OutboundUrlError('ip', 'Outbound endpoints must not use private or reserved IP addresses.');
    }
    return url;
  }
  const numeric = parseNumericIpv4(host);
  if (numeric !== null) {
    if (isBlockedIpv4(numeric)) {
      throw new OutboundUrlError('ip', 'Outbound endpoints must not use private or reserved IP addresses.');
    }
    return url;
  }
  const labels = host.split('.');
  if (
    labels.length < 2
    || host.length > 253
    || labels.some((label) => label.length === 0 || label.length > 63 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i.test(label))
  ) {
    throw new OutboundUrlError('host', 'Outbound endpoint host is not a public hostname.');
  }
  return url;
}
