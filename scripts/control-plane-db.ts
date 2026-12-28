import { pathToFileURL } from 'node:url';
import { DATABASE, execute, parseDatabaseArgs, wrangler, type DatabaseOptions } from './d1';
import { seedControlPlane } from './seed';

const TABLES = ['token_presets', 'generations', 'artifacts', 'deploy_targets', 'oauth_states', 'connections', 'connectors', 'webhook_deliveries', 'repo_bindings', 'audit_log', 'postdeploy_jobs', 'version_manifest', 'manifest_chunks', 'deploy_attempts', 'reservations', 'versions', 'apps', 'asset_usage', 'd1_migrations'] as const;

export const QUERY_PLANS = {
  routing: "EXPLAIN QUERY PLAN SELECT id, current_version FROM apps WHERE subdomain='x' AND status='live'",
  connectorExpiry: 'EXPLAIN QUERY PLAN SELECT id, owner_id, connector_id, token_expires_at FROM connections WHERE token_expires_at IS NOT NULL AND token_expires_at <= 1700000000 ORDER BY token_expires_at',
  artifactRetrieval: "EXPLAIN QUERY PLAN SELECT id, kind, status, usage_count FROM artifacts WHERE kind='template' AND status='active' ORDER BY usage_count DESC LIMIT 10",
} as const;

export function migrate(options: DatabaseOptions): void {
  console.log(wrangler(['migrations', 'apply', DATABASE, '--force'], options));
}

export function reset(options: DatabaseOptions): void {
  if (options.remote) console.log('[d1] REMOTE RESET explicitly requested; dropping control-plane tables.');
  execute(TABLES.map((table) => `DROP TABLE IF EXISTS ${table};`).join('\n'), options);
  migrate(options);
  seedControlPlane(options);
}

export function plans(options: DatabaseOptions): void {
  for (const [name, sql] of Object.entries(QUERY_PLANS)) {
    console.log(`[${name}] ${sql}`);
    console.log(execute(sql, options));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...args] = process.argv.slice(2);
    if (command === '--help' || command === undefined) console.log('Usage: npm run db:{migrate:control|reset|plans} -- [--local|--remote] [--persist-to DIR]');
    else if (!['migrate', 'reset', 'plans'].includes(command)) throw new Error(`Unknown database command: ${command}`);
    else {
      const options = parseDatabaseArgs(args);
      if (command === 'migrate') migrate(options);
      else if (command === 'reset') reset(options);
      else plans(options);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
