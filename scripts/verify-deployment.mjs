#!/usr/bin/env node
/**
 * CatalystLab post-build / staging / production deployment verifier.
 *
 * Usage:
 *   node scripts/verify-deployment.mjs http://127.0.0.1:3000
 *   node scripts/verify-deployment.mjs https://www.catalystlab.tech
 */

const baseUrl = (process.argv[2] || process.env.VERIFY_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
    console.error(`  [FAIL] ${message}`);
  } else {
    console.log(`  [PASS] ${message}`);
  }
}

async function run() {
  console.log(`[verify-deploy] Auditing live deployment contracts against ${baseUrl}...`);

  // 1. Landing page + security headers
  const home = await fetch(`${baseUrl}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  const homeHtml = await home.text();
  check(home.status === 200, 'GET / returns HTTP 200');
  check((home.headers.get('content-encoding') || '').includes('gzip'), 'GET / is gzip-compressed');

  const csp = home.headers.get('content-security-policy') || '';
  check(csp.length > 0, 'Content-Security-Policy header is present');
  check(!csp.includes("'unsafe-inline'"), `CSP contains ZERO 'unsafe-inline' directives (got: ${csp.slice(0, 120)}...)`);

  const hsts = home.headers.get('strict-transport-security') || '';
  check(hsts.includes('max-age=63072000') && hsts.includes('includeSubDomains') && hsts.includes('preload'), 'Strict-Transport-Security preload header is set');
  check(home.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff is set');
  check(home.headers.get('referrer-policy') === 'strict-origin-when-cross-origin', 'Referrer-Policy: strict-origin-when-cross-origin is set');
  check(Boolean(home.headers.get('permissions-policy')), 'Permissions-Policy header is set');

  // 2. A prerendered content page carries its canonical tag
  const best = await fetch(`${baseUrl}/best/usb-c-hubs-under-50`);
  const bestHtml = await best.text();
  check(best.status === 200, 'GET /best/usb-c-hubs-under-50 returns HTTP 200');
  check(bestHtml.includes('<link rel="canonical"'), 'Buying guide serves its prerendered canonical tag');

  // 3. Real 404 + noindex on unknown URLs
  const missing = await fetch(`${baseUrl}/__nonexistent_route_check_404__`);
  const missingHtml = await missing.text();
  check(missing.status === 404, 'Unknown route returns real HTTP 404 (not soft-200)');
  check(missingHtml.includes('noindex'), '404 shell includes noindex robots directive');

  // 4. Legacy alias 301
  const legacy = await fetch(`${baseUrl}/pricing`, { redirect: 'manual' });
  check(legacy.status === 301, 'GET /pricing returns HTTP 301');

  // 5. Sourcemap leakage blocked
  const mapRes = await fetch(`${baseUrl}/server.cjs.map`);
  check(mapRes.status === 404, 'GET /server.cjs.map returns HTTP 404 (sourcemap protected)');

  // 6. Health returns minimal liveness
  const health = await fetch(`${baseUrl}/api/health`);
  const healthBody = await health.json();
  check(health.status === 200 && healthBody.ok === true, 'GET /api/health returns 200 { ok: true }');
  check(healthBody.memoryUsageMb === undefined && healthBody.platform === undefined, '/api/health omits host memory/OS details');

  // 7. Legal routes & machine-readable manifests return 200
  for (const route of ['/terms', '/privacy', '/cookies', '/disclosure', '/robots.txt', '/sitemap.xml', '/llms.txt']) {
    const res = await fetch(`${baseUrl}${route}`);
    check(res.status === 200, `GET ${route} returns HTTP 200`);
  }

  // 8. Unknown API route is a real 404 JSON, never the SPA shell
  const api404 = await fetch(`${baseUrl}/api/does-not-exist`);
  const api404Body = await api404.json().catch(() => null);
  check(api404.status === 404 && api404Body && api404Body.ok === false, 'Unknown /api/* returns 404 JSON');

  if (failures.length > 0) {
    console.error(`\n[verify-deploy] FAILED (${failures.length} check(s) failed).`);
    process.exit(1);
  }
  console.log('\n[verify-deploy] All live deployment & security header contracts passed.');
}

run().catch((err) => {
  console.error('[verify-deploy] Fatal error:', err);
  process.exit(1);
});
