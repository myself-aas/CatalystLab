// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { adsTxtFor, canonicalRoutePath, htmlMetadataFor, isWorkspaceRoute, NOT_FOUND_ROUTE, PRIVATE_ROUTES, PUBLIC_ROUTES, robotsDirectiveFor, robotsTxt, sitemapXml } from '../../config/site';
import { htmlResponseHeaders, navigationTarget } from '../../../server/publicRoutes';

const index = () => readFile('index.html', 'utf8');

describe('public route and crawler policy', () => {
  it('exposes only public content in the sitemap and index directives', () => {
    expect(PUBLIC_ROUTES).toHaveLength(9);
    expect(PUBLIC_ROUTES.map((route) => route.path)).toEqual(expect.arrayContaining(['/', '/blog', '/blog/first-react-project', '/blog/visual-inspector', '/blog/autosave-and-project-privacy', '/about', '/contact', '/privacy', '/terms']));
    for (const route of PUBLIC_ROUTES) {
      expect(robotsDirectiveFor(route.path)).toBe('index, follow');
      expect(sitemapXml()).toContain(`<loc>https://www.catalystlab.tech${route.path}</loc>`);
    }
    for (const route of PRIVATE_ROUTES) {
      expect(robotsDirectiveFor(route.path)).toBe('noindex, nofollow');
      expect(sitemapXml()).not.toContain(`<loc>https://www.catalystlab.tech${route.path}</loc>`);
    }
    expect(robotsDirectiveFor('/workspace/secret-id')).toBe('noindex, nofollow');
    expect(robotsDirectiveFor('/lab/secret-id')).toBe('noindex, nofollow');
    expect(robotsDirectiveFor('/blog/missing')).toBe('noindex, nofollow');
  });

  it('maps private project paths without exposing their IDs and rejects unknown pages', () => {
    expect(navigationTarget('/workspace/secret-id')).toEqual({ kind: 'route', route: PRIVATE_ROUTES[0], status: 200 });
    // Stage-1 legacy alias: /lab URLs redirect once to /workspace.
    expect(navigationTarget('/lab/secret-id')).toEqual({ kind: 'redirect', location: '/workspace/secret-id' });
    expect(navigationTarget('/lab')).toEqual({ kind: 'redirect', location: '/workspace' });
    expect(navigationTarget('/lab/secret-id/extra')).toEqual({ kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 });
    expect(navigationTarget('/blog/missing')).toEqual({ kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 });
    expect(navigationTarget('/404')).toEqual({ kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 });
    expect(navigationTarget('/assets/app.js')).toEqual({ kind: 'asset' });
    expect(navigationTarget('/sitemap.xml')).toEqual({ kind: 'asset' });
    expect(navigationTarget('/ads.txt')).toEqual({ kind: 'asset' });
  });

  it('redirects duplicate HTML and trailing-slash paths once', () => {
    expect(navigationTarget('/index.html')).toEqual({ kind: 'redirect', location: '/' });
    expect(navigationTarget('/blog/index.html')).toEqual({ kind: 'redirect', location: '/blog' });
    expect(navigationTarget('/blog/')).toEqual({ kind: 'redirect', location: '/blog' });
    expect(navigationTarget('/workspace/')).toEqual({ kind: 'redirect', location: '/workspace' });
    expect(navigationTarget('/lab/')).toEqual({ kind: 'redirect', location: '/workspace' });
    expect(navigationTarget('/')).toEqual({ kind: 'route', route: PUBLIC_ROUTES[0], status: 200 });
  });

  it('redirects known case aliases once without changing project ID case', () => {
    for (const [path, location] of [['/SIGNUP', '/signup'], ['/LOGIN/', '/login'], ['/BLOG', '/blog'], ['/BLOG/FIRST-REACT-PROJECT', '/blog/first-react-project'], ['/LAB/AbC-123', '/workspace/AbC-123'], ['/LAB/AbC-123/index.html', '/workspace/AbC-123'], ['/WORKSPACE/AbC-123', '/workspace/AbC-123'], ['/WORKSPACE/', '/workspace'], ['/SIGNUP/INDEX.HTML', '/signup'], ['/index.html', '/']]) {
      expect(navigationTarget(path)).toEqual({ kind: 'redirect', location });
      expect(navigationTarget(location)).toMatchObject({ kind: 'route', status: 200 });
    }
    expect(canonicalRoutePath('/blog/unknown')).toBeUndefined();
    expect(navigationTarget('/LAB/AbC-123/extra')).toEqual({ kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 });
    expect(isWorkspaceRoute('/workspace/AbC-123')).toBe(true);
    expect(isWorkspaceRoute('/lab/AbC-123')).toBe(true); // legacy alias canonicalizes to /workspace
    expect(isWorkspaceRoute('/LAB/AbC-123')).toBe(true);
    expect(isWorkspaceRoute('/lab/AbC-123/extra')).toBe(false);
  });

  it('uses route-specific metadata and cache policy', async () => {
    const template = await index();
    const article = PUBLIC_ROUTES.find((route) => route.path === '/blog/first-react-project')!;
    const publicHtml = htmlMetadataFor(template, article);
    expect(publicHtml).toContain('<title>Build your first React project in CatalystLab | clab Agent Platform</title>');
    expect(publicHtml).toContain('href="https://www.catalystlab.tech/blog/first-react-project"');
    expect(publicHtml).toContain('content="index, follow"');
    expect(publicHtml).not.toContain('content="noindex, nofollow"');
    const privateHtml = htmlMetadataFor(template, PRIVATE_ROUTES[0]);
    expect(privateHtml).toContain('content="noindex, nofollow"');
    expect(privateHtml).toContain('href="https://www.catalystlab.tech/workspace"');
    expect(htmlResponseHeaders(article)['X-Robots-Tag']).toBe('index, follow');
    expect(htmlResponseHeaders(PRIVATE_ROUTES[0])['Cache-Control']).toContain('no-store');
    expect(htmlResponseHeaders(NOT_FOUND_ROUTE, 404)['X-Robots-Tag']).toBe('noindex, nofollow');
  });

  it('allows the AdSense crawler on public content without opening private paths', async () => {
    const robots = await readFile('public/robots.txt', 'utf8');
    expect(robots).toContain('User-agent: Mediapartners-Google\nAllow: /');
    expect(robots).toContain('Disallow: /workspace/');
    expect(robots).toContain('Disallow: /lab/');
    expect(robots).toContain('Disallow: /studio/');
    expect(robots).toContain('Disallow: /api');
    expect(robots).toContain('Sitemap: https://www.catalystlab.tech/sitemap.xml');
    expect(robots).not.toContain('Disallow: /\n');
    const headers = await readFile('public/_headers', 'utf8');
    expect(headers).not.toContain('X-Robots-Tag: noindex');
    expect(robotsTxt()).toBe(robots);
  });

  it('maps studio paths to the private studio shell and rejects nested studio paths', () => {
    const studio = PRIVATE_ROUTES.find((route) => route.path === '/studio');
    expect(studio).toMatchObject({ path: '/studio', file: 'studio/index.html', public: false });
    expect(navigationTarget('/studio')).toEqual({ kind: 'route', route: studio, status: 200 });
    expect(navigationTarget('/studio/abc-123')).toEqual({ kind: 'route', route: studio, status: 200 });
    expect(navigationTarget('/studio/a/b')).toEqual({ kind: 'not-found', route: NOT_FOUND_ROUTE, status: 404 });
    expect(robotsDirectiveFor('/studio')).toBe('noindex, nofollow');
    expect(robotsDirectiveFor('/studio/abc-123')).toBe('noindex, nofollow');
    expect(isWorkspaceRoute('/studio')).toBe(true);
    expect(isWorkspaceRoute('/studio/abc-123')).toBe(true);
    expect(isWorkspaceRoute('/studio/a/b')).toBe(false);
    expect(canonicalRoutePath('/STUDIO/AbC')).toBe('/studio/AbC');
    expect(robotsTxt()).toContain('Disallow: /studio$\nDisallow: /studio/');
  });

  it('wires the optional public publisher ID through supported build paths', async () => {
    for (const file of ['.env.example', '.env.staging.example', '.env.production.example', 'Dockerfile', 'docker-compose.yml', '.github/workflows/deploy.yml']) {
      expect(await readFile(file, 'utf8')).toContain('ADSENSE_PUBLISHER_ID');
    }
    expect(await readFile('scripts/verify-deployment.mjs', 'utf8')).toContain('ads.txt authorizes the configured Google seller');
  });

  it('does not invent an ads.txt seller and validates a supplied publisher ID', () => {
    expect(adsTxtFor()).toBeUndefined();
    expect(adsTxtFor('')).toBeUndefined();
    expect(adsTxtFor('pub-1234567890123456')).toBe('google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
    expect(() => adsTxtFor('not-a-publisher')).toThrow('real pub- ID');
  });
});
