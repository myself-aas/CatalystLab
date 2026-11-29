// Single source of truth for the site's public identity and indexing policy.
//
//   CatalystLab.tech — tools for makers, students, remote workers
//   and home-lab builders. Every score is produced from a published rubric
//   (see /methodology); every outbound retail link is an Amazon Associates
//   link and is labelled as such.

const DEFAULT_ORIGIN = 'https://www.catalystlab.tech';

/**
 * The origin every canonical, og:url and sitemap entry is composed from.
 * `VITE_APP_ORIGIN` (client build) and `APP_ORIGIN` (Node: prerender script,
 * server, `npm run check:env`) override it, so a staging deployment does not
 * publish www-canonical URLs pointing at production.
 */
function configuredOrigin(): string {
  const viteEnv =
    typeof import.meta !== 'undefined'
      ? (import.meta as { env?: Record<string, string | undefined> }).env
      : undefined;
  const fromVite = viteEnv?.VITE_APP_ORIGIN?.trim();
  if (fromVite) return fromVite.replace(/\/+$/, '');

  const fromNode = typeof process !== 'undefined' ? process.env?.APP_ORIGIN?.trim() : undefined;
  if (fromNode) return fromNode.replace(/\/+$/, '');

  return DEFAULT_ORIGIN;
}

export const SITE_ORIGIN = configuredOrigin();

/** Registered entity name used in structured data and legal copy. */
export const ENTITY_NAME = 'CatalystLab Inc.';

/** Monitored mailboxes (no other contact addresses are published). */
export const SUPPORT_MAILBOX = 'support@catalystlab.tech';
export const TIPS_MAILBOX = 'tips@catalystlab.tech';
export const LEGAL_MAILBOX = 'legal@catalystlab.tech';

/** Amazon Associates store id. Overridable at build time. */
export const AMAZON_ASSOCIATE_TAG =
  (typeof import.meta !== 'undefined'
    ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_AMAZON_ASSOCIATE_TAG
    : undefined) ?? 'catalystlab-20';

/**
 * Editor and utility surfaces that must never be indexed. The affiliate site
 * has no authenticated UI; only preview/404 shells live here.
 */
export const APP_ROUTE_PREFIXES = ['/preview'] as const;

function normalizePath(raw: string): string {
  const withoutQuery = raw.split('?')[0].split('#')[0];
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed || '/';
}

function matchesPrefixes(path: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function isAppRoute(rawPath: string): boolean {
  return matchesPrefixes(normalizePath(rawPath), APP_ROUTE_PREFIXES);
}

export function isNoindexSurface(rawPath: string): boolean {
  return isAppRoute(rawPath);
}

/**
 * The robots directive for a path. 404 shells opt out explicitly; everything
 * else on this site is indexable content.
 */
export function robotsDirectiveFor(rawPath: string): string {
  if (isNoindexSurface(rawPath)) return 'noindex, nofollow';
  return 'index, follow, max-snippet:-1, max-image-preview:large';
}

/** Absolute canonical URL for a path on the canonical host. */
export function canonicalUrlFor(rawPath: string): string {
  const path = normalizePath(rawPath);
  return `${SITE_ORIGIN}${path === '/' ? '/' : path}`;
}
