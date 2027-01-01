/**
 * Backfills execution_runs.profile_version_id for legacy unpinned runs
 * (migration 016 precondition, D4). Agents that already have profile
 * versions pin their latest; agents whose runs predate every profile
 * version get a Default profile v1 created from their earliest run's
 * manifest (canonical digests via server/agents/profiles.ts).
 * Idempotent — pinned runs are never touched.
 *
 * Usage: npm run db:backfill-run-pins [-- --dry-run]
 * Refuses to run when NODE_ENV=production without `--force` — run it
 * deliberately against the target database (DATABASE_URL) before
 * applying migration 016 there.
 */
import { config as loadDotenv } from 'dotenv';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { AgentDb } from '../server/agents/db';
import { backfillRunProfilePins } from '../server/agents/profiles';

loadDotenv();

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  if (process.env.NODE_ENV === 'production' && !force && !dryRun) {
    throw new Error('Refusing to backfill a production database without --force.');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required (see .env.example).');
  }
  const pool = new Pool({ connectionString });
  try {
    const db = drizzle(pool) as unknown as AgentDb;
    const result = await backfillRunProfilePins(db, { dryRun });
    console.log(
      `${dryRun ? '[dry-run] ' : ''}agents=${result.agents} runsPinned=${result.runsPinned} profilesCreated=${result.profilesCreated}`,
    );
    if (dryRun) {
      console.log('[dry-run] no writes performed; rerun without --dry-run to backfill.');
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
