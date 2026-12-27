import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cloudflareAccounts, formatCloudflareAccounts, formatCloudflareNotice, zoneAccount } from '../../../scripts/verify-cloudflare-credential.mjs';

const account = { name: 'CatalystLab account', id: '0123456789abcdef0123456789abcdef' };

describe('Cloudflare credential verification', () => {
  it('prints only authenticated account names and IDs', () => {
    const output = JSON.stringify({ loggedIn: true, email: 'private@example.test', tokenPermissions: ['private-scope'], accounts: [account] });
    expect(formatCloudflareAccounts(cloudflareAccounts(output))).toBe(`Cloudflare account: ${account.name} (${account.id})`);
    expect(formatCloudflareAccounts(cloudflareAccounts(output))).not.toContain('private');
  });

  it('escapes account names for GitHub notice annotations', () => {
    expect(formatCloudflareNotice({ name: 'Example%Team', id: 'account-id' })).toBe('::notice::Cloudflare account: Example%25Team (account-id)');
  });

  it('rejects Wrangler’s unauthenticated JSON instead of treating exit zero as success', () => {
    expect(() => cloudflareAccounts('{"loggedIn":false}')).toThrow('Wrangler did not authenticate');
  });

  it('requires at least one named account', () => {
    expect(() => cloudflareAccounts('{"loggedIn":true,"accounts":[]}')).toThrow('no Cloudflare accounts');
    expect(() => cloudflareAccounts('{"loggedIn":true,"accounts":[{"id":"account-id"}]}')).toThrow('without a name');
  });

  it('rejects invalid JSON and sanitizes multiline account names', () => {
    expect(() => cloudflareAccounts('not-json')).toThrow('valid JSON');
    expect(formatCloudflareAccounts(cloudflareAccounts(JSON.stringify({ loggedIn: true, accounts: [{ name: 'Example\nTeam', id: 'account-id' }] })))).toBe('Cloudflare account: Example Team (account-id)');
  });

  it('asserts an explicitly expected account without printing a token', () => {
    const input = JSON.stringify({ loggedIn: true, accounts: [account], token: 'fixture-token' });
    const matched = spawnSync(process.execPath, ['scripts/verify-cloudflare-credential.mjs'], { cwd: process.cwd(), input, encoding: 'utf8', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account.id } });
    expect(matched.status).toBe(0);
    expect(matched.stdout).toContain(account.id);
    expect(matched.stdout).not.toContain('fixture-token');
    const mismatch = spawnSync(process.execPath, ['scripts/verify-cloudflare-credential.mjs'], { cwd: process.cwd(), input, encoding: 'utf8', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: 'wrong-account' } });
    expect(mismatch.status).toBe(1);
    expect(mismatch.stderr).toContain('expected Cloudflare account wrong-account');
    expect(mismatch.stderr).not.toContain('fixture-token');
  });

  it('falls back to exact Zone Read without requiring extra account permissions or exposing a token', async () => {
    let called = '';
    let authorization = '';
    const fetcher: typeof fetch = async (url, options) => {
      called = String(url);
      authorization = new Headers(options?.headers).get('Authorization') ?? '';
      return new Response(JSON.stringify({ success: true, result: { id: 'zone-fixture', name: 'catalystlab.tech', account } }));
    };
    expect(await zoneAccount('fixture-token', 'zone-fixture', 'catalystlab.tech', fetcher)).toEqual(account);
    expect(called).toContain('/zones/zone-fixture');
    expect(authorization).toBe('Bearer fixture-token');
    await expect(zoneAccount('fixture-token', 'zone-fixture', 'wrong.example', fetcher)).rejects.toThrow('exact expected zone');
  });

  it('asserts the expected owner name when provided', () => {
    const input = JSON.stringify({ loggedIn: true, accounts: [account] });
    const matched = spawnSync(process.execPath, ['scripts/verify-cloudflare-credential.mjs'], { cwd: process.cwd(), input, encoding: 'utf8', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account.id, CLOUDFLARE_ACCOUNT_NAME: account.name } });
    expect(matched.status).toBe(0);
    const mismatch = spawnSync(process.execPath, ['scripts/verify-cloudflare-credential.mjs'], { cwd: process.cwd(), input, encoding: 'utf8', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account.id, CLOUDFLARE_ACCOUNT_NAME: 'Wrong owner' } });
    expect(mismatch.status).toBe(1);
    expect(mismatch.stderr).toContain('expected account owner Wrong owner');
  });

  it('wires the manual artifact workflow to the exact Production environment without deploying', () => {
    const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain("name: ${{ inputs.target_environment == 'production' && 'Production' || inputs.target_environment }}");
    expect(workflow).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(workflow).toContain('npx wrangler whoami --json');
    expect(workflow).not.toContain('npx wrangler deploy');
  });

  it('provides a credential-only manual workflow for Production', () => {
    const workflow = readFileSync('.github/workflows/cloudflare-credential.yml', 'utf8');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('environment: Production');
    expect(workflow).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(workflow).toContain('npx wrangler whoami --json');
    expect(workflow).toContain('node scripts/verify-cloudflare-credential.mjs --zone-fallback');
    expect(workflow).toContain("CLOUDFLARE_ACCOUNT_NAME: 'Ashif Ahmed Shuvo'");
    expect(workflow).not.toContain('npx wrangler deploy');
    expect(workflow).not.toContain('Smoke the artifact');
  });

  it('surfaces exact artifact smoke assertions and checks the configured canonical origin', () => {
    const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8');
    const smoke = readFileSync('scripts/verify-deployment.mjs', 'utf8');
    expect(workflow).toContain('if [ "$ready" != "1" ]');
    expect(workflow).toContain('dist/server.cjs did not answer /api/health within 30s');
    expect(smoke).toContain('::error::');
    expect(smoke).toContain('Artifact smoke fatal:');
    expect(smoke).toContain('process.env.APP_ORIGIN');
    expect(smoke).toContain('canonicalOrigin}/blog/first-react-project');
    expect(workflow.match(/APP_ORIGIN: \$\{\{ secrets\.APP_ORIGIN/g)).toHaveLength(2);
  });
});
