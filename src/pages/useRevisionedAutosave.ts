import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveStatus = 'saved' | 'saving' | 'error';

export interface AutosaveOptions<T> {
  storageKey: string;
  initial: { value: T; revision: number };
  isSame(left: T, right: T): boolean;
  isStoredValue(value: unknown): value is T;
  validate?(value: T): string | null; // message that blocks saving
  save(value: T, revision: number): Promise<{ revision: number }>;
  load(): Promise<{ value: T; revision: number }>;
  onSaved(): void;
  conflictMessage: string;
}

const SAVE_DELAY_MS = 700;
const LOAD_FAILURE_MESSAGE = 'The latest revision could not be loaded.';
const SAVE_FAILURE_MESSAGE = 'Changes could not be saved.';

interface StoredDraft<T> { value: T; revision: number }

/**
 * Stored form in localStorage. Object values are stored spread with the
 * revision (`{...value, revision}`) — this is the shape project drafts have
 * always used, so existing browser drafts keep loading. Other values are
 * stored wrapped (`{value, revision}`). Object values must not carry their
 * own top-level `revision` field.
 */
function serializeDraft<T>(draft: StoredDraft<T>): unknown {
  const { value, revision } = draft;
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>), revision };
  }
  return { value, revision };
}

function readStoredDraft<T>(
  key: string,
  initial: { value: T; revision: number },
  isSame: (left: T, right: T) => boolean,
  isStoredValue: (value: unknown) => value is T,
): StoredDraft<T> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const { revision } = record;
    if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1) return null;
    const flat: Record<string, unknown> = { ...record };
    delete flat.revision;
    let value: T | null = null;
    if (isStoredValue(flat)) value = flat;
    else if ('value' in record && isStoredValue(record.value)) value = record.value;
    if (value === null) return null;
    if (isSame(value, initial.value)) {
      window.localStorage.removeItem(key);
      return null;
    }
    return { value, revision };
  } catch {
    return null;
  }
}

function writeStoredDraft<T>(key: string, draft: StoredDraft<T> | null): void {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(serializeDraft(draft)));
    else window.localStorage.removeItem(key);
  } catch {
    // Autosave and navigation protection still work when storage is unavailable.
  }
}

function isConflictError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error
    && (error as { status: unknown }).status === 409;
}

/**
 * Revision-checked autosave with a localStorage draft. Edits made during an
 * in-flight save are serialized behind it and saved with the returned
 * revision; a 409 surfaces a conflict that blocks further saves until the
 * user overwrites or discards; other failures (expired session, gone
 * resource) keep the edit in storage so a remount recovers it.
 */
