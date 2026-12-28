export const ZONE = 'catalystlab.tech';

export const WORKER_ROUTES = {
  marketing: 'catalystlab.tech, www.catalystlab.tech',
  tenant: '*.catalystlab.tech/*',
  deploy: 'api.catalystlab.tech/*',
  webhook: 'hooks.catalystlab.tech/*',
  oauth: 'auth.catalystlab.tech/*',
} as const;

export const RESERVED_LABELS = new Set(['www', 'staging', 'api', 'hooks', 'auth']);

export function isLocalHostname(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname.toLowerCase());
}

export type HostParseResult = { ok: true; label: string } | { ok: false; reason: 'outside-zone' | 'missing-label' | 'multi-label' | 'invalid-label' | 'reserved' };

export function parseHost(hostname: string): HostParseResult {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.endsWith(`.${ZONE}`)) return { ok: false, reason: 'outside-zone' };
  const label = host.slice(0, -(ZONE.length + 1));
  if (!label) return { ok: false, reason: 'missing-label' };
  if (label.includes('.')) return { ok: false, reason: 'multi-label' };
  if (label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return { ok: false, reason: 'invalid-label' };
  // IDN/punycode labels are a homoglyph vector for tenant names; only plain ASCII LDH labels are tenants.
  if (label.startsWith('xn--')) return { ok: false, reason: 'invalid-label' };
  if (RESERVED_LABELS.has(label)) return { ok: false, reason: 'reserved' };
  return { ok: true, label };
}

export function tenantLabel(hostname: string): string | null {
  const result = parseHost(hostname);
  return result.ok ? result.label : null;
}

export function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
