#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: path.resolve(process.cwd(), '.env.development.local'), quiet: true });
dotenv.config({ quiet: true });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('[db:migrate] Set DATABASE_URL in your environment or .env.development.local.');
  process.exit(1);
}

const client = new pg.Client({ connectionString });
try {
  const directory = path.resolve(process.cwd(), 'server/db');
  const files = (await readdir(directory)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  if (!files.length) throw new Error('No workspace migrations were found.');
  const migrations = await Promise.all(files.map((name) => readFile(path.join(directory, name), 'utf8')));
  await client.connect();
  await client.query('BEGIN');
  try {
    for (const migration of migrations) await client.query(migration);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
  console.log('[db:migrate] Workspace schema is up to date.');
} catch (error) {
  console.error('[db:migrate] Migration failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
