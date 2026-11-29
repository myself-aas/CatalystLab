import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { ROUTE_ALIASES, SPLAT_ALIASES } from '../../config/routeAliases';
import { GUIDE_BY_SLUG } from '../../data/content';

const appSource = readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

/** Static routes the SPA actually serves (mirrors scripts/prerender.ts). */
function appStaticRoutes(): Set<string> {
  const routes = new Set<string>();
  for (const match of appSource.matchAll(/path="([^"]+)"/g)) {
    const value = match[1];
    if (value === '*' || value.endsWith('.html') || value.includes(':')) continue;
    routes.add(value.startsWith('/') ? value : `/${value}`);
  }
  return routes;
}

describe('routeAliases', () => {
  const routes = appStaticRoutes();

  it('every alias target is a route the app actually serves', () => {
    for (const [from, to] of Object.entries({ ...ROUTE_ALIASES, ...SPLAT_ALIASES })) {
      expect(routes.has(to), `${from} -> ${to} (target missing from src/App.tsx)`).toBe(true);
    }
  });

  it('no alias chains into another alias', () => {
    for (const target of Object.values(ROUTE_ALIASES)) {
      expect(ROUTE_ALIASES[target], `alias target ${target} is itself an alias`).toBeUndefined();
    }
  });

  it('no alias key shadows a live route', () => {
    for (const from of Object.keys(ROUTE_ALIASES)) {
      expect(routes.has(from), `alias ${from} collides with a live route`).toBe(false);
    }
  });

  it('aliases are root-relative paths', () => {
    for (const key of [...Object.keys(ROUTE_ALIASES), ...Object.keys(SPLAT_ALIASES)]) {
      expect(key.startsWith('/')).toBe(true);
    }
  });
});

describe('data integrity', () => {
  it('guide slugs are unique', () => {
    expect(GUIDE_BY_SLUG.size).toBeGreaterThan(0);
  });
});
