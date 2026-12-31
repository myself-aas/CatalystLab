import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceApiError, workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';
import type { WorkspaceProject } from '../../pages/workspaceTypes';
import { useProjectAutosave } from '../../pages/useProjectAutosave';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const project: WorkspaceProject = { id: 'project', name: 'Original', framework: 'react-vite', revision: 1, files: { '/App.js': 'original' }, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
const mutation = vi.mocked(workspaceMutation);
const fetcher = vi.mocked(workspaceFetcher);
const response = (revision: number) => ({ project: { ...project, revision } });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  mutation.mockReset();
  fetcher.mockReset();
});

afterEach(() => { vi.useRealTimers(); });

describe('project autosave', () => {
  it('serializes edits made during an in-flight save and uses the returned revision', async () => {
    let finishFirst!: (value: { project: WorkspaceProject }) => void;
    mutation.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }));
    mutation.mockResolvedValueOnce(response(3));
    const onSaved = vi.fn();
    const { result } = renderHook(() => useProjectAutosave('owner', project, onSaved));
    act(() => result.current.enqueue({ '/App.js': 'first' }, 'First'));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(mutation).toHaveBeenCalledTimes(1);
    act(() => result.current.enqueue({ '/App.js': 'latest' }, 'Latest'));
    await act(async () => { finishFirst(response(2)); await vi.advanceTimersByTimeAsync(0); });
    expect(mutation).toHaveBeenNthCalledWith(2, '/api/workspace/projects/project', 'PUT', { files: { '/App.js': 'latest' }, name: 'Latest', revision: 2 });
    expect(result.current.status).toBe('saved');
    expect(onSaved).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('clab.projectDraft:owner:project')).toBeNull();
  });

  it('retains failed snapshots for explicit retry and account-scoped recovery', async () => {
    mutation.mockRejectedValueOnce(new Error('offline'));
    mutation.mockResolvedValueOnce(response(2));
    const first = renderHook(() => useProjectAutosave('owner-a', project, vi.fn()));
    act(() => first.result.current.enqueue({ '/App.js': 'unsaved' }, 'Unsaved'));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(first.result.current.status).toBe('error');
    expect(localStorage.getItem('clab.projectDraft:owner-a:project')).toContain('unsaved');
    first.unmount();

    const other = renderHook(() => useProjectAutosave('owner-b', project, vi.fn()));
    expect(other.result.current.initialSnapshot).toBeNull();
    expect(other.result.current.status).toBe('saved');
    other.unmount();

    const recovered = renderHook(() => useProjectAutosave('owner-a', project, vi.fn()));
    expect(recovered.result.current.initialSnapshot?.name).toBe('Unsaved');
    await act(async () => { await recovered.result.current.retry(); });
    expect(recovered.result.current.status).toBe('saved');
    expect(mutation).toHaveBeenLastCalledWith('/api/workspace/projects/project', 'PUT', { files: { '/App.js': 'unsaved' }, name: 'Unsaved', revision: 1 });
  });

  it('flushes a pending snapshot on unmount instead of dropping it', async () => {
    mutation.mockResolvedValueOnce(response(2));
    const { result, unmount } = renderHook(() => useProjectAutosave('owner', project, vi.fn()));
    act(() => result.current.enqueue({ '/App.js': 'latest' }, 'Latest'));
    await act(async () => { unmount(); });
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(mutation).toHaveBeenCalledWith('/api/workspace/projects/project', 'PUT', { files: { '/App.js': 'latest' }, name: 'Latest', revision: 1 });
  });

  it('adopts a restored server revision and clears pending drafts without another save', async () => {
    const onSaved = vi.fn();
    const { result } = renderHook(() => useProjectAutosave('owner', project, onSaved));
    act(() => result.current.enqueue({ '/App.js': 'unsaved' }, 'Unsaved'));
    expect(localStorage.getItem('clab.projectDraft:owner:project')).toContain('unsaved');
    act(() => result.current.enqueue({ '/App.js': 'restored' }, 'Restored', 4));
    expect(result.current.getRevision()).toBe(4);
    expect(result.current.status).toBe('saved');
    expect(localStorage.getItem('clab.projectDraft:owner:project')).toBeNull();
    expect(onSaved).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(mutation).not.toHaveBeenCalled();
  });

  it('surfaces revision conflicts and overwrites only after an explicit choice', async () => {
    mutation.mockRejectedValueOnce(new WorkspaceApiError('conflict', 409));
    mutation.mockResolvedValueOnce(response(4));
    fetcher.mockResolvedValueOnce(response(3));
    const { result } = renderHook(() => useProjectAutosave('owner', project, vi.fn()));
    act(() => result.current.enqueue({ '/App.js': 'mine' }, 'Mine'));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(result.current.conflict).toBe(true);
    expect(result.current.error).toContain('changed elsewhere');
    expect(mutation).toHaveBeenCalledTimes(1);
    await act(async () => { await result.current.overwrite(); });
    expect(fetcher).toHaveBeenCalledWith('/api/workspace/projects/project');
    expect(mutation).toHaveBeenLastCalledWith('/api/workspace/projects/project', 'PUT', { files: { '/App.js': 'mine' }, name: 'Mine', revision: 3 });
    expect(result.current.status).toBe('saved');
  });
});
