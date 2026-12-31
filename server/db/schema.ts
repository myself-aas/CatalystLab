import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

export type ProjectFramework = 'react-vite' | 'nextjs' | 'angular';

/** Explicit, operator-managed links for pre-Supabase project ownership. Never populated from client input. */
export const authOwnerAliases = pgTable('auth_owner_aliases', {
  supabaseUserId: text('supabase_user_id').primaryKey(),
  legacyOwnerId: text('legacy_owner_id').notNull().unique(),
});

export const projects = pgTable(
  'projects', // Stage 1 physical rename from lab_projects (see 006_workspace_projects.sql)
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    framework: varchar('framework', { length: 24 }).$type<ProjectFramework>().notNull(),
    files: jsonb('files').$type<Record<string, string>>().notNull(),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('projects_user_updated_at_idx').on(table.userId, table.updatedAt)],
);

export type ProjectRevisionSource = 'manual' | 'ai' | 'restore' | 'import';

export const projectRevisions = pgTable(
  'project_revisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').notNull(),
    revision: integer('revision').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    files: jsonb('files').$type<Record<string, string>>().notNull(),
    source: varchar('source', { length: 16 }).$type<ProjectRevisionSource>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_revisions_project_revision_unique').on(table.projectId, table.revision),
    index('project_revisions_owner_project_revision_idx').on(table.ownerId, table.projectId, table.revision),
  ],
);
