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

    await database.query("INSERT INTO public.lab_projects (id, user_id, name, framework, files) VALUES ('project-1', 'owner-1', 'Starter', 'react-vite', '{}')");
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

    await database.query("DELETE FROM public.lab_projects WHERE id = 'project-1'");
    const cascade = await database.query("SELECT id FROM public.lab_project_revisions WHERE project_id = 'project-1'");
    expect(cascade.rows).toHaveLength(0);
  });
});
