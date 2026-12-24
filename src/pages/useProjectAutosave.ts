import { useCallback, useEffect, useRef, useState } from 'react';
import { LabApiError, labFetcher, labMutation } from './labApi';
import type { LabFiles } from './labTemplates';
import type { LabProject } from './labTypes';

export type SaveStatus = 'saved' | 'saving' | 'error';
export interface ProjectSnapshot { files: LabFiles; name: string }
interface StoredDraft extends ProjectSnapshot { revision: number }
interface ProjectResponse { project: LabProject }

const SAVE_DELAY = 700;
const CONFLICT_MESSAGE = 'This project changed elsewhere. Your edits are still here; choose whether to save your version or discard it.';

function draftKey(owner: string, projectId: string): string {
  return `clab.projectDraft:${owner}:${projectId}`;
}

export function clearProjectDraft(owner: string, projectId: string): void {
  writeDraft(draftKey(owner, projectId), null);
}

export function sameProjectSnapshot(left: ProjectSnapshot, right: ProjectSnapshot): boolean {
  if (left.name.trim() !== right.name.trim()) return false;
  const leftPaths = Object.keys(left.files).sort();
  const rightPaths = Object.keys(right.files).sort();
  return leftPaths.length === rightPaths.length && leftPaths.every((path, index) => path === rightPaths[index] && left.files[path] === right.files[path]);
}

function readDraft(key: string, project: LabProject): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const draft: unknown = JSON.parse(raw);
    if (!draft || typeof draft !== 'object' || !('name' in draft) || !('files' in draft) || !('revision' in draft)) return null;
    if (typeof draft.name !== 'string' || typeof draft.revision !== 'number' || !Number.isInteger(draft.revision) || draft.revision < 1) return null;
    if (!draft.files || typeof draft.files !== 'object' || Array.isArray(draft.files) || !Object.values(draft.files).every((value) => typeof value === 'string')) return null;
    const snapshot = { name: draft.name, files: draft.files as LabFiles, revision: draft.revision };
    if (sameProjectSnapshot(snapshot, project)) {
      window.localStorage.removeItem(key);
      return null;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: StoredDraft | null): void {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // Autosave and navigation protection still work when storage is unavailable.
  }
}

function isConflict(error: unknown): boolean {
  return error instanceof LabApiError && error.status === 409;
}

