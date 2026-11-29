// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  isKnownBlogPath,
  loadRoutesManifest,
  matchesSpaRoute,
} from '../../../server/core/spaRoutes';

const dist = mkdtempSync(path.join(tmpdir(), 'routes-manifest-'));

writeFileSync(
  path.join(dist, 'routes.json'),
  JSON.stringify({
    generatedAt: '2026-11-29T00:00:00.000Z',
    origin: 'https://www.catalystlab.tech',
    prerendered: ['/', '/best', '/best/usb-c-hubs-under-50', '/blogs', '/blogs/how-we-score-catalyst-score-rubric'],
    dynamicRoutes: ['/best/:slug', '/reviews/:slug', '/kits/:slug', '/projects/:slug', '/experiments/:slug', '/blogs/:slug'],
    spaRoutes: ['/', '/best', '/reviews', '/kits', '/projects', '/experiments', '/deals', '/methodology', '/about', '/contact', '/disclosure', '/privacy', '/terms', '/cookies', '/blogs', '/404'],
    blogSlugs: ['how-we-score-catalyst-score-rubric'],
    aliases: { '/pricing': '/', '/security': '/methodology' },
  }),
);

afterAll(() => {
  rmSync(dist, { recursive: true, force: true });
});

describe('loadRoutesManifest', () => {
  const compiled = loadRoutesManifest(dist);

  it('loads and compiles the manifest', () => {
    expect(compiled).not.toBeNull();
    expect(compiled!.matchers.length).toBeGreaterThan(0);
  });

  it('returns null for a missing manifest instead of crashing', () => {
    expect(loadRoutesManifest(path.join(dist, 'nope'))).toBeNull();
  });

  it('builds .html legacy redirects for static routes only', () => {
    expect(compiled!.legacyRedirects.get('/index.html')).toBe('/');
    expect(compiled!.legacyRedirects.get('/best.html')).toBe('/best');
    expect(compiled!.legacyRedirects.get('/best/:slug.html')).toBeUndefined();
  });
});

describe('matchesSpaRoute', () => {
  const compiled = loadRoutesManifest(dist)!;

  it('matches static routes with and without trailing slash', () => {
    expect(matchesSpaRoute(compiled, '/best')).toBe(true);
    expect(matchesSpaRoute(compiled, '/best/')).toBe(true);
  });

  it('matches dynamic routes one segment deep', () => {
    expect(matchesSpaRoute(compiled, '/best/usb-c-hubs-under-50')).toBe(true);
    expect(matchesSpaRoute(compiled, '/reviews/pinecil-v2-review')).toBe(true);
  });

  it('rejects unknown and nested paths', () => {
    expect(matchesSpaRoute(compiled, '/does-not-exist')).toBe(false);
    expect(matchesSpaRoute(compiled, '/best/a/b')).toBe(false);
  });
});

describe('isKnownBlogPath', () => {
  const compiled = loadRoutesManifest(dist)!;

  it('accepts a published slug', () => {
    expect(isKnownBlogPath(compiled, '/blogs/how-we-score-catalyst-score-rubric')).toBe(true);
  });

  it('rejects an invented slug', () => {
    expect(isKnownBlogPath(compiled, '/blogs/not-a-real-post')).toBe(false);
  });

  it('rejects paths that are not blog posts', () => {
    expect(isKnownBlogPath(compiled, '/best/usb-c-hubs-under-50')).toBe(false);
  });
});
