import { index, integer, jsonb, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

export type LabFramework = 'react-vite' | 'nextjs' | 'angular';

export const labProjects = pgTable(
  'lab_projects',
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
  (table) => [index('lab_projects_user_updated_at_idx').on(table.userId, table.updatedAt)],
);
