import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function cloudflareAccounts(raw) {
  let identity;
  try { identity = JSON.parse(raw); } catch { throw new Error('Wrangler did not return valid JSON.'); }
  if (identity?.loggedIn !== true) throw new Error('Wrangler did not authenticate; check CLOUDFLARE_API_TOKEN.');
  if (!Array.isArray(identity.accounts) || identity.accounts.length === 0) throw new Error('Wrangler authenticated but returned no Cloudflare accounts.');
  return identity.accounts.map((account) => {
    if (typeof account?.name !== 'string' || !account.name.trim()) throw new Error('Wrangler returned an account without a name.');
    return { name: account.name.trim().replace(/[\r\n\t]/g, ' '), id: typeof account.id === 'string' ? account.id.trim() : undefined };
  });
}

export function formatCloudflareAccounts(accounts) {
  return accounts.map((account) => `Cloudflare account: ${account.name}${account.id ? ` (${account.id})` : ''}`).join('\n');
}

export function formatCloudflareNotice(account) {
  return `::notice::${formatCloudflareAccounts([account]).replaceAll('%', '%25')}`;
}

async function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) raw += chunk;
  const accounts = cloudflareAccounts(raw);
  const expected = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (expected && !accounts.some((account) => account.id === expected)) throw new Error(`Wrangler authenticated but did not return expected Cloudflare account ${expected}.`);
  const output = formatCloudflareAccounts(accounts);
  console.log(output);
  if (process.env.GITHUB_ACTIONS === 'true') {
    for (const account of accounts) console.log(formatCloudflareNotice(account));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${output.split('\n').map((line) => `- ${line}`).join('\n')}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Could not verify the Cloudflare credential.');
    process.exitCode = 1;
  });
}
