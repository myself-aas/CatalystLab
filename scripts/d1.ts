import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATABASE = 'clab-control-plane';
export const CONFIG = 'wrangler.d1.jsonc';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface DatabaseOptions {
  remote: boolean;
  persistTo?: string;
}

export function parseDatabaseArgs(args: string[]): DatabaseOptions {
  let remote = false;
  let local = false;
  let persistTo: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--remote') {
      if (remote) throw new Error('Duplicate --remote argument.');
      remote = true;
    } else if (arg === '--local') {
      if (local) throw new Error('Duplicate --local argument.');
      local = true;
    } else if (arg === '--persist-to' || arg.startsWith('--persist-to=')) {
      if (persistTo !== undefined) throw new Error('Duplicate --persist-to argument.');
      const value = arg === '--persist-to' ? args[++index] : arg.slice('--persist-to='.length);
      if (!value || value.startsWith('--')) throw new Error('--persist-to requires a directory.');
      persistTo = value;
    } else throw new Error(`Unknown database argument: ${arg}`);
  }
  if (remote && local) throw new Error('Choose either --local or --remote, not both.');
  if (remote && persistTo) throw new Error('--persist-to is only supported for local D1.');
  return { remote, persistTo };
}

export function wrangler(args: string[], options: DatabaseOptions = { remote: false }): string {
  const command = [path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'd1', ...args, '--config', CONFIG, options.remote ? '--remote' : '--local'];
  if (options.persistTo) command.push('--persist-to', options.persistTo);
  const result = spawnSync(process.execPath, command, {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' },
  });
  if (result.error) throw new Error(`Wrangler could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`Wrangler D1 failed (exit ${result.status ?? 'unknown'}):\n${result.stdout}${result.stderr}`);
  return result.stdout;
}

export function execute(sql: string, options: DatabaseOptions = { remote: false }): string {
  return wrangler(['execute', DATABASE, '--json', '--command', sql], options);
}

export function queryRows(sql: string, options: DatabaseOptions = { remote: false }): Array<Record<string, unknown>> {
  const raw = execute(sql, options);
  let response: unknown;
  try { response = JSON.parse(raw); } catch { throw new Error(`Wrangler D1 returned invalid JSON: ${raw}`); }
  if (!Array.isArray(response) || !response.length || !response.every((entry) => entry && typeof entry === 'object' && entry.success === true && Array.isArray(entry.results))) throw new Error(`Wrangler D1 returned an unsuccessful query: ${raw}`);
  return response.flatMap((entry) => entry.results as Array<Record<string, unknown>>);
}

export function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
