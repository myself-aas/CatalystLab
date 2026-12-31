import type { ProjectFiles } from './workspaceTemplates';

export type RevisionSource = 'manual' | 'ai' | 'restore' | 'import';

export interface ProjectRevision {
  id: string;
  projectId: string;
  revision: number;
  name: string;
  files: ProjectFiles;
  source: RevisionSource;
  createdAt: string;
}

export interface RevisionFileChange {
  path: string;
  before: string | null;
  after: string | null;
  kind: 'added' | 'removed' | 'changed';
}

export function compareRevisionFiles(before: ProjectFiles, after: ProjectFiles): RevisionFileChange[] {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...paths]
    .sort()
    .flatMap((path) => {
      const previous = Object.hasOwn(before, path) ? before[path]! : null;
      const current = Object.hasOwn(after, path) ? after[path]! : null;
      if (previous === current) return [];
      return [{
        path,
        before: previous,
        after: current,
        kind: previous === null ? 'added' as const : current === null ? 'removed' as const : 'changed' as const,
      }];
    });
}

export class StaleProjectRevisionError extends Error {
  constructor() {
    super('This project changed elsewhere. Reload the latest revision before restoring.');
    this.name = 'StaleProjectRevisionError';
  }
}

export function restoreProjectRevision(revision: Pick<ProjectRevision, 'name' | 'files'>, currentRevision: number): { name: string; files: ProjectFiles; revision: number; activePath: string } {
  const files = structuredClone(revision.files);
  const activePath = Object.keys(files)[0] ?? '/App.js';
  return { name: revision.name, files, revision: currentRevision + 1, activePath };
}

export function prepareRevisionRestore<T extends { name: string; files: ProjectFiles; revision: number }>(
  current: T,
  target: Pick<ProjectRevision, 'name' | 'files'>,
  expectedRevision: number,
): T {
  if (current.revision !== expectedRevision) throw new StaleProjectRevisionError();
  return {
    ...current,
    name: target.name,
    files: structuredClone(target.files),
    revision: current.revision + 1,
  };
}