export function useProjectAutosave(owner: string, project: LabProject, onSaved: () => void) {
  const key = draftKey(owner, project.id);
  const url = `/api/lab/projects/${encodeURIComponent(project.id)}`;
  const [initialDraft] = useState(() => readDraft(key, project));
  const [status, setStatus] = useState<SaveStatus>(initialDraft ? (initialDraft.revision === project.revision ? 'saving' : 'error') : 'saved');
  const [error, setError] = useState(initialDraft && initialDraft.revision !== project.revision ? CONFLICT_MESSAGE : '');
  const [conflict, setConflict] = useState(Boolean(initialDraft && initialDraft.revision !== project.revision));
  const revision = useRef(project.revision);
  const baseline = useRef<ProjectSnapshot>({ files: project.files, name: project.name });
  const pending = useRef<ProjectSnapshot | null>(initialDraft && { files: initialDraft.files, name: initialDraft.name });
  const conflictRef = useRef(conflict);
  const failed = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(true);
  const savedCallback = useRef(onSaved);
  savedCallback.current = onSaved;

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const updateStatus = useCallback((next: SaveStatus, message = '') => {
    if (!active.current) return;
    setStatus(next);
    setError(message);
  }, []);

  const flush = useCallback(function flush(): Promise<boolean> {
    if (inFlight.current) {
      return inFlight.current.then(() => pending.current && !conflictRef.current && !failed.current ? flush() : !pending.current);
    }
    if (conflictRef.current) return Promise.resolve(false);
    const snapshot = pending.current;
    if (!snapshot) return Promise.resolve(true);
    if (failed.current) return Promise.resolve(false);
    if (!snapshot.name.trim()) {
      updateStatus('error', 'Give your project a name before saving.');
      failed.current = true;
      return Promise.resolve(false);
    }
    clearTimer();
    pending.current = null;
    updateStatus('saving');

    const operation = (async () => {
      try {
        const response = await labMutation<ProjectResponse>(url, 'PUT', {
          files: snapshot.files,
          name: snapshot.name.trim(),
          revision: revision.current,
        });
        revision.current = response.project.revision;
        baseline.current = { files: snapshot.files, name: snapshot.name.trim() };
        failed.current = false;
        if (pending.current) {
          writeDraft(key, { ...pending.current, revision: revision.current });
        } else {
          writeDraft(key, null);
          updateStatus('saved');
        }
        savedCallback.current();
        return !pending.current;
      } catch (caught) {
        const newerPending = pending.current !== null;
        if (!newerPending) pending.current = snapshot;
        writeDraft(key, { ...(pending.current ?? snapshot), revision: revision.current });
        if (isConflict(caught)) {
          conflictRef.current = true;
          if (active.current) setConflict(true);
          failed.current = true;
          updateStatus('error', CONFLICT_MESSAGE);
        } else if (newerPending) {
          failed.current = false;
          updateStatus('saving');
        } else {
          failed.current = true;
          updateStatus('error', caught instanceof Error ? caught.message : 'Changes could not be saved.');
        }
        return false;
      } finally {
        inFlight.current = null;
        if (pending.current && !conflictRef.current && !failed.current && active.current) {
          clearTimer();
          timer.current = setTimeout(() => void flush(), 0);
        }
      }
    })();
    inFlight.current = operation;
    return operation;
  }, [clearTimer, key, updateStatus, url]);

  const enqueue = useCallback((files: LabFiles, name: string, restoredRevision?: number) => {
    const snapshot = { files, name };
    if (restoredRevision !== undefined) {
      clearTimer();
      revision.current = restoredRevision;
      baseline.current = snapshot;
      pending.current = null;
      conflictRef.current = false;
      failed.current = false;
      if (active.current) setConflict(false);
      writeDraft(key, null);
      updateStatus('saved');
      savedCallback.current();
      return;
    }
    if (sameProjectSnapshot(snapshot, baseline.current) && !pending.current && !inFlight.current) return;
    pending.current = snapshot;
    if (!conflictRef.current) {
      failed.current = false;
      updateStatus('saving');
    }
    writeDraft(key, { ...snapshot, revision: revision.current });
    clearTimer();
    if (!conflictRef.current) timer.current = setTimeout(() => void flush(), SAVE_DELAY);
  }, [clearTimer, flush, key, updateStatus]);

  const getRevision = useCallback(() => revision.current, []);

  const retry = useCallback(() => {
    if (conflictRef.current) return Promise.resolve(false);
    failed.current = false;
    return flush();
  }, [flush]);

  const overwrite = useCallback(async () => {
    try {
      const latest = await labFetcher<ProjectResponse>(url);
      revision.current = latest.project.revision;
      conflictRef.current = false;
      failed.current = false;
      if (active.current) setConflict(false);
      return flush();
    } catch (caught) {
      updateStatus('error', caught instanceof Error ? caught.message : 'The latest revision could not be loaded.');
      return false;
    }
  }, [flush, updateStatus, url]);

  const discard = useCallback(async (): Promise<LabProject | null> => {
    try {
      const latest = await labFetcher<ProjectResponse>(url);
      clearTimer();
      revision.current = latest.project.revision;
      baseline.current = { files: latest.project.files, name: latest.project.name };
      pending.current = null;
      conflictRef.current = false;
      failed.current = false;
      if (active.current) setConflict(false);
      writeDraft(key, null);
      updateStatus('saved');
      return latest.project;
    } catch (caught) {
      updateStatus('error', caught instanceof Error ? caught.message : 'The latest revision could not be loaded.');
      return null;
    }
  }, [clearTimer, key, updateStatus, url]);

  useEffect(() => {
    active.current = true;
    if (initialDraft && !conflictRef.current) {
      timer.current = setTimeout(() => void flush(), SAVE_DELAY);
    }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!pending.current && !inFlight.current) return;
      if (pending.current && !conflictRef.current) void flush();
      event.preventDefault();
      event.returnValue = '';
    };
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden' && pending.current && !conflictRef.current) void flush();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      active.current = false;
      clearTimer();
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', visibilityChanged);
      if (pending.current && !conflictRef.current) void flush();
    };
  }, [clearTimer, flush, initialDraft]);

  return { status, error, conflict, initialSnapshot: initialDraft, enqueue, flush, getRevision, retry, overwrite, discard };
}
