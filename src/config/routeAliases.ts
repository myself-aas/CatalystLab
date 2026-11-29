/**
 * Permanent 301s for paths the CatalystLab telemetry platform used to publish.
 * The site is now an affiliate review publication; the map below points the
 * old indexed URLs at the closest living page so link equity is consolidated
 * instead of dropped on the floor.
 *
 * Rules:
 *   - a key must not also be a value (no chains);
 *   - every value must be a route that still exists in `src/App.tsx`;
 *   - `src/tests/unit/routeAliases.test.ts` asserts both, plus parity with
 *     `public/_redirects`.
 */
export const ROUTE_ALIASES: Readonly<Record<string, string>> = {
  // The old product surface. The closest living equivalents.
  '/pricing': '/',
  '/products': '/kits',
  '/plugins': '/kits',
  '/integrations': '/kits',
  '/engines': '/best',
  '/hub': '/best',
  '/services': '/best',
  '/tools': '/best',

  // Old engine pages had no equivalent; the buying guides are the successor
  // content for "what should I run in my home lab".
  '/health': '/best',
  '/latency': '/best',
  '/ai-readiness': '/best',
  '/compliance': '/best',
  '/eco-audit': '/best',
  '/migration': '/best',
  '/repo-scanner': '/best',
  '/llmo': '/best',
  '/master-audit': '/methodology',
  '/launch-audit': '/methodology',
  '/audit': '/methodology',
  '/master-audit-execution': '/methodology',

  // Old comparison and reports surfaces.
  '/compare': '/experiments',
  '/reports': '/experiments',
  '/report': '/experiments',

  // Editorial surfaces keep their slots.
  '/insights': '/blogs',
  '/methodology-docs': '/methodology',

  // Auth and account surfaces no longer exist.
  '/login': '/',
  '/signin': '/',
  '/register': '/',
  '/signup': '/',
  '/forgot-password': '/',
  '/reset-password': '/',
  '/dashboard': '/',
  '/user-dashboard': '/',
  '/admin': '/',
  '/app': '/',
  '/hud': '/',

  // Developer surfaces from the old platform.
  '/api-docs': '/methodology',
  '/api-reference': '/methodology',
  '/developer/api': '/methodology',
  '/playground': '/methodology',
  '/design-system': '/methodology',

  // The refund page no longer exists (there is nothing to refund); the
  // disclosure page is the trust anchor now.
  '/refund': '/disclosure',
  '/security': '/methodology'
};

/** Prefix aliases that need a splat rather than an exact match. */
export const SPLAT_ALIASES: Readonly<Record<string, string>> = {
  '/docs': '/methodology',
  '/blog': '/blogs',
  '/playground': '/methodology'
};

export function aliasTargetFor(rawPath: string): string | undefined {
  const path = rawPath.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  return ROUTE_ALIASES[path];
}

/** `/docs/<anything>` -> `/methodology`, everything else untouched. */
export function splatAliasFor(rawPath: string): string | undefined {
  const path = rawPath.split('?')[0].split('#')[0];
  for (const [from, to] of Object.entries(SPLAT_ALIASES)) {
    if (path === from) return to;
    if (path.startsWith(`${from}/`)) return to;
  }
  return undefined;
}
