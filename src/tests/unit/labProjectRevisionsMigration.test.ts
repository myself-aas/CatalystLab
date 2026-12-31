import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';

let database: PGlite;

afterEach(async () => {
  if (database) await database.close();
});

async function migrationFile(name: string): Promise<string> {
  return readFile(path.join(process.cwd(), 'server/db', name), 'utf8');
}

describe('project revisions migration', () => {
  it('preserves explicit legacy ownership mappings without allowing duplicate links', async () => {
    database = new PGlite();
    const migration = await migrationFile('003_auth_owner_aliases.sql');
    await database.exec(migration);
    await database.exec(migration);
    await database.query("INSERT INTO public.auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('supabase-user', 'firebase:legacy-user')");
    await expect(database.query("INSERT INTO public.auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('another-user', 'firebase:legacy-user')")).rejects.toThrow();
    await expect(database.query("INSERT INTO public.auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('supabase-user', 'firebase:another-owner')")).rejects.toThrow();
    await expect(database.query("INSERT INTO public.auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('invalid', 'untrusted-owner')")).rejects.toThrow();
  });

  it('applies idempotently and enforces revision, ownership, JSON, source, uniqueness and cascade rules', async () => {
    database = new PGlite();
    const base = await migrationFile('001_lab_platform.sql');
    const migration = await migrationFile('002_project_revisions.sql');
    await database.exec(base);
    await database.exec(migration);
    await database.exec(base);
    await database.exec(migration);

    const table = await database.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'project_revisions'",
    );
    expect(table.rows).toHaveLength(1);

    await database.query("INSERT INTO public.projects (id, user_id, name, framework, files) VALUES ('project-1', 'owner-1', 'Starter', 'react-vite', '{}')");
    await database.query(`INSERT INTO public.project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-1', 'project-1', 'owner-1', 1, 'Starter', '{"/App.js":"source"}', 'manual')`);
    const stored = await database.query<{ source: string; files: { '/App.js': string } }>(
      "SELECT source, files FROM public.project_revisions WHERE id = 'revision-1'",
    );
    expect(stored.rows[0]).toEqual({ source: 'manual', files: { '/App.js': 'source' } });

    await expect(database.query(`INSERT INTO public.project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-duplicate', 'project-1', 'owner-1', 1, 'Duplicate', '{}', 'manual')`)).rejects.toThrow();
    await expect(database.query(`INSERT INTO public.project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-bad-source', 'project-1', 'owner-1', 2, 'Bad source', '{}', 'other')`)).rejects.toThrow();
    await expect(database.query(`INSERT INTO public.project_revisions
      (id, project_id, owner_id, revision, name, files, source)
      VALUES ('revision-bad-files', 'project-1', 'owner-1', 2, 'Bad files', '[]', 'manual')`)).rejects.toThrow();

    await database.query("DELETE FROM public.projects WHERE id = 'project-1'");
    const cascade = await database.query("SELECT id FROM public.project_revisions WHERE project_id = 'project-1'");
    expect(cascade.rows).toHaveLength(0);
  });

  it('Stage-1 006 + Stage-2 007 carry legacy lab_* data through a full replay in order', async () => {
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

    // Replay in runner order: edited 001/002 create the new-name tables, 006
    // copies projects + repoints the FK, 007 merges revisions (both-exist branch).
    await database.exec(await migrationFile('001_lab_platform.sql'));
    await database.exec(await migrationFile('002_project_revisions.sql'));
    await database.exec(await migrationFile('006_workspace_projects.sql'));
    await database.exec(await migrationFile('006_workspace_projects.sql'));
    await database.exec(await migrationFile('007_project_revisions_rename.sql'));
    await database.exec(await migrationFile('007_project_revisions_rename.sql'));

    const carried = await database.query("SELECT id, name FROM public.projects WHERE id = 'legacy-1'");
    expect(carried.rows).toEqual([{ id: 'legacy-1', name: 'Legacy' }]);
    const revision = await database.query("SELECT id FROM public.project_revisions WHERE project_id = 'legacy-1'");
    expect(revision.rows).toHaveLength(1);
    for (const legacyTable of ['lab_projects', 'lab_project_revisions']) {
      const legacy = await database.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1", [legacyTable],
      );
      expect(legacy.rows).toHaveLength(0);
    }
    // FK anchors on projects after both renames: cascade still works.
    await database.query("DELETE FROM public.projects WHERE id = 'legacy-1'");
    const cascade = await database.query("SELECT id FROM public.project_revisions WHERE project_id = 'legacy-1'");
    expect(cascade.rows).toHaveLength(0);
  });

  it('Stage-2 007 pure-rename branch renames the table and its indexes', async () => {
    database = new PGlite();
    await database.exec(`CREATE TABLE public.projects (id text PRIMARY KEY)`);
    await database.exec(`CREATE TABLE public.lab_project_revisions (
      id text PRIMARY KEY,
      project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
      owner_id text NOT NULL, revision integer NOT NULL,
      name varchar(80) NOT NULL, files jsonb NOT NULL,
      source text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT lab_project_revisions_project_revision_unique UNIQUE (project_id, revision))`);
    await database.exec(`CREATE INDEX lab_project_revisions_owner_project_revision_idx
      ON public.lab_project_revisions (owner_id, project_id, revision DESC)`);
    await database.query("INSERT INTO public.projects (id) VALUES ('p1')");
    await database.query("INSERT INTO public.lab_project_revisions (id, project_id, owner_id, revision, name, files, source) VALUES ('r1', 'p1', 'o1', 1, 'N', '{}', 'manual')");

    await database.exec(await migrationFile('007_project_revisions_rename.sql'));
    await database.exec(await migrationFile('007_project_revisions_rename.sql'));

    const carried = await database.query("SELECT id FROM public.project_revisions WHERE project_id = 'p1'");
    expect(carried.rows).toHaveLength(1);
    const indexes = await database.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'project_revisions' ORDER BY indexname",
    );
    expect(indexes.rows.map((row) => row.indexname)).toEqual([
      'project_revisions_owner_project_revision_idx',
      'project_revisions_pkey',
      'project_revisions_project_revision_unique',
    ]);
  });

  it('Stage-2 008 renames auth aliases (pure rename, then merge is a no-op)', async () => {
    database = new PGlite();
    await database.exec(`CREATE TABLE public.lab_auth_owner_aliases (
      supabase_user_id text PRIMARY KEY CHECK (supabase_user_id <> ''),
      legacy_owner_id text NOT NULL UNIQUE CHECK (legacy_owner_id ~ '^firebase:.+$'))`);
    await database.query("INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('supabase-user', 'firebase:legacy-user')");

    await database.exec(await migrationFile('008_auth_owner_aliases_rename.sql'));
    await database.exec(await migrationFile('008_auth_owner_aliases_rename.sql'));

    const carried = await database.query("SELECT supabase_user_id FROM public.auth_owner_aliases WHERE supabase_user_id = 'supabase-user'");
    expect(carried.rows).toHaveLength(1);
    const constraints = await database.query<{ conname: string }>(
      "SELECT conname FROM pg_constraint WHERE conrelid = 'public.auth_owner_aliases'::regclass ORDER BY conname",
    );
    expect(constraints.rows.map((row) => row.conname.toLowerCase())).not.toContain('lab_auth_owner_aliases_pkey');
    expect(constraints.rows.map((row) => row.conname.toLowerCase())).not.toContain('lab_auth_owner_aliases_legacy_owner_id_key');

    // Merge branch: edited 003 creates the new table on a legacy deployment,
    // then 008 must carry any old rows over exactly once.
    await database.exec(`CREATE TABLE public.lab_auth_owner_aliases (
      supabase_user_id text PRIMARY KEY, legacy_owner_id text NOT NULL UNIQUE)`);
    await database.query("INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id) VALUES ('second-user', 'firebase:second')");
    await database.exec(await migrationFile('008_auth_owner_aliases_rename.sql'));
    const merged = await database.query("SELECT supabase_user_id FROM public.auth_owner_aliases ORDER BY supabase_user_id");
    expect(merged.rows).toEqual([{ supabase_user_id: 'second-user' }, { supabase_user_id: 'supabase-user' }]);
    const legacy = await database.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lab_auth_owner_aliases'");
    expect(legacy.rows).toHaveLength(0);
  });
});
