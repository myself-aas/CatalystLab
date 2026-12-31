import type { ReactNode } from 'react';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { PublicFooter, PublicHeader } from '../src/components/PublicChrome';
import { adsTxtFor, htmlMetadataFor, NOT_FOUND_ROUTE, PRIVATE_ROUTES, PUBLIC_ROUTES, robotsTxt, sitemapXml } from '../src/config/site';
import { PUBLIC_ARTICLES } from '../src/content/publicArticles';
import { WorkspaceAuthPanel } from '../src/pages/WorkspaceAuthPanel';
import { NotFoundPage } from '../src/pages/NotFoundPage';
import { PrivacyPage } from '../src/pages/PrivacyPage';
import { TermsPage } from '../src/pages/TermsPage';
import { AboutContent, ArticleContent, BlogIndex, ContactContent } from '../src/pages/PublicContent';

for (const file of ['.env.production.local', '.env.production', '.env.local', '.env']) {
  dotenv.config({ path: path.resolve(file), quiet: true });
}

const dist = path.resolve('dist/client');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');

function shell(route: string, content: ReactNode, workspace = false): string {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[route]}>
      <div className={`app-shell flex min-h-screen flex-col ${workspace ? 'workspace-app-shell' : 'bg-[var(--color-paper)]'}`}>
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:m-2 focus:rounded-lg focus:bg-[var(--color-ink)] focus:px-4 focus:py-3 focus:text-white">Skip to main content</a>
        {!workspace && <PublicHeader />}
        <main id="main-content" tabIndex={-1} className={`flex-1 w-full ${workspace ? 'workspace-route-main' : ''}`}>{content}</main>
        {!workspace && <PublicFooter />}
      </div>
    </MemoryRouter>,
  );
}

function contentFor(route: string): ReactNode {
  if (route === '/') return <WorkspaceAuthPanel />;
  if (route === '/blog') return <BlogIndex />;
  if (route === '/about') return <AboutContent />;
  if (route === '/contact') return <ContactContent />;
  if (route === '/privacy') return <PrivacyPage />;
  if (route === '/terms') return <TermsPage />;
  if (route === '/404') return <NotFoundPage />;
  const article = PUBLIC_ARTICLES.find((item) => route === `/blog/${item.slug}`);
  return article ? <ArticleContent article={article} /> : null;
}

async function writeRoute(route: typeof PUBLIC_ROUTES[number], body?: string) {
  const file = path.join(dist, route.file);
  await mkdir(path.dirname(file), { recursive: true });
  let html = htmlMetadataFor(template, route);
  if (body) {
    if (!/<div id="root"\s*><\/div>/.test(html)) throw new Error('Vite template is missing the root placeholder.');
    html = html.replace(/<div id="root"\s*><\/div>/, `<div id="root">${body}</div>`);
  }
  await writeFile(file, html);
}

for (const route of PUBLIC_ROUTES) {
  const body = shell(route.path, contentFor(route.path), route.path === '/');
  await writeRoute(route, body);
}
for (const route of PRIVATE_ROUTES) await writeRoute(route);
await writeRoute(NOT_FOUND_ROUTE, shell('/404', contentFor('/404')));
await writeFile(path.join(dist, 'sitemap.xml'), sitemapXml());
await writeFile(path.join(dist, 'robots.txt'), robotsTxt());
const adsTxt = adsTxtFor(process.env.ADSENSE_PUBLISHER_ID);
const adsPath = path.join(dist, 'ads.txt');
if (adsTxt) await writeFile(adsPath, adsTxt);
else await rm(adsPath, { force: true });
console.log(`[public-pages] Prerendered ${PUBLIC_ROUTES.length} public routes, ${PRIVATE_ROUTES.length} private shells, a 404 and sitemap.xml.`);