export function useRevisionedAutosave<T>(options: AutosaveOptions<T>) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [initialDraft] = useState<StoredDraft<T> | null>(() => readStoredDraft(
    options.storageKey, options.initial, options.isSame, options.isStoredValue,
  ));
  const draftConflicts = Boolean(initialDraft && initialDraft.revision !== options.initial.revision);
  const [status, setStatus] = useState<SaveStatus>(initialDraft
    ? (initialDraft.revision === options.initial.revision ? 'saving' : 'error')
    : 'saved');
  const [error, setError] = useState(draftConflicts ? options.conflictMessage : '');
  const [conflict, setConflict] = useState(draftConflicts);
  const revision = useRef(options.initial.revision);
  const baseline = useRef<T>(options.initial.value);
  const pending = useRef<T | null>(initialDraft ? initialDraft.value : null);
  const conflictRef = useRef(draftConflicts);
  const failed = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(true);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const updateStatus = useCallback((next: SaveStatus, message = '') => {
    if (!active.current) return;
    setStatus(next);
    setError(message);
  }, []);

  const storeDraft = useCallback((draft: StoredDraft<T> | null) => {
    writeStoredDraft(optionsRef.current.storageKey, draft);
  }, []);

  const flush = useCallback(function flush(): Promise<boolean> {
    if (inFlight.current) {
      return inFlight.current.then(() => (pending.current && !conflictRef.current && !failed.current ? flush() : !pending.current));
    }
    if (conflictRef.current) return Promise.resolve(false);
    const snapshot = pending.current;
    if (!snapshot) return Promise.resolve(true);
    if (failed.current) return Promise.resolve(false);
    const validationMessage = optionsRef.current.validate?.(snapshot) ?? null;
    if (validationMessage) {
      updateStatus('error', validationMessage);
      failed.current = true;
      return Promise.resolve(false);
    }
    clearTimer();
    pending.current = null;
    updateStatus('saving');

    const operation = (async () => {
      try {
        const saved = await optionsRef.current.save(snapshot, revision.current);
        revision.current = saved.revision;
        baseline.current = snapshot;
        failed.current = false;
        if (pending.current) {
          storeDraft({ value: pending.current, revision: revision.current });
        } else {
          storeDraft(null);
          updateStatus('saved');
        }
        optionsRef.current.onSaved();
        return !pending.current;
      } catch (caught) {
        const newerPending = pending.current !== null;
        if (!newerPending) pending.current = snapshot;
        storeDraft({ value: pending.current ?? snapshot, revision: revision.current });
        if (isConflictError(caught)) {
          conflictRef.current = true;
          if (active.current) setConflict(true);
          failed.current = true;
          updateStatus('error', optionsRef.current.conflictMessage);
        } else if (newerPending) {
          failed.current = false;
          updateStatus('saving');
        } else {
          failed.current = true;
          updateStatus('error', caught instanceof Error ? caught.message : SAVE_FAILURE_MESSAGE);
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
  }, [clearTimer, storeDraft, updateStatus]);

  const enqueue = useCallback((value: T, restoredRevision?: number) => {
    if (restoredRevision !== undefined) {
      clearTimer();
      revision.current = restoredRevision;
      baseline.current = value;
      pending.current = null;
      conflictRef.current = false;
      failed.current = false;
      if (active.current) setConflict(false);
      storeDraft(null);
      updateStatus('saved');
      optionsRef.current.onSaved();
      return;
    }
    if (optionsRef.current.isSame(value, baseline.current) && !pending.current && !inFlight.current) return;
    pending.current = value;
    if (!conflictRef.current) {
      failed.current = false;
      updateStatus('saving');
    }
    storeDraft({ value, revision: revision.current });
    clearTimer();
    if (!conflictRef.current) timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [clearTimer, flush, storeDraft, updateStatus]);

  const getRevision = useCallback(() => revision.current, []);

  const retry = useCallback(() => {
    if (conflictRef.current) return Promise.resolve(false);
    failed.current = false;
    return flush();
  }, [flush]);

  const overwrite = useCallback(async (): Promise<boolean> => {
    try {
      const latest = await optionsRef.current.load();
      revision.current = latest.revision;
      conflictRef.current = false;
      failed.current = false;
      if (active.current) setConflict(false);
      return flush();
    } catch {
      updateStatus('error', LOAD_FAILURE_MESSAGE);
      return false;
    }
  }, [flush, updateStatus]);

  const discard = useCallback(async (): Promise<StoredDraft<T> | null> => {
    try {
      const latest = await optionsRef.current.load();
      clearTimer();
      revision.current = latest.revision;
      baseline.current = latest.value;
      pending.current = null;
      conflictRef.current = false;
      failed.current = false;
      if (active.current) setConflict(false);
      storeDraft(null);
      updateStatus('saved');
      return latest;
    } catch {
      updateStatus('error', LOAD_FAILURE_MESSAGE);
      return null;
    }
  }, [clearTimer, storeDraft, updateStatus]);

  useEffect(() => {
    active.current = true;
    if (initialDraft && !conflictRef.current) {
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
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

  return {
    status,
    error,
    conflict,
    initialDraft: initialDraft ? initialDraft.value : null,
    enqueue,
    flush,
    getRevision,
    retry,
    overwrite,
    discard,
  };
}
