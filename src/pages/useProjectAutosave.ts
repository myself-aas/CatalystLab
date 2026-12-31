import { useCallback, useRef } from 'react';
import { workspaceFetcher, workspaceMutation } from './workspaceApi';
import type { ProjectFiles } from './workspaceTemplates';
import type { WorkspaceProject } from './workspaceTypes';
import { useRevisionedAutosave, type SaveStatus } from './useRevisionedAutosave';

export type { SaveStatus };
export interface ProjectSnapshot { files: ProjectFiles; name: string }
interface ProjectResponse { project: WorkspaceProject }

const CONFLICT_MESSAGE = 'This project changed elsewhere. Your edits are still here; choose whether to save your version or discard it.';

function draftKey(owner: string, projectId: string): string {
  return `clab.projectDraft:${owner}:${projectId}`;
}

export function clearProjectDraft(owner: string, projectId: string): void {
  try {
    window.localStorage.removeItem(draftKey(owner, projectId));
  } catch {
    // Storage may be unavailable; there is simply no draft to clear.
  }
}

export function sameProjectSnapshot(left: ProjectSnapshot, right: ProjectSnapshot): boolean {
  if (left.name.trim() !== right.name.trim()) return false;
  const leftPaths = Object.keys(left.files).sort();
  const rightPaths = Object.keys(right.files).sort();
  return leftPaths.length === rightPaths.length && leftPaths.every((path, index) => path === rightPaths[index] && left.files[path] === right.files[path]);
}

function isStoredSnapshot(value: unknown): value is ProjectSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.name !== 'string') return false;
  const { files } = record;
  return !!files && typeof files === 'object' && !Array.isArray(files)
    && Object.values(files).every((entry) => typeof entry === 'string');
}

/**
 * Project autosave on top of the shared revisioned autosave. The wrapper owns
 * the project draft key, the stored `{files, name, revision}` shape, and the
 * API calls; the state machine (debounce, serialization, conflict, recovery)
 * lives in useRevisionedAutosave.
 */
export function useProjectAutosave(owner: string, project: WorkspaceProject, onSaved: () => void) {
  const key = draftKey(owner, project.id);
  const url = `/api/workspace/projects/${encodeURIComponent(project.id)}`;
  const latestProject = useRef<WorkspaceProject | null>(null);

  const load = useCallback(async (): Promise<{ value: ProjectSnapshot; revision: number }> => {
    const response = await workspaceFetcher<ProjectResponse>(url);
    latestProject.current = response.project;
    return {
      value: { files: response.project.files, name: response.project.name },
      revision: response.project.revision,
    };
  }, [url]);

  const save = useCallback(async (value: ProjectSnapshot, revision: number): Promise<{ revision: number }> => {
    const response = await workspaceMutation<ProjectResponse>(url, 'PUT', {
      files: value.files,
      name: value.name.trim(),
      revision,
    });
    return { revision: response.project.revision };
  }, [url]);

  const autosave = useRevisionedAutosave<ProjectSnapshot>({
    storageKey: key,
    initial: { value: { files: project.files, name: project.name }, revision: project.revision },
    isSame: sameProjectSnapshot,
    isStoredValue: isStoredSnapshot,
    validate: (value) => (value.name.trim() ? null : 'Give your project a name before saving.'),
    save,
    load,
    onSaved,
    conflictMessage: CONFLICT_MESSAGE,
  });

  const { enqueue: enqueueValue, discard: discardValue, initialDraft, ...rest } = autosave;

  const enqueue = useCallback((files: ProjectFiles, name: string, restoredRevision?: number) => {
    enqueueValue({ files, name }, restoredRevision);
  }, [enqueueValue]);

  const discard = useCallback(async (): Promise<WorkspaceProject | null> => {
    const discarded = await discardValue();
    return discarded ? latestProject.current : null;
  }, [discardValue]);

  return { ...rest, initialSnapshot: initialDraft, enqueue, discard };
}
