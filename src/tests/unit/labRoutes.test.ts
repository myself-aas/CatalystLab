// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createLabRouter, validateProjectFiles, type LabRouterDependencies } from '../../../server/core/labRoutes';
import { getDb } from '../../../server/db';
import type { LabFiles } from '../../pages/labTemplates';

interface ProjectRow {
  id: string;
  userId: string;
  name: string;
  framework: 'react-vite';
  files: LabFiles;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

const storedProjects = new Map<string, ProjectRow>();
let activeUserId = 'owner-one';
let transactionTail = Promise.resolve();
const dialect = new PgDialect();

function matches(project: ProjectRow, condition?: SQL): boolean {
  if (!condition) return true;
  const query = dialect.sqlToQuery(condition);
  const fields = { id: 'id', user_id: 'userId', revision: 'revision' } as const;
  for (const match of query.sql.matchAll(/"lab_projects"\."(id|user_id|revision)"\s*=\s*\$(\d+)/g)) {
    const field = fields[match[1] as keyof typeof fields];
    if (project[field] !== query.params[Number(match[2]) - 1]) return false;
  }
  return true;
}

function fakeDatabase() {
  const database = {
    execute: async () => undefined,
    transaction: <T>(callback: (tx: object) => Promise<T>): Promise<T> => {
      const operation = transactionTail.then(() => callback(database));
      transactionTail = operation.then(() => undefined, () => undefined);
      return operation;
    },
    select: (selection?: Record<string, unknown>) => ({
      from: () => ({
        where: (condition?: SQL) => {
          if (selection && Object.hasOwn(selection, 'total')) {
            const total = [...storedProjects.values()].filter((project) => matches(project, condition)).length;
            return Promise.resolve([{ total }]);
          }
          return {
            orderBy: () => ({
              limit: async (limit: number) => [...storedProjects.values()]
                .filter((project) => matches(project, condition))
                .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime())
                .slice(0, limit),
            }),
          };
        },
      }),
    }),
    insert: () => ({
      values: (project: Omit<ProjectRow, 'revision' | 'createdAt' | 'updatedAt'>) => ({
        returning: async () => {
          const now = new Date();
          const row: ProjectRow = { ...project, revision: 1, createdAt: now, updatedAt: now };
          storedProjects.set(row.id, row);
          return [row];
        },
      }),
    }),
    query: {
      labProjects: {
        findFirst: async ({ where }: { where?: SQL }) => [...storedProjects.values()].find((project) => matches(project, where)),
      },
    },
    update: () => ({
      set: (changes: Partial<ProjectRow>) => ({
        where: (condition?: SQL) => ({
          returning: async () => {
            const row = [...storedProjects.values()].find((project) => matches(project, condition));
            if (!row || changes.revision !== row.revision + 1) return [];
            const updated = { ...row, ...changes, updatedAt: changes.updatedAt ?? new Date() };
            storedProjects.set(updated.id, updated);
            return [updated];
          },
        }),
      }),
    }),
    delete: () => ({
      where: (condition?: SQL) => ({
        returning: async () => {
          const row = [...storedProjects.values()].find((project) => matches(project, condition));
          if (!row) return [];
          storedProjects.delete(row.id);
          return [{ id: row.id }];
        },
      }),
    }),
  };
  return database;
}

const fakeDb = fakeDatabase() as unknown as ReturnType<typeof getDb>;

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  const dependencies: LabRouterDependencies = {
    resolveUser: async () => activeUserId,
    getDb: () => fakeDb,
  };
  app.use('/api/lab', createLabRouter(dependencies));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

beforeEach(() => {
  storedProjects.clear();
  activeUserId = 'owner-one';
});

describe('validateProjectFiles', () => {
  it('accepts bounded project source files', () => {
    expect(validateProjectFiles({ '/App.js': 'export default function App() { return null; }', '/styles.css': 'body { margin: 0; }' })).toBe(true);
  });

  it('rejects traversal, generated and credential files', () => {
    expect(validateProjectFiles({ '/../outside.js': 'nope' })).toBe(false);
    expect(validateProjectFiles({ '/.env.local': 'secret=value' })).toBe(false);
    expect(validateProjectFiles({ '/node_modules/react/index.js': 'nope' })).toBe(false);
    expect(validateProjectFiles({ '/keys/deploy.pem': 'private key' })).toBe(false);
  });

  it('rejects empty, oversized and excessive file sets', () => {
    expect(validateProjectFiles({})).toBe(false);
    expect(validateProjectFiles({ '/large.js': 'x'.repeat(40_001) })).toBe(false);
    expect(validateProjectFiles(Object.fromEntries(Array.from({ length: 41 }, (_, index) => [`/file-${index}.js`, 'x'])))).toBe(false);
  });
});

