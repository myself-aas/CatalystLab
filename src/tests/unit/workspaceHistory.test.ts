import { describe, expect, it } from 'vitest';
import { compareRevisionFiles, prepareRevisionRestore } from '@/pages/workspaceHistory';

type Revision = { id: string; name: string; revision: number; files: Record<string, string>; source: 'manual' | 'ai' | 'restore' | 'import'; createdAt: string };
type RestoreResult<T> = (current: T, target: Revision, expectedRevision: number) => T & { name: string; files: Record<string, string>; revision: number };
type Compare = (before: Record<string, string>, after: Record<string, string>) => Array<{ path: string; before: string | null; after: string | null; kind: 'added' | 'removed' | 'changed' }>;

describe('project revision helpers', () => {
  it('compares previous and current project files by path and change type', () => {
    const compare = compareRevisionFiles as Compare;

    expect(compare({ '/old.js': 'old', '/same.css': 'same' }, { '/new.js': 'new', '/same.css': 'same' })).toEqual([
      { path: '/new.js', before: null, after: 'new', kind: 'added' },
      { path: '/old.js', before: 'old', after: null, kind: 'removed' },
    ]);
  });

  it('restores code as a new monotonic revision and does not mutate its checkpoint', () => {
    const restore = prepareRevisionRestore as RestoreResult<{ id: string; name: string; revision: number; files: Record<string, string> }>;
    const checkpoint: Revision = { id: 'rev-1', name: 'Before redesign', revision: 2, files: { '/App.js': 'old' }, source: 'manual', createdAt: '2026-12-17T00:00:00Z' };

    const result = restore({ id: 'project-1', name: 'Current', revision: 7, files: { '/App.js': 'new' } }, checkpoint, 7);

    expect(result).toMatchObject({ name: 'Before redesign', revision: 8, files: { '/App.js': 'old' } });
    expect(checkpoint.revision).toBe(2);
    expect(checkpoint.files['/App.js']).toBe('old');
  });

  it('rejects stale restore attempts instead of overwriting newer code', () => {
    const restore = prepareRevisionRestore as RestoreResult<{ id: string; name: string; revision: number; files: Record<string, string> }>;

    expect(() => restore({ id: 'project-1', name: 'Current', revision: 8, files: { '/App.js': 'newer' } }, {
      id: 'rev-1', name: 'Older', revision: 2, files: { '/App.js': 'old' }, source: 'manual', createdAt: '2026-12-17T00:00:00Z',
    }, 7)).toThrow(/changed elsewhere/i);
  });
});
