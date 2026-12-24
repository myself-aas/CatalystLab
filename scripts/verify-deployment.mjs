#!/usr/bin/env node
/**
 * Smoke-check the private coding platform and its production response headers.
 * Usage: node scripts/verify-deployment.mjs http://127.0.0.1:3000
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
  console.log(`[verify-deploy] Checking clab Build Space at ${baseUrl}...`);

  const home = await fetch(`${baseUrl}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  const homeHtml = await home.text();
  check(home.status === 200, 'GET / serves the application shell');
  check(homeHtml.includes('clab — Build Space'), 'Application shell identifies the coding workspace');
  check((home.headers.get('content-encoding') || '').includes('gzip'), 'GET / is gzip-compressed');
  check((home.headers.get('x-robots-tag') || '').includes('noindex'), 'Workspace responses are marked noindex');

  const csp = home.headers.get('content-security-policy') || '';
  check(csp.includes("script-src 'self'"), 'CSP restricts scripts to the application origin');
  check(!csp.includes("'unsafe-inline'"), 'Production CSP does not allow unsafe inline scripts/styles');
  check(csp.includes('sandpack.codesandbox.io'), 'CSP allows the isolated Sandpack preview frame');
  check(home.headers.get('strict-transport-security')?.includes('max-age=63072000'), 'HSTS is enabled');
  check(home.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options is set');

  const lab = await fetch(`${baseUrl}/lab`);
  check(lab.status === 200, 'GET /lab serves the application shell');
  check((lab.headers.get('x-robots-tag') || '').includes('noindex'), 'Lab route is not indexable');

  const health = await fetch(`${baseUrl}/api/health`);
  const healthBody = await health.json();
  check(health.status === 200 && healthBody.ok === true && healthBody.mode === 'coding-platform', 'Health endpoint reports platform mode');

  // Auth is Firebase-only: the better-auth session endpoint is retired and
  // must stay dead (workspace access fails closed via Bearer tokens below).
  const session = await fetch(`${baseUrl}/api/auth/get-session`);
  check(
    session.status === 404,
    'Retired session endpoint answers 404 (Firebase-only authentication)',
  );

  const projects = await fetch(`${baseUrl}/api/lab/projects`);
  check(projects.status === 401 || projects.status === 503, 'Project API rejects unauthenticated reads or fails closed when unconfigured');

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
  console.error('[verify-deploy] Fatal error:', error);
  process.exit(1);
});