describe('owner-scoped project API', () => {
  it('creates, lists, loads, revision-saves and deletes an owned project', async () => {
    const createResponse = await fetch(`${baseUrl}/api/lab/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Starter', framework: 'react-vite', files: { '/App.js': 'export default 1;' } }),
    });
    expect(createResponse.status).toBe(201);
    expect(createResponse.headers.get('cache-control')).toBe('private, no-store');
    const created = (await createResponse.json()).project as ProjectRow;
    expect(created.userId).toBeUndefined();
    expect(created.revision).toBe(1);

    const listResponse = await fetch(`${baseUrl}/api/lab/projects`);
    expect(listResponse.status).toBe(200);
    const listed = await listResponse.json();
    expect(listed.projects).toHaveLength(1);
    expect(listed.projects[0].files).toBeUndefined();

    const loadedResponse = await fetch(`${baseUrl}/api/lab/projects/${created.id}`);
    expect(loadedResponse.status).toBe(200);
    expect((await loadedResponse.json()).project.files['/App.js']).toBe('export default 1;');

    const saveResponse = await fetch(`${baseUrl}/api/lab/projects/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Updated', files: { '/App.js': 'export default 2;' }, revision: 1 }),
    });
    expect(saveResponse.status).toBe(200);
    const saved = (await saveResponse.json()).project as ProjectRow;
    expect(saved.revision).toBe(2);
    expect(saved.userId).toBeUndefined();

    const conflictResponse = await fetch(`${baseUrl}/api/lab/projects/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Stale', files: { '/App.js': 'stale' }, revision: 1 }),
    });
    expect(conflictResponse.status).toBe(409);

    const deleteResponse = await fetch(`${baseUrl}/api/lab/projects/${created.id}`, { method: 'DELETE' });
    expect(deleteResponse.status).toBe(204);
    expect(storedProjects.size).toBe(0);
  });

  it('accepts the same preview host when HTTPS terminates at a proxy', async () => {
    const host = new URL(baseUrl).host;
    const response = await fetch(`${baseUrl}/api/lab/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `https://${host}` }, body: JSON.stringify({ name: 'Preview', framework: 'react-vite', files: { '/App.js': 'x' } }) });
    expect(response.status).toBe(201);
  });

  it('accepts the configured browser origin when a proxy forwards a mutation', async () => {
    const previous = process.env.APP_ORIGIN;
    process.env.APP_ORIGIN = 'https://www.example.com';
    try {
      const response = await fetch(`${baseUrl}/api/lab/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://www.example.com', 'X-Forwarded-Host': 'www.example.com', 'X-Forwarded-Proto': 'https' }, body: JSON.stringify({ name: 'Proxied', framework: 'react-vite', files: { '/App.js': 'x' } }) });
      expect(response.status).toBe(201);
    } finally {
      if (previous === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = previous;
    }
  });

  it('rejects planned frameworks and invalid source before writes', async () => {
    const nextResponse = await fetch(`${baseUrl}/api/lab/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Next app', framework: 'nextjs', files: { '/App.js': 'x' } }),
    });
    expect(nextResponse.status).toBe(400);

    const invalidFilesResponse = await fetch(`${baseUrl}/api/lab/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bad path', framework: 'react-vite', files: { '/../outside.js': 'x' } }),
    });
    expect(invalidFilesResponse.status).toBe(400);
    expect(storedProjects.size).toBe(0);
  });

  it('limits each owner to 25 projects', async () => {
    for (let index = 0; index < 25; index += 1) {
      storedProjects.set(`project-${index}`, {
        id: `project-${index}`,
        userId: activeUserId,
        name: `Project ${index}`,
        framework: 'react-vite',
        files: { '/App.js': 'x' },
        revision: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    const response = await fetch(`${baseUrl}/api/lab/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Over quota', framework: 'react-vite', files: { '/App.js': 'x' } }),
    });
    expect(response.status).toBe(429);
  });

  it('selects only the requested project among multiple owned projects', async () => {
    for (const id of ['first', 'second']) {
      storedProjects.set(id, { id, userId: activeUserId, name: id, framework: 'react-vite', files: { '/App.js': id }, revision: 1, createdAt: new Date(), updatedAt: new Date() });
    }
    const response = await fetch(`${baseUrl}/api/lab/projects/second`);
    expect((await response.json()).project.name).toBe('second');
    const saved = await fetch(`${baseUrl}/api/lab/projects/second`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'changed', files: { '/App.js': 'new' }, revision: 1 }) });
    expect(saved.status).toBe(200);
    expect(storedProjects.get('first')?.name).toBe('first');
    expect(storedProjects.get('second')?.name).toBe('changed');
    expect((await fetch(`${baseUrl}/api/lab/projects/second`, { method: 'DELETE' })).status).toBe(204);
    expect(storedProjects.has('first')).toBe(true);
    expect(storedProjects.has('second')).toBe(false);
  });

  it('serializes concurrent creation at the owner quota', async () => {
    for (let index = 0; index < 24; index += 1) {
      storedProjects.set(`project-${index}`, { id: `project-${index}`, userId: activeUserId, name: `Project ${index}`, framework: 'react-vite', files: { '/App.js': 'x' }, revision: 1, createdAt: new Date(), updatedAt: new Date() });
    }
    const results = await Promise.all([1, 2].map((index) => fetch(`${baseUrl}/api/lab/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `Concurrent ${index}`, framework: 'react-vite', files: { '/App.js': 'x' } }) })));
    expect(results.map((response) => response.status).sort()).toEqual([201, 429]);
    expect(storedProjects.size).toBe(25);
  });

  it('does not expose another owner’s project', async () => {
    storedProjects.set('private-project', {
      id: 'private-project',
      userId: 'owner-one',
      name: 'Private',
      framework: 'react-vite',
      files: { '/App.js': 'private' },
      revision: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    activeUserId = 'owner-two';

    const response = await fetch(`${baseUrl}/api/lab/projects/private-project`);
    expect(response.status).toBe(404);
    const update = await fetch(`${baseUrl}/api/lab/projects/private-project`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'stolen', files: { '/App.js': 'x' }, revision: 1 }) });
    expect(update.status).toBe(409);
    expect((await fetch(`${baseUrl}/api/lab/projects/private-project`, { method: 'DELETE' })).status).toBe(404);
    expect(storedProjects.get('private-project')?.name).toBe('Private');
  });
});
