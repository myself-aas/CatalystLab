import { PUBLIC_ARTICLES } from '../content/publicArticles';

const DEFAULT_ORIGIN = 'https://www.catalystlab.tech';
declare const __CATALYST_APP_ORIGIN__: string | undefined;

function configuredOrigin(): string {
  const viteOrigin = typeof __CATALYST_APP_ORIGIN__ !== 'undefined' ? __CATALYST_APP_ORIGIN__?.trim() : undefined;
  if (viteOrigin) return viteOrigin.replace(/\/+$/, '');

  const nodeOrigin = typeof process !== 'undefined' ? process.env?.APP_ORIGIN?.trim() : undefined;
  return nodeOrigin ? nodeOrigin.replace(/\/+$/, '') : DEFAULT_ORIGIN;
}

export const SITE_ORIGIN = configuredOrigin();
export const ENTITY_NAME = 'CatalystLab';
export const SUPPORT_MAILBOX = 'support@catalystlab.tech';
export const LEGAL_MAILBOX = 'legal@catalystlab.tech';
export const PROJECT_AUTHOR = 'Ashif Ahmed Shuvo';
export const PROJECT_REPOSITORY = 'https://github.com/myself-aas/CatalystLab';

export interface RouteMetadata {
  path: string;
  title: string;
  description: string;
  file: string;
  lastmod?: string;
  public: boolean;
}

const PUBLIC_DATE = '2026-12-24';

export const PUBLIC_ROUTES: RouteMetadata[] = [
  { path: '/', title: 'clab — AI Agent Builder & Live Deployment Platform', description: 'Build, test and deploy AI agents with a visual studio, simulated runs with human approvals, immutable versions and live deployment — plus a private coding workspace. Explore practical CatalystLab guides.', file: 'index.html', lastmod: PUBLIC_DATE, public: true },
  { path: '/blog', title: 'CatalystLab guides and articles | clab Agent Platform', description: 'Practical guides to building AI agents, editing workflows visually and understanding approvals, autosave and project privacy in CatalystLab.', file: 'blog/index.html', lastmod: PUBLIC_DATE, public: true },
  ...PUBLIC_ARTICLES.map((article): RouteMetadata => ({ path: `/blog/${article.slug}`, title: `${article.title} | clab Agent Platform`, description: article.description, file: `blog/${article.slug}/index.html`, lastmod: article.date, public: true })),
  { path: '/about', title: 'About CatalystLab | clab Agent Platform', description: 'Learn who maintains CatalystLab, what the AI agent builder and deployment platform does and what is not supported yet.', file: 'about/index.html', lastmod: PUBLIC_DATE, public: true },
  { path: '/contact', title: 'Contact CatalystLab | clab Agent Platform', description: 'Contact CatalystLab for workspace help, privacy requests and feedback using the published support and legal email addresses.', file: 'contact/index.html', lastmod: PUBLIC_DATE, public: true },
  { path: '/privacy', title: 'Privacy Policy | clab Agent Platform', description: 'How CatalystLab Agent Platform handles account, project, preview and browser data, and its current advertising disclosure.', file: 'privacy/index.html', lastmod: PUBLIC_DATE, public: true },
  { path: '/terms', title: 'Terms of Use | clab Agent Platform', description: 'Terms for using CatalystLab Agent Platform, accounts, project code and live previews.', file: 'terms/index.html', lastmod: '2026-12-14', public: true },
];

export const PRIVATE_ROUTES: RouteMetadata[] = [
  { path: '/workspace', title: 'Workspace | clab Agent Platform', description: 'Private account workspace for CatalystLab projects.', file: 'workspace/index.html', public: false },
  { path: '/login', title: 'Sign in | clab Agent Platform', description: 'Sign in to your private CatalystLab workspace.', file: 'login/index.html', public: false },
  { path: '/signup', title: 'Create account | clab Agent Platform', description: 'Create an account for your private CatalystLab workspace.', file: 'signup/index.html', public: false },
  { path: '/chat', title: 'Conversation demo | clab Agent Platform', description: 'Local conversation demo; replies are echoes and no model is connected.', file: 'chat/index.html', public: false },
  { path: '/studio', title: 'Agent Studio | clab Agent Platform', description: 'Private agent studio for CatalystLab simulations.', file: 'studio/index.html', public: false },
];

export const NOT_FOUND_ROUTE: RouteMetadata = { path: '/404', title: 'Not Found | clab Agent Platform', description: 'This clab workspace page does not exist.', file: '404.html', public: false };

export function normalizeRoutePath(rawPath: string): string {
  return rawPath.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
}

