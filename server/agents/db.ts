import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

/**
 * Database handle for the agent repository. Satisfied by `getDb()` (Neon via
 * node-postgres) and by `drizzle(new PGlite())` in tests, because the
 * repository uses only core query builders, never relational queries.
 */
export type AgentDb = PgDatabase<PgQueryResultHKT, any, any>;
