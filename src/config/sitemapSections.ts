/**
 * Sitemap sections — one <urlset> per content family, plus the index at
 * `/sitemap.xml` that robots.txt advertises. `scripts/prerender.ts` writes the
 * files at build time from the same data modules the pages render, so a
 * sitemap can never list a route that does not exist.
 */
export type SitemapSectionId = 'core' | 'guides' | 'reviews' | 'kits' | 'projects' | 'experiments' | 'blogs';

export const SITEMAP_INDEX_PATH = '/sitemap.xml';

export const SITEMAP_SECTIONS: ReadonlyArray<{ id: SitemapSectionId; path: string }> = [
  { id: 'core', path: '/sitemap-core.xml' },
  { id: 'guides', path: '/sitemap-guides.xml' },
  { id: 'reviews', path: '/sitemap-reviews.xml' },
  { id: 'kits', path: '/sitemap-kits.xml' },
  { id: 'projects', path: '/sitemap-projects.xml' },
  { id: 'experiments', path: '/sitemap-experiments.xml' },
  { id: 'blogs', path: '/sitemap-blogs.xml' },
];

export function sitemapSectionFor(path: string): SitemapSectionId {
  if (path === '/blogs' || path.startsWith('/blogs/')) return 'blogs';
  if (path === '/best' || path.startsWith('/best/')) return 'guides';
  if (path === '/reviews' || path.startsWith('/reviews/')) return 'reviews';
  if (path === '/kits' || path.startsWith('/kits/')) return 'kits';
  if (path === '/projects' || path.startsWith('/projects/')) return 'projects';
  if (path === '/experiments' || path.startsWith('/experiments/')) return 'experiments';
  return 'core';
}