/** Canonicalize known static paths without changing case-sensitive project IDs. */
export function canonicalRoutePath(rawPath: string): string | undefined {
  const path = normalizeRoutePath(rawPath);
  if (path.toLowerCase().endsWith('/index.html')) return canonicalRoutePath(path.slice(0, -'/index.html'.length) || '/');
  // Legacy /lab URLs (pre-Stage-1 rename) canonicalize to /workspace; the app
  // and the dev/prod servers turn that into a replace/308 redirect.
  if (/^\/lab$/i.test(path)) return '/workspace';
  const legacyProject = /^\/lab\/([^/]+)$/i.exec(path);
  if (legacyProject) return `/workspace/${legacyProject[1]}`;
  const known = [...PUBLIC_ROUTES, ...PRIVATE_ROUTES].find((route) => route.path.toLowerCase() === path.toLowerCase());
  if (known) return known.path;
  const project = /^\/workspace\/([^/]+)$/i.exec(path);
  if (project) return `/workspace/${project[1]}`;
  const studio = /^\/studio\/([^/]+)$/i.exec(path);
  return studio ? `/studio/${studio[1]}` : undefined;
}

export function isWorkspaceRoute(rawPath: string): boolean {
  const path = canonicalRoutePath(rawPath) ?? normalizeRoutePath(rawPath);
  return path === '/' || path === '/workspace' || /^\/workspace\/[^/]+$/.test(path) || path === '/studio' || /^\/studio\/[^/]+$/.test(path) || path === '/chat' || path === '/login' || path === '/signup';
}

export function publicRouteFor(rawPath: string): RouteMetadata | undefined {
  const path = normalizeRoutePath(rawPath);
  return PUBLIC_ROUTES.find((route) => route.path === path);
}

export function routeFor(rawPath: string): RouteMetadata | undefined {
  const path = normalizeRoutePath(rawPath);
  const publicRoute = publicRouteFor(path);
  if (publicRoute) return publicRoute;
  if (/^\/(?:lab|workspace)\/[^/]+$/.test(path)) return PRIVATE_ROUTES[0]; // lab kept one stage for legacy links
  if (/^\/studio\/[^/]+$/.test(path)) return PRIVATE_ROUTES.find((route) => route.path === '/studio');
  return PRIVATE_ROUTES.find((route) => route.path === path);
}

export function robotsDirectiveFor(path: string): string {
  return publicRouteFor(path) ? 'index, follow' : 'noindex, nofollow';
}

export function canonicalUrlFor(rawPath: string): string {
  return `${SITE_ORIGIN}${normalizeRoutePath(rawPath)}`;
}

export function sitemapXml(): string {
  const entries = PUBLIC_ROUTES.map((route) => `  <url><loc>${canonicalUrlFor(route.path)}</loc><lastmod>${route.lastmod}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

export function robotsTxt(): string {
  const rules = 'Allow: /\nDisallow: /workspace$\nDisallow: /workspace/\nDisallow: /lab$\nDisallow: /lab/\nDisallow: /login\nDisallow: /signup\nDisallow: /chat\nDisallow: /studio$\nDisallow: /studio/\nDisallow: /api\nDisallow: /404';
  return `User-agent: *\n${rules}\n\nUser-agent: Mediapartners-Google\n${rules}\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}

export function adsTxtFor(publisherId?: string): string | undefined {
  const id = publisherId?.trim();
  if (!id) return undefined;
  if (!/^pub-\d{16}$/.test(id)) throw new Error('ADSENSE_PUBLISHER_ID must be a real pub- ID with 16 digits.');
  return `google.com, ${id}, DIRECT, f08c47fec0942fa0\n`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function setTag(html: string, pattern: RegExp, attribute: 'content' | 'href', value: string): string {
  return html.replace(pattern, (tag) => tag.replace(new RegExp(`\\b${attribute}="[^"]*"`), `${attribute}="${escapeHtml(value)}"`));
}

export function htmlMetadataFor(template: string, route: RouteMetadata): string {
  const canonical = canonicalUrlFor(route.path);
  const robots = route.public ? 'index, follow' : 'noindex, nofollow';
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(route.title)}</title>`);
  html = setTag(html, /<meta\b(?=[^>]*\bname="description")[^>]*>/, 'content', route.description);
  html = setTag(html, /<meta\b(?=[^>]*\bname="robots")[^>]*>/, 'content', robots);
  html = setTag(html, /<meta\b(?=[^>]*\bproperty="og:title")[^>]*>/, 'content', route.title);
  html = setTag(html, /<meta\b(?=[^>]*\bproperty="og:description")[^>]*>/, 'content', route.description);
  html = setTag(html, /<meta\b(?=[^>]*\bproperty="og:url")[^>]*>/, 'content', canonical);
  html = setTag(html, /<meta\b(?=[^>]*\bproperty="og:image")[^>]*>/, 'content', `${SITE_ORIGIN}/icon-512.png`);
  html = setTag(html, /<meta\b(?=[^>]*\bname="twitter:title")[^>]*>/, 'content', route.title);
  html = setTag(html, /<meta\b(?=[^>]*\bname="twitter:description")[^>]*>/, 'content', route.description);
  html = setTag(html, /<link\b(?=[^>]*\brel="canonical")[^>]*>/, 'href', canonical);
  return html;
}
