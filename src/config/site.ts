const DEFAULT_ORIGIN = 'https://www.catalystlab.tech';

function configuredOrigin(): string {
  const viteEnv = typeof import.meta !== 'undefined'
    ? (import.meta as { env?: Record<string, string | undefined> }).env
    : undefined;
  const viteOrigin = viteEnv?.VITE_APP_ORIGIN?.trim();
  if (viteOrigin) return viteOrigin.replace(/\/+$/, '');

  const nodeOrigin = typeof process !== 'undefined' ? process.env?.APP_ORIGIN?.trim() : undefined;
  return nodeOrigin ? nodeOrigin.replace(/\/+$/, '') : DEFAULT_ORIGIN;
}

export const SITE_ORIGIN = configuredOrigin();
export const ENTITY_NAME = 'CatalystLab';
export const SUPPORT_MAILBOX = 'support@catalystlab.tech';
export const LEGAL_MAILBOX = 'legal@catalystlab.tech';

export function robotsDirectiveFor(_path: string): string {
  return 'noindex, nofollow';
}

export function canonicalUrlFor(rawPath: string): string {
  const path = rawPath.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  return `${SITE_ORIGIN}${path}`;
}
