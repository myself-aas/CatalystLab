import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

export type LabFramework = 'react-vite' | 'nextjs' | 'angular';

/** Explicit, operator-managed links for pre-Supabase project ownership. Never populated from client input. */
export const labAuthOwnerAliases = pgTable('lab_auth_owner_aliases', {
  supabaseUserId: text('supabase_user_id').primaryKey(),
  legacyOwnerId: text('legacy_owner_id').notNull().unique(),
});

export const labProjects = pgTable(
  'projects', // Stage 1: physical rename from lab_projects (see 006_workspace_projects.sql); export name labProjects kept until Stage 2
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    framework: varchar('framework', { length: 24 }).$type<LabFramework>().notNull(),
    files: jsonb('files').$type<Record<string, string>>().notNull(),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('projects_user_updated_at_idx').on(table.userId, table.updatedAt)],
);

export type LabProjectRevisionSource = 'manual' | 'ai' | 'restore' | 'import';

export const labProjectRevisions = pgTable(
  'lab_project_revisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => labProjects.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').notNull(),
    revision: integer('revision').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    files: jsonb('files').$type<Record<string, string>>().notNull(),
    source: varchar('source', { length: 16 }).$type<LabProjectRevisionSource>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('lab_project_revisions_project_revision_unique').on(table.projectId, table.revision),
    index('lab_project_revisions_owner_project_revision_idx').on(table.ownerId, table.projectId, table.revision),
  ],
);
