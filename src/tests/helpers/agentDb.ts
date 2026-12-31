import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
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
