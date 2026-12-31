#!/usr/bin/env node
/**
 * Smoke-check public content, private routes and production response headers.
 * Usage: node scripts/verify-deployment.mjs http://127.0.0.1:3000
 */
import path from 'node:path';
import dotenv from 'dotenv';

for (const file of ['.env.production.local', '.env.production', '.env.local', '.env']) {
  dotenv.config({ path: path.resolve(file), quiet: true });
}

const baseUrl = (process.argv[2] || process.env.VERIFY_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const canonicalOrigin = (process.env.APP_ORIGIN || 'https://www.catalystlab.tech').trim().replace(/\/+$/, '');
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
    console.error(`  [FAIL] ${message}`);
    if (process.env.GITHUB_ACTIONS === 'true') console.log(`::error::${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  } else {
    console.log(`  [PASS] ${message}`);
  }
}

async function run() {
  console.log(`[verify-deploy] Checking clab Agent Platform at ${baseUrl}...`);

  const home = await fetch(`${baseUrl}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  const homeHtml = await home.text();
  check(home.status === 200, 'GET / serves the application shell');
  check(homeHtml.includes('clab — AI Agent Builder & Live Deployment Platform'), 'Application shell identifies the agent platform');
  check((home.headers.get('content-encoding') || '').includes('gzip'), 'GET / is gzip-compressed');
  check((home.headers.get('x-robots-tag') || '').includes('index'), 'Public home is indexable');
  check(homeHtml.includes('id="landing-title"'), 'Public home content is present in raw HTML');

  const csp = home.headers.get('content-security-policy') || '';
  check(csp.includes("script-src 'self'"), 'CSP restricts scripts to the application origin');
  check(!/script-src[^;]*'unsafe-inline'/.test(csp), 'Production CSP does not allow unsafe inline scripts');
  check(csp.includes("style-src-attr 'unsafe-inline'"), 'CSP allows inline style attributes (positioned graph components) while style elements stay self-only');
  check(csp.includes('sandpack.codesandbox.io'), 'CSP allows the isolated Sandpack preview frame');
  check(csp.includes('https://*.supabase.co'), 'CSP allows Supabase Auth requests');
  check(home.headers.get('strict-transport-security')?.includes('max-age=63072000'), 'HSTS is enabled');
  check(home.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options is set');

  const workspace = await fetch(`${baseUrl}/workspace`);
  check(workspace.status === 200, 'GET /workspace serves the application shell');
  check((workspace.headers.get('x-robots-tag') || '').includes('noindex'), 'Workspace route is not indexable');
  check((workspace.headers.get('cache-control') || '').includes('no-store'), 'Workspace route is not cached');

  const legacyLab = await fetch(`${baseUrl}/lab`, { redirect: 'manual' });
  check(legacyLab.status === 308 && (legacyLab.headers.get('location') || '').endsWith('/workspace'), 'Legacy GET /lab redirects permanently to /workspace');

  const blog = await fetch(`${baseUrl}/blog`);
  const blogHtml = await blog.text();
  check(blog.status === 200 && blogHtml.includes('Make the next version better.'), 'GET /blog serves prerendered public guides');
  check((blog.headers.get('x-robots-tag') || '').includes('index'), 'Guide index is indexable');
  const article = await fetch(`${baseUrl}/blog/first-react-project`);
  const articleHtml = await article.text();
  check(article.status === 200 && articleHtml.includes('Start with a useful brief'), 'Guide detail serves substantive raw HTML');
  check(articleHtml.includes(`${canonicalOrigin}/blog/first-react-project`), 'Guide detail has a route-specific canonical');
  const privacy = await fetch(`${baseUrl}/privacy`);
  check(privacy.status === 200 && (await privacy.text()).includes('web beacons'), 'Public privacy policy includes advertising disclosure');

  const robots = await fetch(`${baseUrl}/robots.txt`);
  const robotsText = await robots.text();
  check(robots.status === 200 && robotsText.includes('Mediapartners-Google') && robotsText.includes('Allow: /'), 'Robots allows the AdSense crawler on public content');
  const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
  const sitemapText = await sitemap.text();
  check(sitemap.status === 200 && sitemapText.includes('/blog/first-react-project') && !sitemapText.includes('/workspace<') && !sitemapText.includes('/lab<'), 'Sitemap includes public guides and excludes private workspace');

  const publisherId = process.env.ADSENSE_PUBLISHER_ID?.trim();
  if (publisherId) {
    const ads = await fetch(`${baseUrl}/ads.txt`);
    const adsText = await ads.text();
    check(/^pub-\d{16}$/.test(publisherId), 'Configured AdSense publisher ID has the expected format');
    check(ads.status === 200 && (ads.headers.get('content-type') || '').includes('text/plain'), 'ads.txt is served as plain text');
    check(adsText.trim() === `google.com, ${publisherId}, DIRECT, f08c47fec0942fa0`, 'ads.txt authorizes the configured Google seller');
  } else {
    console.log('  [SKIP] ads.txt is optional until the real AdSense publisher ID is configured');
  }

  const missing = await fetch(`${baseUrl}/blog/missing`);
  check(missing.status === 404 && (missing.headers.get('x-robots-tag') || '').includes('noindex'), 'Unknown public pages return a real noindex 404');
  const duplicate = await fetch(`${baseUrl}/blog/?ref=check`, { redirect: 'manual' });
  check(duplicate.status === 308 && duplicate.headers.get('location') === '/blog?ref=check', 'Duplicate trailing slash redirects once and preserves query');

  const health = await fetch(`${baseUrl}/api/health`);
  const healthBody = await health.json();
  check(health.status === 200 && healthBody.ok === true && healthBody.mode === 'coding-platform', 'Health endpoint reports platform mode');

  // Supabase owns authentication; the retired session endpoint must stay dead.
  const session = await fetch(`${baseUrl}/api/auth/get-session`);
  check(
    session.status === 404,
    'Retired session endpoint answers 404 (Supabase bearer authentication)',
  );

  const projects = await fetch(`${baseUrl}/api/workspace/projects`);
  check(projects.status === 401 || projects.status === 503, 'Project API rejects unauthenticated reads or fails closed when unconfigured');

  const legacyProjects = await fetch(`${baseUrl}/api/lab/projects`);
  check(legacyProjects.status === projects.status, 'Legacy /api/lab alias still serves the project API');

  const api404 = await fetch(`${baseUrl}/api/does-not-exist`);
  const api404Body = await api404.json().catch(() => null);
  check(api404.status === 404 && api404Body?.ok === false, 'Unknown API routes return JSON 404s');

  for (const artifact of ['/server.cjs', '/server.cjs.map', '/client/server.cjs', '/client/server.cjs.map']) {
    const response = await fetch(`${baseUrl}${artifact}`);
    check(response.status === 404, `${artifact} is not publicly served`);
  }

  if (failures.length) {
    console.error(`\n[verify-deploy] FAILED (${failures.length} check(s) failed).`);
    process.exit(1);
  }
  console.log('\n[verify-deploy] Platform and security checks passed.');
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[verify-deploy] Fatal error:', error);
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::error::Artifact smoke fatal: ${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  process.exit(1);
});
