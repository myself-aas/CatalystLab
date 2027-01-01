import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { sql } from 'drizzle-orm';
import type { AgentDb } from '../../../server/agents/db';

export interface AgentTestDb {
  db: AgentDb;
  exec(sql: string): Promise<unknown>;
  close(): Promise<void>;
}

async function migrationSql(): Promise<string[]> {
  const directory = path.resolve('server/db');
  const files = (await readdir(directory)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  return Promise.all(files.map((file) => readFile(path.join(directory, file), 'utf8')));
}

/** PGlite database with every `server/db/*.sql` migration applied, twice (idempotency). */
export async function createAgentTestDb(): Promise<AgentTestDb> {
  const client = new PGlite();
  const migrations = await migrationSql();
  for (let run = 0; run < 2; run++) {
    for (const sql of migrations) await client.exec(sql);
  }
  return {
    db: drizzle(client) as unknown as AgentDb,
    exec: (sql: string) => client.exec(sql),
    close: () => client.close(),
  };
}

/**
 * Seeds a minimal execution profile version (valid FK targets) for tests
 * that insert execution_runs rows directly: profile_version_id /
 * manifest_digest are NOT NULL since migration 016 (D4).
 */
export async function seedRunProfilePin(
  db: AgentDb,
  agentId: string,
  workspaceId: string,
  options: { createdBy?: string; manifestDigest?: string } = {},
): Promise<{ profileVersionId: string; manifestDigest: string }> {
  const profileId = randomUUID();
  const profileVersionId = randomUUID();
  const manifestDigest = options.manifestDigest ?? `test-digest-${profileVersionId.slice(0, 8)}`;
  await db.execute(sql`INSERT INTO agent_profiles (id, agent_id, workspace_id, name, created_by) VALUES (${profileId}, ${agentId}, ${workspaceId}, ${`Test profile ${profileId.slice(0, 8)}`}, ${options.createdBy ?? 'supabase:a'})`);
  await db.execute(sql`INSERT INTO agent_profile_versions (id, profile_id, workspace_id, version, worker_type, model_provider, model_id, agent_version, manifest, manifest_digest, grants, config, config_sha256, created_by) VALUES (${profileVersionId}, ${profileId}, ${workspaceId}, 1, 'in_process', 'openai', 'gpt-4.1-mini', 1, '{"name":"seed","version":1,"nodes":[],"edges":[]}'::jsonb, ${manifestDigest}, '[]'::jsonb, '{}'::jsonb, 'test-config-sha', ${options.createdBy ?? 'supabase:a'})`);
  return { profileVersionId, manifestDigest };
}
