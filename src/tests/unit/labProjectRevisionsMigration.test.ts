import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';

let database: PGlite;

afterEach(async () => {
  if (database) await database.close();
});

describe('lab project revisions migration', () => {
  it('preserves explicit legacy ownership mappings without allowing duplicate links', async () => {
    database = new PGlite();
    const migration = await readFile(path.join(process.cwd(), 'server/db/003_lab_auth_owner_aliases.sql'), 'utf8');
    await database.exec(migration);
    await database.exec(migration);
    await database.query("INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('supabase-user', 'firebase:legacy-user')");
    await expect(database.query("INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('another-user', 'firebase:legacy-user')")).rejects.toThrow();
    await expect(database.query("INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('supabase-user', 'firebase:another-owner')")).rejects.toThrow();
    await expect(database.query("INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('invalid', 'untrusted-owner')")).rejects.toThrow();
  });

  it('applies idempotently and enforces revision, ownership, JSON, source, uniqueness and cascade rules', async () => {
    database = new PGlite();
    const base = await readFile(path.join(process.cwd(), 'server/db/001_lab_platform.sql'), 'utf8');
    const migration = await readFile(path.join(process.cwd(), 'server/db/002_lab_project_revisions.sql'), 'utf8');
    await database.exec(base);
    await database.exec(migration);
    await database.exec(base);
    await database.exec(migration);

    const table = await database.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lab_project_revisions'",
    );
    expect(table.rows).toHaveLength(1);

    await database.query("INSERT INTO public.projects (id, user_id, name, framework, files) VALUES ('project-1', 'owner-1', 'Starter', 'react-vite', '{}')");
    await database.query(`INSERT INTO public.lab_project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-1', 'project-1', 'owner-1', 1, 'Starter', '{"/App.js":"source"}', 'manual')`);
    const stored = await database.query<{ source: string; files: { '/App.js': string } }>(
      "SELECT source, files FROM public.lab_project_revisions WHERE id = 'revision-1'",
    );
    expect(stored.rows[0]).toEqual({ source: 'manual', files: { '/App.js': 'source' } });

    await expect(database.query(`INSERT INTO public.lab_project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-duplicate', 'project-1', 'owner-1', 1, 'Duplicate', '{}', 'manual')`)).rejects.toThrow();
    await expect(database.query(`INSERT INTO public.lab_project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-bad-source', 'project-1', 'owner-1', 2, 'Bad source', '{}', 'other')`)).rejects.toThrow();
    await expect(database.query(`INSERT INTO public.lab_project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-bad-files', 'project-1', 'owner-1', 2, 'Bad files', '[]', 'manual')`)).rejects.toThrow();

    await database.query("DELETE FROM public.projects WHERE id = 'project-1'");
    const cascade = await database.query("SELECT id FROM public.lab_project_revisions WHERE project_id = 'project-1'");
    expect(cascade.rows).toHaveLength(0);
  });

  it('Stage-1 006 carries legacy lab_projects data and repoints the revisions FK', async () => {
    database = new PGlite();
    // Frozen pre-Stage-1 shape, as an existing deployment would have it.
    await database.exec(`CREATE TABLE public.lab_projects (
      id text PRIMARY KEY, user_id text NOT NULL, name varchar(80) NOT NULL,
      framework varchar(24) NOT NULL CHECK (framework IN ('react-vite', 'nextjs', 'angular')),
      files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'object'),
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await database.exec(`CREATE TABLE public.lab_project_revisions (
      id text PRIMARY KEY,
      project_id text NOT NULL REFERENCES public.lab_projects(id) ON DELETE CASCADE,
      owner_id text NOT NULL, revision integer NOT NULL CHECK (revision > 0),
      name varchar(80) NOT NULL, files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'object'),
      source text NOT NULL CHECK (source IN ('manual', 'ai', 'restore', 'import')),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT lab_project_revisions_project_revision_unique UNIQUE (project_id, revision))`);
    await database.query("INSERT INTO public.lab_projects (id, user_id, name, framework, files) VALUES ('legacy-1', 'owner-1', 'Legacy', 'react-vite', '{}')");
    await database.query("INSERT INTO public.lab_project_revisions (id, project_id, owner_id, revision, name, files, source) VALUES ('rev-1', 'legacy-1', 'owner-1', 1, 'Legacy', '{}', 'manual')");

    const base = await readFile(path.join(process.cwd(), 'server/db/001_lab_platform.sql'), 'utf8');
    const rename = await readFile(path.join(process.cwd(), 'server/db/006_workspace_projects.sql'), 'utf8');
    await database.exec(base);
    await database.exec(rename);
    await database.exec(rename); // idempotent replay

    const carried = await database.query("SELECT id, name FROM public.projects WHERE id = 'legacy-1'");
    expect(carried.rows).toEqual([{ id: 'legacy-1', name: 'Legacy' }]);
    const legacy = await database.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lab_projects'");
    expect(legacy.rows).toHaveLength(0);
    const revision = await database.query("SELECT id FROM public.lab_project_revisions WHERE project_id = 'legacy-1'");
    expect(revision.rows).toHaveLength(1);
    // FK now anchors on projects: cascade still works after the rename.
    await database.query("DELETE FROM public.projects WHERE id = 'legacy-1'");
    const cascade = await database.query("SELECT id FROM public.lab_project_revisions WHERE project_id = 'legacy-1'");
    expect(cascade.rows).toHaveLength(0);
  });
});
