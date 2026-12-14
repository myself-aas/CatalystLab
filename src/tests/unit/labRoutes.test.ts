// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

function fakeDatabase() {
  return {
    select: (selection?: Record<string, unknown>) => ({
      from: () => ({
        where: () => {
          if (selection && Object.hasOwn(selection, 'total')) {
            const total = [...storedProjects.values()].filter((project) => project.userId === activeUserId).length;
            return Promise.resolve([{ total }]);
          }
          return {
            orderBy: () => ({
              limit: async (limit: number) => [...storedProjects.values()]
                .filter((project) => project.userId === activeUserId)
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
        findFirst: async () => [...storedProjects.values()].find((project) => project.userId === activeUserId),
      },
    },
    update: () => ({
      set: (changes: Partial<ProjectRow>) => ({
        where: () => ({
          returning: async () => {
            const row = [...storedProjects.values()].find((project) => project.userId === activeUserId);
            if (!row || changes.revision !== row.revision + 1) return [];
            const updated = { ...row, ...changes, updatedAt: changes.updatedAt ?? new Date() };
            storedProjects.set(updated.id, updated);
            return [updated];
          },
        }),
      }),
    }),
    delete: () => ({
      where: () => ({
        returning: async () => {
          const row = [...storedProjects.values()].find((project) => project.userId === activeUserId);
          if (!row) return [];
          storedProjects.delete(row.id);
          return [{ id: row.id }];
        },
      }),
    }),
  };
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
    expect((await saveResponse.json()).project.revision).toBe(2);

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
  });
});
