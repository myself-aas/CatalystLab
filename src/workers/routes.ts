export const ZONE = 'catalystlab.tech';

export const WORKER_ROUTES = {
  marketing: 'www.catalystlab.tech/*',
  tenant: '*.catalystlab.tech/*',
  deploy: 'api.catalystlab.tech/*',
  webhook: 'hooks.catalystlab.tech/*',
  oauth: 'auth.catalystlab.tech/*',
} as const;

export const RESERVED_LABELS = new Set(['www', 'staging', 'api', 'hooks', 'auth']);

export function isLocalHostname(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname.toLowerCase());
}

export function tenantLabel(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.endsWith(`.${ZONE}`)) return null;
  const label = host.slice(0, -(ZONE.length + 1));
  if (!label || label.includes('.') || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label) || RESERVED_LABELS.has(label)) return null;
  return label;
}

export function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}

export function methodNotAllowed(): Response {
  return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' } });
}
