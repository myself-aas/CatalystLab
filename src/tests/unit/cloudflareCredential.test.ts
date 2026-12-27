import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cloudflareAccounts, formatCloudflareAccounts, formatCloudflareNotice } from '../../../scripts/verify-cloudflare-credential.mjs';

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
    expect(workflow).not.toContain('npx wrangler deploy');
    expect(workflow).not.toContain('Smoke the artifact');
  });
});
