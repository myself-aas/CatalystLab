import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

let pool: Pool | undefined;

export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Database configuration is unavailable.');

  if (!pool) {
    pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
  }

  return pool;
}

export function getDb() {
  return drizzle(getPool(), { schema });
}
